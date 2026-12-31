export type OAuthMode = 'auto' | 'true' | 'false';
export type GoogleOAuthMode = OAuthMode;
export type GitHubOAuthMode = OAuthMode;

export type OAuthSource = 'flag' | 'supabase' | 'unconfigured' | 'probe_failed';
export type GoogleOAuthSource = OAuthSource;
export type GitHubOAuthSource = OAuthSource;

export interface OAuthResolution {
  enabled: boolean;
  source: OAuthSource;
}

export type GoogleOAuthResolution = OAuthResolution;
export type GitHubOAuthResolution = OAuthResolution;

export interface ResolveOAuthOptions {
  mode?: string;
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  now?: number;
  useCache?: boolean;
}
export type ResolveGoogleOAuthOptions = ResolveOAuthOptions;
export type ResolveGitHubOAuthOptions = ResolveOAuthOptions;

const DEFAULT_CACHE_TTL_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 2500;

type ProviderKey = 'google' | 'github';

interface SupabaseAuthSettings {
  external?: {
    google?: boolean;
    github?: boolean;
  };
}

const cachedProbes: Record<ProviderKey, { enabled: boolean; source: OAuthSource; expiresAt: number } | null> = {
  google: null,
  github: null,
};

export function normalizeOAuthMode(value: string | undefined): OAuthMode {
  const normalized = (value || 'auto').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'enabled') return 'true';
  if (normalized === 'false' || normalized === '0' || normalized === 'disabled') return 'false';
  return 'auto';
}

export const normalizeGoogleOAuthMode = normalizeOAuthMode;
export const normalizeGitHubOAuthMode = normalizeOAuthMode;

export function resetGoogleOAuthProbeCache(): void {
  cachedProbes.google = null;
}

export function resetGitHubOAuthProbeCache(): void {
  cachedProbes.github = null;
}

async function resolveProviderOAuth(provider: ProviderKey, options: ResolveOAuthOptions): Promise<OAuthResolution> {
  const mode = normalizeOAuthMode(options.mode);
  if (mode === 'true') return { enabled: true, source: 'flag' };
  if (mode === 'false') return { enabled: false, source: 'flag' };

  const supabaseUrl = (options.supabaseUrl || '').trim().replace(/\/+$/, '');
  const supabaseAnonKey = (options.supabaseAnonKey || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { enabled: false, source: 'unconfigured' };
  }

  const now = options.now ?? Date.now();
  const useCache = options.useCache !== false;
  const cachedProbe = cachedProbes[provider];
  if (useCache && cachedProbe && cachedProbe.expiresAt > now) {
    return { enabled: cachedProbe.enabled, source: cachedProbe.source };
  }
  const cache = (enabled: boolean, source: OAuthSource) => {
    if (useCache) {
      cachedProbes[provider] = {
        enabled,
        source,
        expiresAt: now + (options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS),
      };
    }
  };

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${supabaseUrl}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      cache(false, 'probe_failed');
      return { enabled: false, source: 'probe_failed' };
    }
    const data = (await res.json().catch(() => null)) as SupabaseAuthSettings | null;
    const enabled = data?.external?.[provider] === true;
    cache(enabled, 'supabase');
    return { enabled, source: 'supabase' };
  } catch {
    cache(false, 'probe_failed');
    return { enabled: false, source: 'probe_failed' };
  } finally {
    clearTimeout(timer);
  }
}

export const resolveGoogleOAuth = (options: ResolveOAuthOptions): Promise<OAuthResolution> =>
  resolveProviderOAuth('google', options);

export const resolveGitHubOAuth = (options: ResolveOAuthOptions): Promise<OAuthResolution> =>
  resolveProviderOAuth('github', options);
