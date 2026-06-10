import { spawn } from 'node:child_process';
import { writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import { logger } from './logger.js';
import { toWavForStt } from './audio.js';

/**
 * Transcribe an incoming voice-note buffer to text.
 * Provider is selected by STT_PROVIDER (none | openai | whispercpp).
 * Returns '' if transcription is disabled or fails (never throws to the caller).
 */
export async function transcribe(audioBuffer) {
  const provider = config.stt.provider;
  if (!provider || provider === 'none') return '';
  try {
    if (provider === 'openai') return await transcribeOpenai(audioBuffer);
    if (provider === 'whispercpp') return await transcribeWhisperCpp(audioBuffer);
    logger.warn({ provider }, 'unknown STT provider');
    return '';
  } catch (err) {
    logger.warn({ err }, 'transcription failed');
    return '';
  }
}

async function transcribeOpenai(audioBuffer) {
  if (!config.stt.openaiKey) throw new Error('OPENAI_API_KEY not set');
  // Send the raw ogg/opus straight to the Whisper endpoint.
  const form = new FormData();
  form.append('file', new Blob([audioBuffer], { type: 'audio/ogg' }), 'voice.ogg');
  form.append('model', config.stt.openaiModel);
  const res = await fetch(`${config.stt.openaiBaseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.stt.openaiKey}` },
    body: form,
  });
  if (!res.ok) throw new Error(`OpenAI STT ${res.status}: ${await res.text()}`);
  const json = await res.json();
  return (json.text || '').trim();
}

async function transcribeWhisperCpp(audioBuffer) {
  if (!config.stt.whisperModel) throw new Error('WHISPERCPP_MODEL not set');
  const wav = await toWavForStt(audioBuffer);
  const base = path.join(os.tmpdir(), `wa-stt-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const wavPath = `${base}.wav`;
  await writeFile(wavPath, wav);
  try {
    await runProc(config.stt.whisperBin, [
      '-m', config.stt.whisperModel, '-f', wavPath, '-otxt', '-of', base, '-nt',
    ]);
    const txt = await readFile(`${base}.txt`, 'utf8').catch(() => '');
    return txt.trim();
  } finally {
    await rm(wavPath, { force: true });
    await rm(`${base}.txt`, { force: true });
  }
}

function runProc(bin, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const err = [];
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${bin} exited ${code}: ${Buffer.concat(err)}`))));
  });
}
