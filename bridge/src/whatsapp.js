import { rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  downloadMediaMessage,
  downloadContentFromMessage,
  getContentType,
  jidNormalizedUser,
  isJidGroup,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import { config } from './config.js';
import { waLogger, logger } from './logger.js';
import { Store, prettyJid } from './store.js';
import { transcribe } from './stt.js';
import { toWhatsAppVoice, toMp3, durationSeconds } from './audio.js';

/**
 * Manage a single WhatsApp linked-device session and surface a clean API.
 *
 * `emit(event, payload)` is called for: qr, pair_success, connected,
 * new_message, message_status, disconnected.
 */
export function createWhatsApp(emit) {
  const store = new Store(config.storeFile);

  let sock = null;
  let saveCreds = null;
  let status = 'init'; // init | waiting | connecting | connected | unlinked
  let lastQrPayload = '';
  let lastQrSvg = '';
  let startingPromise = null;

  async function start() {
    if (startingPromise) return startingPromise;
    startingPromise = (async () => {
      const { state, saveCreds: save } = await useMultiFileAuthState(config.authDir);
      saveCreds = save;
      const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

      sock = makeWASocket({
        version,
        auth: state,
        logger: waLogger,
        browser: ['WhatsApp R1', 'Chrome', '121.0.0'],
        syncFullHistory: true,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
      });

      sock.ev.on('creds.update', saveCreds);
      sock.ev.on('connection.update', onConnectionUpdate);
      sock.ev.on('messaging-history.set', onHistorySet);
      sock.ev.on('messages.upsert', onMessagesUpsert);
      sock.ev.on('messages.update', onMessagesUpdate);
      sock.ev.on('contacts.upsert', onContacts);
      sock.ev.on('contacts.update', onContacts);
      sock.ev.on('chats.upsert', onChats);
      sock.ev.on('chats.update', onChats);
      sock.ev.on('groups.upsert', onGroups);
      sock.ev.on('groups.update', onGroups);
    })();
    try {
      await startingPromise;
    } finally {
      startingPromise = null;
    }
  }

  async function onConnectionUpdate(update) {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      lastQrPayload = qr;
      status = 'waiting';
      try {
        lastQrSvg = await QRCode.toString(qr, {
          type: 'svg', margin: 2, width: 232,
          color: { dark: '#000000', light: '#ffffff' },
          errorCorrectionLevel: 'M',
        });
      } catch (err) {
        logger.warn({ err }, 'failed to render QR svg');
        lastQrSvg = '';
      }
      emit('qr', { status, payload: lastQrPayload, qrSvg: lastQrSvg });
    }

    if (connection === 'connecting') {
      if (status !== 'waiting') status = 'connecting';
    }

    if (connection === 'open') {
      const wasUnlinked = status !== 'connected';
      status = 'connected';
      lastQrPayload = '';
      lastQrSvg = '';
      logger.info('whatsapp connected');
      if (wasUnlinked) emit('pair_success', {});
      emit('connected', {});
      hydrateNames().catch((err) => logger.warn({ err }, 'name hydration failed'));
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = code === DisconnectReason.loggedOut;
      logger.warn({ code, loggedOut }, 'whatsapp connection closed');
      if (loggedOut) {
        status = 'unlinked';
        await clearSession();
        emit('disconnected', { reason: 'logged_out', reconnecting: false });
        // Re-open so a fresh pairing QR is produced for re-linking.
        start().catch((err) => logger.error({ err }, 'restart after logout failed'));
      } else {
        status = 'connecting';
        emit('disconnected', { reason: 'closed', reconnecting: true });
        setTimeout(() => start().catch((err) => logger.error({ err }, 'reconnect failed')), 2000);
      }
    }
  }

  function onHistorySet({ chats = [], contacts = [], messages = [] }) {
    for (const c of chats) {
      const name = c.name || c.subject;
      if (name) store.setChatName(jidNormalizedUser(c.id) || c.id, name);
    }
    for (const ct of contacts) rememberContact(ct);
    const grouped = new Map();
    for (const m of messages) {
      const shaped = shapeMessage(m);
      if (!shaped) continue;
      const jid = chatJid(m);
      // History messages carry the sender's push name — better than a bare number.
      if (!m.key?.fromMe && m.pushName && !isJidGroup(jid)) store.setChatNameIfEmpty(jid, m.pushName);
      if (!grouped.has(jid)) grouped.set(jid, []);
      grouped.get(jid).push(shaped);
    }
    for (const [jid, list] of grouped) store.upsertMessages(jid, list);
    logger.info({ chats: chats.length, contacts: contacts.length, messages: messages.length }, 'history sync applied');
  }

  async function onMessagesUpsert({ messages, type }) {
    for (const m of messages) {
      const jid = chatJid(m);
      const shaped = shapeMessage(m);
      if (!shaped) continue;

      if (shaped.type === 'voice' && !m.key.fromMe) {
        shaped.transcription = await transcribeVoice(m).catch(() => '');
      }

      if (!m.key.fromMe && m.pushName && !isJidGroup(jid)) {
        store.setChatNameIfEmpty(jid, m.pushName);
      }
      store.upsertMessages(jid, [shaped]);
      if (type === 'notify' && !m.key.fromMe) {
        store.bumpUnread(jid, 1);
        emit('new_message', { chatId: jid, message: store.getMessages(jid, 1)[0], chat: chatSummary(jid) });
      }
    }
  }

  function onMessagesUpdate(updates) {
    for (const u of updates) {
      const jid = u.key?.remoteJid && jidNormalizedUser(u.key.remoteJid);
      const status = u.update?.status;
      if (jid && u.key?.id && status != null) {
        const label = STATUS_LABELS[status] || String(status);
        store.patchMessageStatus(jid, u.key.id, label);
        emit('message_status', { chatId: jid, id: u.key.id, status: label });
      }
    }
  }

  function onContacts(contacts = []) {
    for (const ct of contacts) rememberContact(ct);
  }

  /** Store a contact's name under every jid alias we know (pn AND lid) —
   * WhatsApp now keys some chats by @lid while contacts sync by phone jid. */
  function rememberContact(ct) {
    const name = ct?.name || ct?.notify || ct?.verifiedName;
    if (!name) return;
    for (const j of [ct.id, ct.lid, ct.jid]) {
      if (j && typeof j === 'string' && j.includes('@')) {
        store.setChatName(jidNormalizedUser(j) || j, name);
      }
    }
  }

  function onChats(chats = []) {
    for (const c of chats) {
      const name = c.name || c.subject;
      if (name && c.id) store.setChatName(jidNormalizedUser(c.id) || c.id, name);
    }
  }

  function onGroups(groups = []) {
    for (const g of groups) {
      if (g?.id && g.subject) store.setChatName(g.id, g.subject);
    }
  }

  /** Group subjects never arrive reliably via history sync, and the initial
   * app-state sync (which carries address-book contact names) can time out —
   * so after every connect, fetch groups directly and force a contacts resync. */
  let lastHydrate = 0;
  async function hydrateNames() {
    if (Date.now() - lastHydrate < 60_000) return;
    lastHydrate = Date.now();
    try {
      const groups = await sock.groupFetchAllParticipating();
      let n = 0;
      for (const [jid, g] of Object.entries(groups || {})) {
        if (g?.subject) { store.setChatName(jid, g.subject); n++; }
      }
      logger.info({ groups: n }, 'group subjects hydrated');
    } catch (err) {
      logger.warn({ err }, 'group subject fetch failed');
    }
    try {
      await sock.resyncAppState(['critical_unblock_low', 'regular_low', 'regular_high'], false);
      logger.info('app state resynced (contact names)');
    } catch (err) {
      logger.warn({ err }, 'app state resync failed');
    }
  }

  // ---- outgoing ----

  async function sendText(chatId, text) {
    requireConnected();
    const jid = jidNormalizedUser(chatId);
    const sent = await sock.sendMessage(jid, { text });
    const shaped = shapeMessage(sent);
    if (shaped) store.upsertMessages(jid, [shaped]);
    return { id: sent?.key?.id, status: 'sent', timestamp: shaped?.t };
  }

  async function sendVoice(chatId, audioBuffer) {
    requireConnected();
    const jid = jidNormalizedUser(chatId);
    const [ogg, seconds] = await Promise.all([
      toWhatsAppVoice(audioBuffer),
      durationSeconds(audioBuffer),
    ]);
    const sent = await sock.sendMessage(jid, {
      audio: ogg,
      ptt: true,
      mimetype: 'audio/ogg; codecs=opus',
      seconds,
    });
    const shaped = shapeMessage(sent);
    if (shaped) store.upsertMessages(jid, [shaped]);
    return { id: sent?.key?.id, status: 'sent', timestamp: shaped?.t };
  }

  async function logout() {
    try {
      if (sock) await sock.logout();
    } catch (err) {
      logger.warn({ err }, 'logout error (continuing to clear session)');
    }
    status = 'unlinked';
    await clearSession();
    emit('disconnected', { reason: 'logged_out', reconnecting: false });
    start().catch((err) => logger.error({ err }, 'restart after logout failed'));
    return { ok: true };
  }

  async function clearSession() {
    try { await rm(config.authDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  // ---- read API (delegates to store) ----

  function getPairing() {
    return { status, payload: lastQrPayload, qrSvg: lastQrSvg };
  }
  function getChats(limit) {
    return store.getChats(limit);
  }
  function getMessages(chatId, limit) {
    const jid = jidNormalizedUser(chatId) || chatId;
    store.markRead(jid);
    transcribeMissing(jid); // fire-and-forget; results arrive via WS
    return store.getMessages(jid, limit);
  }

  // ---- voice-note audio ----

  function mediaContent(media) {
    return {
      url: media.url || undefined,
      directPath: media.directPath || undefined,
      mediaKey: Buffer.from(media.mediaKey, 'base64'),
      fileEncSha256: media.fileEncSha256 ? Buffer.from(media.fileEncSha256, 'base64') : undefined,
      fileSha256: media.fileSha256 ? Buffer.from(media.fileSha256, 'base64') : undefined,
      fileLength: media.fileLength || undefined,
      mimetype: media.mimetype,
    };
  }

  async function downloadVoice(media) {
    const stream = await downloadContentFromMessage(mediaContent(media), 'audio');
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
  }

  /** Voice-note audio as MP3 (downloaded once, then cached on disk). */
  async function getAudio(chatId, messageId) {
    const jid = jidNormalizedUser(chatId) || chatId;
    const m = store.getRawMessage(jid, messageId);
    if (!m || m.type !== 'voice') {
      const e = new Error('voice message not found'); e.statusCode = 404; throw e;
    }
    if (!m.media) {
      const e = new Error('audio unavailable for this message (synced before audio support — unlink and re-link to backfill)');
      e.statusCode = 404; throw e;
    }
    const cacheDir = path.join(config.dataDir, 'media');
    const file = path.join(cacheDir, messageId.replace(/[^A-Za-z0-9_-]/g, '') + '.mp3');
    try { return { buffer: await readFile(file), mime: 'audio/mpeg' }; } catch { /* not cached yet */ }
    let ogg;
    try {
      ogg = await downloadVoice(m.media);
    } catch (err) {
      logger.warn({ err, messageId }, 'voice download failed');
      const e = new Error('audio no longer available from WhatsApp (media expired)');
      e.statusCode = 410; throw e;
    }
    const mp3 = await toMp3(ogg);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, mp3).catch((err) => logger.warn({ err }, 'audio cache write failed'));
    return { buffer: mp3, mime: 'audio/mpeg' };
  }

  /** Transcribe untranscribed incoming voice notes in a chat (newest few),
   * pushing results over the WS so open conversations update live. */
  const sttInflight = new Set();
  function transcribeMissing(jid) {
    if (config.stt.provider === 'none') return;
    const targets = store.getRawMessages(jid, 30)
      .filter((m) => m.type === 'voice' && !m.fromMe && !m.transcription && m.media && !sttInflight.has(m.id))
      .slice(-3);
    for (const m of targets) {
      sttInflight.add(m.id);
      (async () => {
        try {
          const text = await transcribe(await downloadVoice(m.media));
          if (text) {
            store.patchTranscription(jid, m.id, text);
            emit('transcription', { chatId: jid, id: m.id, transcription: text });
          }
        } catch (err) {
          logger.warn({ err, id: m.id }, 'lazy transcription failed');
        } finally {
          sttInflight.delete(m.id);
        }
      })();
    }
  }
  function getStatus() {
    return status;
  }
  function chatSummary(jid) {
    return store.getChats(1000).find((c) => c.id === jid) || null;
  }

  // ---- helpers ----

  function requireConnected() {
    if (status !== 'connected' || !sock) {
      const e = new Error('WhatsApp is not linked');
      e.statusCode = 409;
      throw e;
    }
  }

  async function transcribeVoice(m) {
    try {
      const buf = await downloadMediaMessage(
        m, 'buffer', {},
        { logger: waLogger, reuploadRequest: sock.updateMediaMessage }
      );
      return await transcribe(buf);
    } catch (err) {
      logger.warn({ err }, 'voice transcription failed');
      return '';
    }
  }

  return { start, getPairing, getChats, getMessages, getAudio, getStatus, sendText, sendVoice, logout };
}

// ---- pure message shaping ----

const STATUS_LABELS = { 0: 'error', 1: 'pending', 2: 'sent', 3: 'delivered', 4: 'read', 5: 'played' };

function chatJid(m) {
  return jidNormalizedUser(m.key?.remoteJid || '') || m.key?.remoteJid || '';
}

function shapeMessage(m) {
  if (!m?.message && !m?.key) return null;
  const content = m.message;
  if (!content) return null;
  const type = getContentType(content);
  const t = Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0) * 1000 || Date.now();

  let text = '';
  let kind = 'text';
  let voiceSeconds = 0;
  let media = null;

  switch (type) {
    case 'conversation':
      text = content.conversation || '';
      break;
    case 'extendedTextMessage':
      text = content.extendedTextMessage?.text || '';
      break;
    case 'imageMessage':
      kind = 'image';
      text = content.imageMessage?.caption || '';
      break;
    case 'videoMessage':
      kind = 'other';
      text = content.videoMessage?.caption || '';
      break;
    case 'audioMessage': {
      kind = 'voice';
      const a = content.audioMessage || {};
      voiceSeconds = a.seconds || 0;
      // Keep what downloadContentFromMessage needs so the audio stays
      // playable/transcribable after the raw proto is gone.
      if (a.mediaKey && (a.url || a.directPath)) {
        media = {
          url: a.url || '',
          directPath: a.directPath || '',
          mediaKey: b64(a.mediaKey),
          fileEncSha256: b64(a.fileEncSha256),
          fileSha256: b64(a.fileSha256),
          fileLength: Number(a.fileLength || 0),
          mimetype: a.mimetype || 'audio/ogg; codecs=opus',
        };
      }
      break;
    }
    default:
      kind = type ? 'other' : 'text';
  }

  if (!text && kind === 'text') return null; // skip protocol/empty messages

  return {
    id: m.key?.id,
    fromMe: !!m.key?.fromMe,
    text,
    t,
    type: kind,
    voiceSeconds,
    pushName: m.pushName || '',
    // omit when absent so re-upserts can't clobber a stored descriptor
    ...(media ? { media } : {}),
  };
}

function b64(v) {
  if (!v) return '';
  return Buffer.from(v).toString('base64');
}

export { prettyJid, isJidGroup };
