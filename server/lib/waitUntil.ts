import { logger } from '../config/logger';

/** Keeps a serverless function alive until the promise settles (Vercel waitUntil), with a safe fallback elsewhere. */
export function safeWaitUntil(promise: Promise<any>): void {
  const guarded = promise.catch((err) => logger.error({ err: err?.message || err }, '[BACKGROUND] task failed'));
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const vercel = require('@vercel/functions');
    if (typeof vercel.waitUntil === 'function') { vercel.waitUntil(guarded); return; }
  } catch { /* not running on Vercel */ }
}
