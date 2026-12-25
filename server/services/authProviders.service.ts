export type GoogleOAuthMode = 'auto' | 'true' | 'false';

export type GoogleOAuthSource = 'flag' | 'supabase' | 'unconfigured' | 'probe_failed';

export interface GoogleOAuthResolution {
  enabled: boolean;
  source: GoogleOAuthSource;
}

export interface ResolveGoogleOAuthOptions {
  mode?: string;
  supabaseUrl?: string | null;
  supabaseAnonKey?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  now?: number;
  useCache?: boolean;
}

const DEFAULT_CACHE_TTL_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 2500;

interface SupabaseAuthSettings {
  external?: {
    google?: boolean;
  };
}

let cachedProbe: { enabled: boolean; source: GoogleOAuthSource; expiresAt: number } | null = null;

export function normalizeGoogleOAuthMode(value: string | undefined): GoogleOAuthMode {
  const normalized = (value || 'auto').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'enabled') return 'true';
  if (normalized === 'false' || normalized === '0' || normalized === 'disabled') return 'false';
  return 'auto';
}

export function resetGoogleOAuthProbeCache(): void {
  cachedProbe = null;
}

export async function resolveGoogleOAuth(options: ResolveGoogleOAuthOptions): Promise<GoogleOAuthResolution> {
  const mode = normalizeGoogleOAuthMode(options.mode);
  if (mode === 'true') return { enabled: true, source: 'flag' };
  if (mode === 'false') return { enabled: false, source: 'flag' };

  const supabaseUrl = (options.supabaseUrl || '').trim().replace(/\/+$/, '');
  const supabaseAnonKey = (options.supabaseAnonKey || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { enabled: false, source: 'unconfigured' };
  }

  const now = options.now ?? Date.now();
  const useCache = options.useCache !== false;
  if (useCache && cachedProbe && cachedProbe.expiresAt > now) {
    return { enabled: cachedProbe.enabled, source: cachedProbe.source };
  }
  const cache = (enabled: boolean, source: GoogleOAuthSource) => {
    if (useCache) {
      cachedProbe = {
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
    const enabled = data?.external?.google === true;
    cache(enabled, 'supabase');
    return { enabled, source: 'supabase' };
  } catch {
    cache(false, 'probe_failed');
    return { enabled: false, source: 'probe_failed' };
  } finally {
    clearTimeout(timer);
  }
}
