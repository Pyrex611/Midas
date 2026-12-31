import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const realFetch = globalThis.fetch.bind(globalThis);

describe('GET /api/config Google OAuth flag', () => {
  let server: Server | undefined;
  const saved = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    GOOGLE_OAUTH_ENABLED: process.env.GOOGLE_OAUTH_ENABLED,
    GITHUB_OAUTH_ENABLED: process.env.GITHUB_OAUTH_ENABLED,
  };

  afterEach(async () => {
    vi.unstubAllGlobals();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function getConfig() {
    vi.resetModules();
    const { default: configRoutes } = await import('../server/routes/config.routes');
    const app = express();
    app.use('/api/config', configRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    const res = await realFetch(`http://127.0.0.1:${address.port}/api/config`);
    return (await res.json()) as any;
  }

  it('exposes an explicit true toggle', { timeout: 15_000 }, async () => {
    process.env.GOOGLE_OAUTH_ENABLED = 'true';
    process.env.GITHUB_OAUTH_ENABLED = 'false';
    const body = await getConfig();
    expect(body.auth.googleOAuthEnabled).toBe(true);
    expect(body.auth.githubOAuthEnabled).toBe(false);
  });

  it('exposes an explicit false toggle', { timeout: 15_000 }, async () => {
    process.env.GOOGLE_OAUTH_ENABLED = 'false';
    process.env.GITHUB_OAUTH_ENABLED = 'true';
    const body = await getConfig();
    expect(body.auth.googleOAuthEnabled).toBe(false);
    expect(body.auth.githubOAuthEnabled).toBe(true);
  });

  it('reports whether the GitHub provider is actually enabled in Supabase even when forced on', { timeout: 15_000 }, async () => {
    process.env.GOOGLE_OAUTH_ENABLED = 'false';
    process.env.GITHUB_OAUTH_ENABLED = 'true';
    process.env.SUPABASE_URL = 'https://demo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key';
    const offFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ external: { google: true, github: false } }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', offFetch);

    const offBody = await getConfig();
    expect(offBody.auth.githubOAuthEnabled).toBe(true);
    expect(offBody.auth.githubOAuthProviderReady).toBe(false);

    const onFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ external: { google: true, github: true } }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', onFetch);
    const onBody = await getConfig();
    expect(onBody.auth.githubOAuthProviderReady).toBe(true);
  });

  it('auto-detects Google and GitHub from Supabase settings in auto mode', { timeout: 15_000 }, async () => {
    process.env.GOOGLE_OAUTH_ENABLED = 'auto';
    process.env.GITHUB_OAUTH_ENABLED = 'auto';
    process.env.SUPABASE_URL = 'https://demo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key';
    const supabaseFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ external: { google: true, github: false } }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', supabaseFetch);

    const body = await getConfig();

    expect(body.auth.googleOAuthEnabled).toBe(true);
    expect(body.auth.githubOAuthEnabled).toBe(false);
    expect(supabaseFetch).toHaveBeenCalledWith(
      'https://demo.supabase.co/auth/v1/settings',
      expect.objectContaining({ method: 'GET' })
    );
  });
});
