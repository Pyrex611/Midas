import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth.middleware';
import { redisGet, redisSet, redisSetNx, redisDel } from '../lib/redis';

interface CachedResponse {
  inFlight: boolean;
  statusCode?: number;
  body?: any;
  expiresAt: number;
}

const localCache = new Map<string, CachedResponse>();
const TTL_SEC = 300;
const TTL_MS = TTL_SEC * 1000;

export function idempotencyGuard() {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const rawKey = req.headers['idempotency-key'] as string | undefined;
    if (!rawKey || !rawKey.trim()) {
      return next();
    }

    const userId = req.user?.id || 'anon';
    const cacheKey = `midas:idem:${userId}:${req.method}:${req.baseUrl}${req.path}:${rawKey.trim()}`;
    const now = Date.now();

    // 1. Distributed Upstash Redis path when configured
    const existingRaw = await redisGet(cacheKey);
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw) as CachedResponse;
        if (parsed.inFlight) {
          return res.status(409).json({
            error: 'An identical request with this Idempotency-Key is currently in progress.',
          });
        }
        if (parsed.statusCode && parsed.body !== undefined) {
          res.setHeader('X-Idempotent-Replay', 'true');
          return res.status(parsed.statusCode).json(parsed.body);
        }
      } catch {}
    }

    const nxStatus = await redisSetNx(cacheKey, JSON.stringify({ inFlight: true, expiresAt: now + 60_000 }), 60);
    if (nxStatus === 'EXISTS') {
      const recheckRaw = await redisGet(cacheKey);
      if (recheckRaw) {
        try {
          const parsed = JSON.parse(recheckRaw) as CachedResponse;
          if (!parsed.inFlight && parsed.statusCode && parsed.body !== undefined) {
            res.setHeader('X-Idempotent-Replay', 'true');
            return res.status(parsed.statusCode).json(parsed.body);
          }
        } catch {}
      }
      return res.status(409).json({
        error: 'An identical request with this Idempotency-Key is currently in progress.',
      });
    }

    // 2. Local in-memory fallback when Upstash Redis is absent
    if (nxStatus === 'UNAVAILABLE') {
      if (localCache.size > 1000) {
        for (const [k, v] of localCache.entries()) {
          if (v.expiresAt <= now) localCache.delete(k);
        }
      }

      const existing = localCache.get(cacheKey);
      if (existing && existing.expiresAt > now) {
        if (existing.inFlight) {
          return res.status(409).json({
            error: 'An identical request with this Idempotency-Key is currently in progress.',
          });
        }
        if (existing.statusCode && existing.body !== undefined) {
          res.setHeader('X-Idempotent-Replay', 'true');
          return res.status(existing.statusCode).json(existing.body);
        }
      }
      localCache.set(cacheKey, { inFlight: true, expiresAt: now + TTL_MS });
    }

    let completed = false;
    const originalJson = res.json.bind(res);

    res.json = (body: any) => {
      completed = true;
      if (res.statusCode < 500) {
        const record: CachedResponse = {
          inFlight: false,
          statusCode: res.statusCode,
          body,
          expiresAt: Date.now() + TTL_MS,
        };
        localCache.set(cacheKey, record);
        if (nxStatus === 'ACQUIRED') {
          redisSet(cacheKey, JSON.stringify(record), TTL_SEC).catch(() => {});
        }
      } else {
        localCache.delete(cacheKey);
        if (nxStatus === 'ACQUIRED') redisDel(cacheKey).catch(() => {});
      }
      return originalJson(body);
    };

    res.on('close', () => {
      if (!completed) {
        const current = localCache.get(cacheKey);
        if (current?.inFlight) localCache.delete(cacheKey);
        if (nxStatus === 'ACQUIRED') redisDel(cacheKey).catch(() => {});
      }
    });

    next();
  };
}