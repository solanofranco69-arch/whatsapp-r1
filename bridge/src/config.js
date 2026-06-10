import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';

function required(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    console.error(`[config] Missing required env var ${name}. See .env.example.`);
    process.exit(1);
  }
  return v.trim();
}

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const config = {
  port: Number(process.env.PORT || 8787),
  token: required('BRIDGE_TOKEN'),
  corsOrigin: process.env.CORS_ORIGIN || '*',

  dataDir: DATA_DIR,
  authDir: path.join(DATA_DIR, 'auth'),
  storeFile: path.join(DATA_DIR, 'store.json'),

  stt: {
    provider: (process.env.STT_PROVIDER || 'none').toLowerCase(),
    openaiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_STT_MODEL || 'whisper-1',
    openaiBaseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    whisperBin: process.env.WHISPERCPP_BIN || 'whisper-cli',
    whisperModel: process.env.WHISPERCPP_MODEL || '',
  },

  ffmpegBin: process.env.FFMPEG_BIN || 'ffmpeg',
};

fs.mkdirSync(config.authDir, { recursive: true });
