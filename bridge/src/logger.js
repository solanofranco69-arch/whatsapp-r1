import pino from 'pino';

// pino-pretty is an optional dependency; fall back to plain JSON logs if absent.
let transport;
try {
  // eslint-disable-next-line no-unused-vars
  await import('pino-pretty');
  transport = { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } };
} catch {
  transport = undefined;
}

export const logger = pino(
  { level: process.env.LOG_LEVEL || 'info' },
  transport ? pino.transport(transport) : undefined
);

// Baileys expects a logger with a .child() method and the standard pino API.
export const waLogger = logger.child({ mod: 'baileys' });
