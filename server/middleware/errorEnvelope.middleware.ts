import { Request, Response, NextFunction } from 'express';
import { RequestWithId } from './requestContext.middleware';

const STATUS_FALLBACK: Record<number, string> = {
  400: 'Request failed',
  401: 'Authentication required',
  403: 'You do not have access to this resource',
  404: 'Not found',
  409: 'Request conflict',
  413: 'Payload is too large',
  429: 'Too many requests',
};

function normalizeErrorBody(body: any, statusCode: number, requestId: string): any {
  if (statusCode < 400 || !body || typeof body !== 'object' || Array.isArray(body)) return body;
  if ('jsonrpc' in body) return body;

  if (!('error' in body)) {
    if (typeof body.message === 'string') {
      return { ...body, error: body.message, requestId };
    }
    return { ...body, error: STATUS_FALLBACK[statusCode] || 'Request failed', requestId };
  }

  const rawError = body.error;
  const message =
    typeof rawError === 'string'
      ? rawError
      : rawError && typeof rawError === 'object' && typeof rawError.message === 'string'
        ? rawError.message
        : STATUS_FALLBACK[statusCode] || 'Request failed';

  return { ...body, error: message, requestId };
}

/**
 * Every REST error response uses the same `{ error, requestId }` envelope.
 * Wrapping res.json keeps legacy route handlers compatible while removing shape drift.
 */
export function errorEnvelope(req: Request, res: Response, next: NextFunction) {
  if (req.path.startsWith('/api/webhooks')) return next();

  const originalJson = res.json.bind(res);
  res.json = (body: any) => {
    const requestId = (req as RequestWithId).requestId || 'unknown';
    return originalJson(normalizeErrorBody(body, res.statusCode, requestId));
  };
  next();
}
