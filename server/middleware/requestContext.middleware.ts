import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger';

const QUIET_PREFIXES = ['/api/health'];

export interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Assigns a correlation ID (echoing a sane inbound X-Request-Id), returns it on
 * every response, and emits one structured access log line per request.
 * Health probes are only logged when they fail.
 */
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const inbound = req.get('x-request-id');
  const requestId =
    inbound && /^[A-Za-z0-9._-]{8,64}$/.test(inbound) ? inbound : crypto.randomBytes(8).toString('hex');
  (req as RequestWithId).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    const quiet = QUIET_PREFIXES.some((prefix) => req.path.startsWith(prefix)) && res.statusCode < 400;
    if (quiet) return;
    logger.info(
      {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Date.now() - startedAt,
        requestId,
      },
      '[HTTP] request'
    );
  });

  next();
}
