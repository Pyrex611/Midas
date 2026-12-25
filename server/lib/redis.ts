import { logger } from '../config/logger';

export function getUpstashConfig(): { baseUrl: string; token: string } | null {
  const pairs: Array<[string | undefined, string | undefined]> = [
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
  ];
  for (const [rawUrl, rawToken] of pairs) {
    const url = rawUrl?.trim();
    const token = rawToken?.trim();
    if (url && token) return { baseUrl: url.replace(/\/$/, ''), token };
  }
  return null;
}

export function isRedisConfigured(): boolean {
  return Boolean(getUpstashConfig());
}

export async function redisGet(key: string): Promise<string | null> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.baseUrl}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(1_500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { result: string | null };
    return data?.result ?? null;
  } catch {
    return null;
  }
}

export async function redisSet(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  const cfg = getUpstashConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([['SET', key, value, 'EX', String(Math.max(1, ttlSeconds))]]),
      signal: AbortSignal.timeout(1_500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function redisSetNx(key: string, value: string, ttlSeconds: number): Promise<'ACQUIRED' | 'EXISTS' | 'UNAVAILABLE'> {
  const cfg = getUpstashConfig();
  if (!cfg) return 'UNAVAILABLE';
  try {
    const res = await fetch(`${cfg.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([['SET', key, value, 'EX', String(Math.max(1, ttlSeconds)), 'NX']]),
      signal: AbortSignal.timeout(1_500),
    });
    if (!res.ok) return 'UNAVAILABLE';
    const data = (await res.json()) as Array<{ result: string | null }>;
    return data?.[0]?.result === 'OK' ? 'ACQUIRED' : 'EXISTS';
  } catch {
    return 'UNAVAILABLE';
  }
}

export async function redisDel(key: string): Promise<void> {
  const cfg = getUpstashConfig();
  if (!cfg) return;
  await fetch(`${cfg.baseUrl}/del/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}` },
    signal: AbortSignal.timeout(1_000),
  }).catch(() => {});
}

// INCR and expiry in one atomic script: a failed/dropped second request can no longer leave a key without TTL.
const RATE_LIMIT_INCR_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if count == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

const UPSTASH_FAILURE_BACKOFF_MS = 10_000;
const UPSTASH_FAILURE_LOG_INTERVAL_MS = 60_000;
let upstashFailureBackoffUntil = 0;
let lastUpstashFailureLogAt = 0;

function noteUpstashFailure(reason: string): void {
  const now = Date.now();
  upstashFailureBackoffUntil = now + UPSTASH_FAILURE_BACKOFF_MS;
  if (now - lastUpstashFailureLogAt >= UPSTASH_FAILURE_LOG_INTERVAL_MS) {
    lastUpstashFailureLogAt = now;
    logger.warn({ reason }, '[REDIS] Upstash request failed; shared rate limiting is degraded');
  }
}

export function resetUpstashBackoff(): void {
  upstashFailureBackoffUntil = 0;
}

export async function redisRateLimitIncr(
  key: string,
  windowMs: number
): Promise<{ count: number; ttlMs: number } | null> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  if (Date.now() < upstashFailureBackoffUntil) return null;

  const safeWindowMs = Math.max(1, Math.floor(windowMs));
  try {
    const res = await fetch(cfg.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      // Upstash REST EVAL is sent to the database root as ["EVAL", script, numkeys, ...].
      body: JSON.stringify(['EVAL', RATE_LIMIT_INCR_SCRIPT, '1', key, String(safeWindowMs)]),
      signal: AbortSignal.timeout(1_500),
    });
    if (!res.ok) {
      noteUpstashFailure(`HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { result?: [number, number] };
    const count = Number(data?.result?.[0]);
    const ttlMs = Number(data?.result?.[1]);
    if (!Number.isFinite(count) || count <= 0) {
      noteUpstashFailure('unexpected EVAL response');
      return null;
    }
    return { count, ttlMs: Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : safeWindowMs };
  } catch (err: any) {
    noteUpstashFailure(err?.message || 'request failed');
    return null;
  }
}

export async function redisIncrWithWindow(
  key: string,
  windowSeconds: number
): Promise<{ count: number; ttlSec: number } | null> {
  const result = await redisRateLimitIncr(key, Math.max(1, windowSeconds) * 1000);
  if (!result) return null;
  return { count: result.count, ttlSec: Math.max(1, Math.ceil(result.ttlMs / 1000)) };
}