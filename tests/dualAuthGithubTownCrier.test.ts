import { describe, it, expect, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import { requireSessionOnly } from '../server/middleware/dualAuth.middleware';
import githubRoutes from '../server/routes/github.routes';
import townCrierRoutes from '../server/routes/townCrier.routes';
import webhookSubscriptionRoutes from '../server/routes/webhookSubscription.routes';

let server: Server | undefined;

async function withFakeApiKey(scopes: string[], mount: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res, next) => {
    req.apiUser = { id: 'u1', scopes, keyId: 'key1', isPublishableKey: false };
    req.user = { id: 'u1', email: 'owner@example.com', isAdmin: false };
    next();
  });
  mount(app);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server!.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind');
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

describe('scope-guarded dual auth and session-only GitHub actions', () => {
  it('rejects API keys on GitHub connection and PR routes even when they have integration scopes', async () => {
    const base = await withFakeApiKey(['*', 'integrations:write'], (app) => {
      app.use('/api/github', githubRoutes);
    });
    const openPr = await fetch(`${base}/api/github/open-pr`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repoFullName: 'acme/site', files: [] }),
    });
    expect(openPr.status).toBe(403);
    expect((await openPr.json()).error).toMatch(/dashboard session/i);

    const connect = await fetch(`${base}/api/github/connect-pat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'x' }),
    });
    expect(connect.status).toBe(403);

    const disconnect = await fetch(`${base}/api/github/disconnect`, { method: 'DELETE' });
    expect(disconnect.status).toBe(403);
  });

  it('requires integrations:read for GitHub planning status and jobs', async () => {
    const base = await withFakeApiKey(['campaigns:read'], (app) => {
      app.use('/api/github', githubRoutes);
    });
    for (const path of ['/api/github/status', '/api/github/repos', '/api/github/jobs/job1']) {
      const res = await fetch(`${base}${path}`);
      expect(res.status).toBe(403);
      expect((await res.json()).requiredScope).toBe('integrations:read');
    }
    const plan = await fetch(`${base}/api/github/plan-pr`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ repoFullName: 'acme/site' }),
    });
    expect(plan.status).toBe(403);
    expect((await plan.json()).requiredScope).toBe('integrations:write');
  });

  it('requires events scopes on /api/user/webhooks for API keys', async () => {
    const base = await withFakeApiKey(['campaigns:read'], (app) => {
      app.use('/api/user/webhooks', webhookSubscriptionRoutes);
    });
    const list = await fetch(`${base}/api/user/webhooks`);
    expect(list.status).toBe(403);
    expect((await list.json()).requiredScope).toBe('events:read');

    const create = await fetch(`${base}/api/user/webhooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetUrl: 'https://example.com/hook', events: ['lead.replied'] }),
    });
    expect(create.status).toBe(403);
    expect((await create.json()).requiredScope).toBe('events:write');
  });

  it('requires town_crier scopes on the matching REST actions', async () => {
    const base = await withFakeApiKey(['town_crier:read'], (app) => {
      app.use('/api/town-crier', townCrierRoutes);
    });
    const write = await fetch(`${base}/api/town-crier/gongs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Test' }),
    });
    expect(write.status).toBe(403);
    expect((await write.json()).requiredScope).toBe('town_crier:write');

    const send = await fetch(`${base}/api/town-crier/sweep`, { method: 'POST' });
    expect(send.status).toBe(403);
    expect((await send.json()).requiredScope).toBe('town_crier:send');
  });

  it('does not treat a write scope as read or send on Town Crier routes', async () => {
    const base = await withFakeApiKey(['town_crier:write'], (app) => {
      app.use('/api/town-crier', townCrierRoutes);
    });
    const read = await fetch(`${base}/api/town-crier/analytics`);
    expect(read.status).toBe(403);
    expect((await read.json()).requiredScope).toBe('town_crier:read');

    const send = await fetch(`${base}/api/town-crier/sequences/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(send.status).toBe(403);
    expect((await send.json()).requiredScope).toBe('town_crier:send');
  });

  it('allows dashboard sessions through the session-only guard', () => {
    let called = false;
    const res: any = { status: () => ({ json: () => {} }) };
    requireSessionOnly({} as any, res, () => {
      called = true;
    });
    expect(called).toBe(true);
  });
});
