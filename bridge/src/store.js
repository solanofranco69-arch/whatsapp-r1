import fs from 'node:fs';
import { logger } from './logger.js';

/**
 * Lightweight persistent store for chats + messages.
 *
 * Baileys (multi-device) does not hand you a tidy "recent chats" list, so we
 * build one ourselves from the events we observe (history sync + live upserts)
 * and persist it to a JSON file. This is intentionally simple; for very large
 * accounts you would swap this for SQLite.
 */
export class Store {
  constructor(file) {
    this.file = file;
    this.chats = new Map();    // jid -> { id, name, t, unread }
    this.messages = new Map(); // jid -> [ { id, fromMe, text, t, type, voiceSeconds, transcription } ]
    this._saveTimer = null;
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        for (const c of raw.chats || []) this.chats.set(c.id, c);
        for (const [jid, msgs] of Object.entries(raw.messages || {})) this.messages.set(jid, msgs);
        logger.info({ chats: this.chats.size }, 'store loaded');
      }
    } catch (err) {
      logger.warn({ err }, 'failed to load store; starting empty');
    }
  }

  _scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      try {
        const out = { chats: [...this.chats.values()], messages: Object.fromEntries(this.messages) };
        fs.writeFileSync(this.file, JSON.stringify(out));
      } catch (err) {
        logger.warn({ err }, 'failed to persist store');
      }
    }, 750);
    this._saveTimer.unref?.();
  }

  setChatName(jid, name) {
    if (!jid || !name) return;
    const c = this.chats.get(jid) || { id: jid, name, t: 0, unread: 0 };
    c.name = name;
    this.chats.set(jid, c);
    this._scheduleSave();
  }

  /** Only set a name if the chat has none yet (e.g. fall back to a sender's pushName). */
  setChatNameIfEmpty(jid, name) {
    if (!jid || !name) return;
    const c = this.chats.get(jid);
    if (!c || !c.name) this.setChatName(jid, name);
  }

  /** Insert/replace messages for a chat, keeping them sorted and de-duped by id. */
  upsertMessages(jid, incoming) {
    if (!jid || !incoming?.length) return;
    const list = this.messages.get(jid) || [];
    const byId = new Map(list.map((m) => [m.id, m]));
    for (const m of incoming) byId.set(m.id, { ...byId.get(m.id), ...m });
    const merged = [...byId.values()].sort((a, b) => a.t - b.t).slice(-200);
    this.messages.set(jid, merged);

    const last = merged[merged.length - 1];
    const chat = this.chats.get(jid) || { id: jid, name: '', t: 0, unread: 0 };
    if (last && last.t >= (chat.t || 0)) chat.t = last.t;
    this.chats.set(jid, chat);
    this._scheduleSave();
  }

  bumpUnread(jid, delta = 1) {
    const c = this.chats.get(jid);
    if (!c) return;
    c.unread = Math.max(0, (c.unread || 0) + delta);
    this._scheduleSave();
  }

  markRead(jid) {
    const c = this.chats.get(jid);
    if (c && c.unread) { c.unread = 0; this._scheduleSave(); }
  }

  patchMessageStatus(jid, id, status) {
    const list = this.messages.get(jid);
    if (!list) return;
    const m = list.find((x) => x.id === id);
    if (m) { m.status = status; this._scheduleSave(); }
  }

  patchTranscription(jid, id, transcription) {
    const list = this.messages.get(jid);
    if (!list) return;
    const m = list.find((x) => x.id === id);
    if (m) { m.transcription = transcription; this._scheduleSave(); }
  }

  /** Internal message objects (incl. media descriptors) — for download/STT. */
  getRawMessages(jid, limit = 30) {
    return (this.messages.get(jid) || []).slice(-limit);
  }

  getRawMessage(jid, id) {
    return (this.messages.get(jid) || []).find((m) => m.id === id) || null;
  }

  getChats(limit = 20) {
    return [...this.chats.values()]
      .filter((c) => (this.messages.get(c.id) || []).length > 0)
      .sort((a, b) => (b.t || 0) - (a.t || 0))
      .slice(0, limit)
      .map((c) => {
        const msgs = this.messages.get(c.id) || [];
        const last = msgs[msgs.length - 1];
        return {
          id: c.id,
          name: c.name || prettyJid(c.id),
          preview: last ? previewOf(last) : '',
          timestamp: c.t || 0,
          unread: c.unread || 0,
          lastIsVoice: last ? last.type === 'voice' : false,
        };
      });
  }

  getMessages(jid, limit = 30) {
    const list = this.messages.get(jid) || [];
    return list.slice(-limit).map((m) => ({
      id: m.id,
      sender: m.fromMe ? 'me' : 'them',
      // group messages: who wrote it (contact name > push name > number)
      senderName: !m.fromMe && m.from
        ? (this.chats.get(m.from)?.name || m.pushName || prettyJid(m.from))
        : '',
      text: m.text || '',
      timestamp: m.t,
      type: m.type || 'text',
      voiceSeconds: m.voiceSeconds || 0,
      transcription: m.transcription || '',
      hasAudio: m.type === 'voice' && !!m.media,
      hasImage: m.type === 'image' && !!m.media,
      status: m.status || '',
    }));
  }
}

export function prettyJid(jid = '') {
  return jid.split('@')[0].replace(/:\d+$/, '');
}

function previewOf(m) {
  if (m.type === 'voice') return m.transcription ? `🎤 ${m.transcription}` : '🎤 Voice note';
  if (m.type === 'image') return m.text ? `📷 ${m.text}` : '📷 Photo';
  if (m.type === 'other') return '📎 Attachment';
  return m.text || '';
}
