import http from 'node:http';
import express from 'express';
import multer from 'multer';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { logger } from './logger.js';
import { createWhatsApp } from './whatsapp.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } });

// ---- WebSocket clients + broadcast ----
const wss = new WebSocketServer({ noServer: true });
function broadcast(event, data) {
  const msg = JSON.stringify({ event, data, ts: Date.now() });
  for (const ws of wss.clients) {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  }
}

const wa = createWhatsApp(broadcast);

// ---- HTTP app ----
const app = express();
app.use(express.json({ limit: '1mb' }));

// CORS — the creation is served from a different origin (e.g. GitHub Pages).
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', config.corsOrigin);
  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Unauthenticated health probe.
app.get('/health', (req, res) => res.json({ ok: true, status: wa.getStatus() }));

// Bearer-token auth for everything below.
app.use((req, res, next) => {
  const hdr = req.get('Authorization') || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : '';
  if (token !== config.token) return res.status(401).json({ error: 'unauthorized' });
  next();
});

app.get('/pair', (req, res) => res.json(wa.getPairing()));

app.get('/chats', (req, res) => {
  const limit = clampInt(req.query.limit, 20, 1, 100);
  res.json({ chats: wa.getChats(limit) });
});

app.get('/messages/:chatId', (req, res) => {
  const limit = clampInt(req.query.limit, 30, 1, 200);
  res.json({ messages: wa.getMessages(req.params.chatId, limit) });
});

// Message media: voice notes as MP3, images as downscaled JPEG.
// (/audio kept as an alias for older clients.)
app.get(['/media/:chatId/:messageId', '/audio/:chatId/:messageId'], asyncRoute(async (req, res) => {
  const { buffer, mime } = await wa.getMedia(req.params.chatId, req.params.messageId);
  res.set('Content-Type', mime);
  res.set('Cache-Control', 'private, max-age=86400');
  res.send(buffer);
}));

app.post('/send/text', asyncRoute(async (req, res) => {
  const { chatId, text } = req.body || {};
  if (!chatId || !text || !String(text).trim()) {
    return res.status(400).json({ error: 'chatId and non-empty text are required' });
  }
  const result = await wa.sendText(chatId, String(text));
  res.json(result);
}));

app.post('/send/voice', upload.single('audio'), asyncRoute(async (req, res) => {
  const chatId = req.body?.chatId;
  if (!chatId) return res.status(400).json({ error: 'chatId is required' });
  if (!req.file?.buffer?.length) return res.status(400).json({ error: 'audio file is required' });
  const result = await wa.sendVoice(chatId, req.file.buffer);
  res.json(result);
}));

app.post('/logout', asyncRoute(async (req, res) => {
  const result = await wa.logout();
  res.json(result);
}));

// Error handler — never silently drop.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const code = err.statusCode || 500;
  logger.error({ err, path: req.path }, 'request failed');
  res.status(code).json({ error: err.message || 'internal error' });
});

// ---- wire HTTP + WS together with the same token check ----
const server = http.createServer(app);
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('token');
  if (token !== config.token) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.send(JSON.stringify({ event: 'hello', data: wa.getPairing(), ts: Date.now() }));
  });
});

server.listen(config.port, () => {
  logger.info(`WhatsApp R1 bridge listening on :${config.port}`);
  wa.start().catch((err) => logger.error({ err }, 'failed to start WhatsApp'));
});

// ---- helpers ----
function clampInt(v, def, min, max) {
  const n = parseInt(v, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(max, Math.max(min, n));
}
function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

process.on('unhandledRejection', (err) => logger.error({ err }, 'unhandledRejection'));
