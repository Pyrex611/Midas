import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import oauthRoutes from '../server/routes/oauth.routes';

describe('OAuth dynamic client registration rate limit', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/oauth', oauthRoutes);
  let server: Server;
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns 429 after 15 registration attempts from one IP within the window', async () => {
    for (let i = 0; i < 15; i++) {
      const res = await fetch(`${baseUrl}/api/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.77' },
        body: JSON.stringify({ client_name: 'Spam Client', redirect_uris: [] }),
      });
      expect(res.status).toBe(400);
    }

    const limited = await fetch(`${baseUrl}/api/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.77' },
      body: JSON.stringify({ client_name: 'Spam Client', redirect_uris: [] }),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });
});
