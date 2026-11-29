function getUpstashConfig(): { baseUrl: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { baseUrl: url.replace(/\/$/, ''), token };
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

export async function redisIncrWithWindow(
  key: string,
  windowSeconds: number
): Promise<{ count: number; ttlSec: number } | null> {
  const cfg = getUpstashConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['TTL', key],
      ]),
      signal: AbortSignal.timeout(1_500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Array<{ result: number }>;
    const count = Number(data?.[0]?.result || 1);
    let ttlSec = Number(data?.[1]?.result ?? -1);
    if (ttlSec < 0) {
      await fetch(`${cfg.baseUrl}/expire/${encodeURIComponent(key)}/${Math.max(1, windowSeconds)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(1_000),
      }).catch(() => {});
      ttlSec = windowSeconds;
    }
    return { count, ttlSec };
  } catch {
    return null;
  }
}