import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import { verifyCronRequest } from '../server/middleware/cronAuth.middleware';

describe('verifyCronRequest', () => {
  const saved = process.env.CRON_SECRET;
  let server: Server | undefined;

  afterEach(async () => {
    process.env.CRON_SECRET = saved;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  async function start() {
    const app = express();
    app.get('/cron', verifyCronRequest, (_req, res) => res.json({ ok: true }));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    return `http://127.0.0.1:${address.port}`;
  }

  it('returns 503 with Retry-After when CRON_SECRET is not configured', async () => {
    delete process.env.CRON_SECRET;
    const baseUrl = await start();

    const res = await fetch(`${baseUrl}/cron`);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('5');
  });

  it('rejects a missing or wrong bearer token with 401', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const baseUrl = await start();

    const res = await fetch(`${baseUrl}/cron`, { headers: { authorization: 'Bearer wrong' } });
    expect(res.status).toBe(401);
  });

  it('accepts the configured bearer token', async () => {
    process.env.CRON_SECRET = 'cron-secret-value';
    const baseUrl = await start();

    const res = await fetch(`${baseUrl}/cron`, { headers: { authorization: 'Bearer cron-secret-value' } });
    expect(res.status).toBe(200);
  });
});
