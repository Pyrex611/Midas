import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRateLimiter } from '../server/middleware/rateLimit.middleware';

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
