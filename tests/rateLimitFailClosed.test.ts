import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRateLimiter } from '../server/middleware/rateLimit.middleware';
import { resetUpstashBackoff } from '../server/lib/redis';

const makeReq = (headers: Record<string, string> = {}): any => ({ headers, ip: '10.0.0.1', socket: {} });
const makeRes = (): any => {
  const r: any = { statusCode: 200, headers: {} as Record<string, any> };
  r.setHeader = (k: string, v: any) => { r.headers[k.toLowerCase()] = v; };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  return r;
};

const saved = { ...process.env };

describe('rate limiter fail-closed and IP extraction', () => {
  beforeEach(() => {
    resetUpstashBackoff();
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
  });
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
  });

  it('returns 503 instead of using per-instance memory when shared limiting fails and failClosed is set', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('upstash down')));
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, keyPrefix: 'fc_test', failClosed: true });
    const res = makeRes();
    const next = vi.fn();

    await limiter(makeReq(), res, next);

    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('5');
    expect(res.body.error).toMatch(/temporarily unavailable/i);
    expect(next).not.toHaveBeenCalled();
  });

  it('falls back to in-memory limiting when failClosed is not set', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('upstash down')));
    const limiter = createRateLimiter({ windowMs: 60_000, max: 2, keyPrefix: 'fallback_test' });
    for (let i = 0; i < 2; i++) {
      const res = makeRes();
      const next = vi.fn();
      await limiter(makeReq(), res, next);
      expect(next).toHaveBeenCalledOnce();
      expect(res.statusCode).toBe(200);
    }
    const res = makeRes();
    const next = vi.fn();
    await limiter(makeReq(), res, next);
    expect(res.statusCode).toBe(429);
  });

  it('falls back to in-memory limiting in production when no shared store is configured', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    process.env.NODE_ENV = 'production';
    const fetchMock = vi.fn().mockRejectedValue(new Error('should not be called'));
    vi.stubGlobal('fetch', fetchMock);

    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, keyPrefix: 'prod_unconfigured', failClosed: true });

    const first = makeRes();
    const next1 = vi.fn();
    await limiter(makeReq({ 'x-real-ip': '203.0.113.10' }), first, next1);
    expect(first.statusCode).toBe(200);
    expect(next1).toHaveBeenCalledOnce();

    const second = makeRes();
    const next2 = vi.fn();
    await limiter(makeReq({ 'x-real-ip': '203.0.113.10' }), second, next2);
    expect(second.statusCode).toBe(429);
    expect(next2).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts Vercel KV REST credentials when UPSTASH aliases are absent', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io/';
    process.env.KV_REST_API_TOKEN = 'kvtok';
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ result: [1, 60_000] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, keyPrefix: 'kv_alias', failClosed: true });
    const res = makeRes();
    const next = vi.fn();
    await limiter(makeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(next).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://kv.example.upstash.io');
    expect(init.headers.Authorization).toBe('Bearer kvtok');
    expect(init.body).toContain('PEXPIRE');
  });

  it('increments and sets expiry in one atomic Redis script (no follow-up expiry request)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ result: [2, 30_000] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, keyPrefix: 'atomic_test' });
    const res = makeRes();
    const next = vi.fn();

    await limiter(makeReq({ 'x-real-ip': '203.0.113.20' }), res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://example.upstash.io');
    const body = JSON.parse(init.body);
    expect(body[0]).toBe('EVAL');
    expect(body[1]).toContain("redis.call('INCR'");
    expect(body[1]).toContain("redis.call('PEXPIRE'");
    expect(body[2]).toBe('1');
    expect(body[3]).toBe('midas:atomic_test:203.0.113.20');
    expect(body[4]).toBe('60000');
    expect(res.headers['x-ratelimit-remaining']).toBe('3');
  });

  it('caches a Upstash failure briefly instead of retrying (or hanging) every request', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('upstash timeout'));
    vi.stubGlobal('fetch', fetchMock);
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, keyPrefix: 'backoff_test', failClosed: true });

    const first = makeRes();
    await limiter(makeReq(), first, vi.fn());
    const second = makeRes();
    await limiter(makeReq(), second, vi.fn());

    expect(first.statusCode).toBe(503);
    expect(second.statusCode).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('prefers the platform x-vercel-forwarded-for header and the right-most XFF hop', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, keyPrefix: 'vercel_ip_test' });

    const first = makeRes();
    await limiter(makeReq({ 'x-vercel-forwarded-for': '198.51.100.7', 'x-forwarded-for': '1.1.1.1, 10.0.0.1' }), first, vi.fn());
    expect(first.statusCode).toBe(200);

    const second = makeRes();
    await limiter(makeReq({ 'x-vercel-forwarded-for': '198.51.100.7', 'x-forwarded-for': '2.2.2.2, 10.0.0.1' }), second, vi.fn());
    expect(second.statusCode).toBe(429);

    // Without x-real-ip / Vercel header, a spoofed left-most XFF must not mint a fresh bucket when the proxy hop stays the same.
    const rightFirst = makeRes();
    await limiter(makeReq({ 'x-vercel-forwarded-for': '', 'x-forwarded-for': '3.3.3.3, 203.0.113.50' }), rightFirst, vi.fn());
    expect(rightFirst.statusCode).toBe(200);
    const rightSecond = makeRes();
    await limiter(makeReq({ 'x-vercel-forwarded-for': '', 'x-forwarded-for': '4.4.4.4, 203.0.113.50' }), rightSecond, vi.fn());
    expect(rightSecond.statusCode).toBe(429);
  });

  it('keys on x-real-ip before client-controlled x-forwarded-for', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1, keyPrefix: 'realip_test' });

    const first = makeRes();
    await limiter(makeReq({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' }), first, vi.fn());
    expect(first.statusCode).toBe(200);

    // Rotating the spoofable XFF left-most value must not yield a fresh bucket for the same real IP.
    const second = makeRes();
    await limiter(makeReq({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '2.2.2.2' }), second, vi.fn());
    expect(second.statusCode).toBe(429);
  });
});
