import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizeGoogleOAuthMode,
  resetGitHubOAuthProbeCache,
  resetGoogleOAuthProbeCache,
  resolveGitHubOAuth,
  resolveGoogleOAuth,
} from '../server/services/authProviders.service';

function response(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('Google OAuth runtime toggle', () => {
  beforeEach(() => {
    resetGoogleOAuthProbeCache();
    resetGitHubOAuthProbeCache();
  });

  it('normalizes supported toggle aliases', () => {
    expect(normalizeGoogleOAuthMode(undefined)).toBe('auto');
    expect(normalizeGoogleOAuthMode('TRUE')).toBe('true');
    expect(normalizeGoogleOAuthMode('enabled')).toBe('true');
    expect(normalizeGoogleOAuthMode('0')).toBe('false');
    expect(normalizeGoogleOAuthMode('disabled')).toBe('false');
    expect(normalizeGoogleOAuthMode('anything-else')).toBe('auto');
  });

  it('honors explicit true and false overrides without calling Supabase', async () => {
    const fetchImpl = vi.fn();

    await expect(
      resolveGoogleOAuth({
        mode: 'true',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: true, source: 'flag' });

    await expect(
      resolveGoogleOAuth({
        mode: 'false',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'flag' });

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('auto-detects Google from Supabase public auth settings', async () => {
    const fetchImpl = vi.fn(async () => response({ external: { google: true, github: true } }));

    const result = await resolveGoogleOAuth({
      mode: 'auto',
      supabaseUrl: 'https://demo.supabase.co/',
      supabaseAnonKey: 'anon-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ enabled: true, source: 'supabase' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://demo.supabase.co/auth/v1/settings',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          apikey: 'anon-key',
          Accept: 'application/json',
        }),
      })
    );
  });

  it('stays disabled when Supabase reports Google off or missing', async () => {
    const fetchImpl = vi.fn(async () => response({ external: { google: false, github: true } }));

    await expect(
      resolveGoogleOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'supabase' });

    resetGoogleOAuthProbeCache();
    fetchImpl.mockResolvedValueOnce(response({}));
    await expect(
      resolveGoogleOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'supabase' });
  });

  it('reports unconfigured or failed probes as disabled', async () => {
    const fetchImpl = vi.fn(async () => response({}, false, 503));

    await expect(
      resolveGoogleOAuth({ mode: 'auto', supabaseUrl: null, supabaseAnonKey: null })
    ).resolves.toEqual({ enabled: false, source: 'unconfigured' });

    await expect(
      resolveGoogleOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'probe_failed' });

    resetGoogleOAuthProbeCache();
    const throwingFetch = vi.fn(async () => {
      throw new Error('network down');
    });
    await expect(
      resolveGoogleOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: throwingFetch as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'probe_failed' });
  });

  it('caches Supabase probes until the TTL expires', async () => {
    const fetchImpl = vi.fn(async () => response({ external: { google: true } }));
    const options = {
      mode: 'auto',
      supabaseUrl: 'https://demo.supabase.co',
      supabaseAnonKey: 'anon-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      cacheTtlMs: 1000,
    };

    await expect(resolveGoogleOAuth({ ...options, now: 10_000 })).resolves.toEqual({
      enabled: true,
      source: 'supabase',
    });
    await expect(resolveGoogleOAuth({ ...options, now: 10_500 })).resolves.toEqual({
      enabled: true,
      source: 'supabase',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    fetchImpl.mockResolvedValueOnce(response({ external: { google: false } }));
    await expect(resolveGoogleOAuth({ ...options, now: 11_001 })).resolves.toEqual({
      enabled: false,
      source: 'supabase',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('GitHub OAuth runtime toggle', () => {
  beforeEach(() => {
    resetGoogleOAuthProbeCache();
    resetGitHubOAuthProbeCache();
  });

  it('auto-detects GitHub independently from Google', async () => {
    const fetchImpl = vi.fn(async () => response({ external: { google: true, github: false } }));
    await expect(
      resolveGitHubOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: false, source: 'supabase' });

    resetGitHubOAuthProbeCache();
    fetchImpl.mockResolvedValueOnce(response({ external: { google: false, github: true } }));
    await expect(
      resolveGitHubOAuth({
        mode: 'auto',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon-key',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).resolves.toEqual({ enabled: true, source: 'supabase' });
  });

  it('honors explicit true/false overrides without probing Supabase', async () => {
    const fetchImpl = vi.fn();
    await expect(resolveGitHubOAuth({ mode: 'true', supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch })).resolves.toEqual({ enabled: true, source: 'flag' });
    await expect(resolveGitHubOAuth({ mode: 'false', supabaseUrl: 'https://demo.supabase.co', supabaseAnonKey: 'k', fetchImpl: fetchImpl as unknown as typeof fetch })).resolves.toEqual({ enabled: false, source: 'flag' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
