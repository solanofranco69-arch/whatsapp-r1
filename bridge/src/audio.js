import { spawn } from 'node:child_process';
import { config } from './config.js';
import { logger } from './logger.js';

/** Run ffmpeg, feeding `input` on stdin and resolving the stdout buffer. */
function runFfmpeg(args, input) {
  return new Promise((resolve, reject) => {
    const ff = spawn(config.ffmpegBin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => err.push(d));
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out));
      else reject(new Error(`ffmpeg exited ${code}: ${Buffer.concat(err).toString().slice(-500)}`));
    });
    if (input) ff.stdin.end(input);
  });
}

/**
 * Convert arbitrary recorded audio (webm/opus, mp4/aac, wav...) into the
 * OGG/Opus format WhatsApp expects for a push-to-talk voice note.
 */
export async function toWhatsAppVoice(inputBuffer) {
  return runFfmpeg(
    ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
     '-c:a', 'libopus', '-b:a', '24k', '-ar', '48000', '-ac', '1',
     '-f', 'ogg', 'pipe:1'],
    inputBuffer
  );
}

/** Convert an incoming WhatsApp voice note (ogg/opus) to MP3 for playback in
 * the R1 webview, which may lack an ogg demuxer. */
export async function toMp3(inputBuffer) {
  return runFfmpeg(
    ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
     '-c:a', 'libmp3lame', '-b:a', '64k', '-ac', '1',
     '-f', 'mp3', 'pipe:1'],
    inputBuffer
  );
}

/** Downscale an incoming image to a JPEG that suits the 240×320 R1 screen
 * without a heavy transfer. */
export async function toJpeg(inputBuffer) {
  return runFfmpeg(
    ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
     '-vf', 'scale=min(480\\,iw):-2', '-q:v', '5',
     '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'],
    inputBuffer
  );
}

/** Convert an incoming WhatsApp voice note into 16kHz mono WAV for STT. */
export async function toWavForStt(inputBuffer) {
  return runFfmpeg(
    ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0',
     '-ar', '16000', '-ac', '1', '-f', 'wav', 'pipe:1'],
    inputBuffer
  );
}

/** Best-effort audio duration in seconds via ffmpeg (returns 0 on failure). */
export async function durationSeconds(inputBuffer) {
  try {
    const err = await new Promise((resolve) => {
      const ff = spawn(config.ffmpegBin, ['-i', 'pipe:0', '-f', 'null', '-'], { stdio: ['pipe', 'ignore', 'pipe'] });
      const chunks = [];
      ff.stderr.on('data', (d) => chunks.push(d));
      ff.on('error', () => resolve(''));
      ff.on('close', () => resolve(Buffer.concat(chunks).toString()));
      ff.stdin.end(inputBuffer);
    });
    const m = err.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    if (!m) return 0;
    return Math.round(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  } catch (err) {
    logger.warn({ err }, 'durationSeconds failed');
    return 0;
  }
}
