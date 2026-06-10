import { rm } from 'node:fs/promises';
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  downloadMediaMessage,
  getContentType,
  jidNormalizedUser,
  isJidGroup,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import { config } from './config.js';
import { waLogger, logger } from './logger.js';
import { Store, prettyJid } from './store.js';
import { transcribe } from './stt.js';
import { toWhatsAppVoice, durationSeconds } from './audio.js';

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
    for (const ct of contacts) {
      const name = ct.name || ct.notify || ct.verifiedName;
      if (name && ct.id) store.setChatName(jidNormalizedUser(ct.id), name);
    }
    const grouped = new Map();
    for (const m of messages) {
      const shaped = shapeMessage(m);
      if (!shaped) continue;
      const jid = chatJid(m);
      if (!grouped.has(jid)) grouped.set(jid, []);
      grouped.get(jid).push(shaped);
    }
    for (const [jid, list] of grouped) store.upsertMessages(jid, list);
    logger.info({ chats: chats.length, messages: messages.length }, 'history sync applied');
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
    for (const ct of contacts) {
      const name = ct.name || ct.notify || ct.verifiedName;
      if (name && ct.id) store.setChatName(jidNormalizedUser(ct.id), name);
    }
  }

  function onChats(chats = []) {
    for (const c of chats) {
      const name = c.name || c.subject;
      if (name && c.id) store.setChatName(jidNormalizedUser(c.id) || c.id, name);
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
    store.markRead(jidNormalizedUser(chatId));
    return store.getMessages(jidNormalizedUser(chatId), limit);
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

  return { start, getPairing, getChats, getMessages, getStatus, sendText, sendVoice, logout };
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
    case 'audioMessage':
      kind = 'voice';
      voiceSeconds = content.audioMessage?.seconds || 0;
      break;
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
  };
}

export { prettyJid, isJidGroup };
