import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { logger } from '../config/logger';
import { incidentService } from '../services/incident.service';
import { systemLogService } from '../services/systemLog.service';

/** Last-resort handler: friendly JSON for clients, full detail in logs, and a throttled alert to admins for real server faults. */
export function errorHandler(err: any, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  const status = Number(err?.status || err?.statusCode) || 500;
  const requestId = (req as any).requestId || crypto.randomBytes(4).toString('hex');
  if (!res.getHeader('X-Request-Id')) res.setHeader('X-Request-Id', requestId);
  if (status >= 500) {
    logger.error({ err: err?.message, stack: err?.stack, path: req.path, method: req.method, requestId }, '[HTTP] Unhandled server error');
    void systemLogService.record({
      level: 'error',
      source: 'http',
      message: String(err?.message || 'Unhandled server error'),
      path: req.path,
      method: req.method,
      statusCode: status,
      requestId,
      userId: (req as any).user?.id,
      context: { name: err?.name, stack: String(err?.stack || '').slice(0, 4000) },
    });
    const route = `${req.method} ${req.path.replace(/[0-9a-f-]{16,}/gi, ':id')}`;
    void incidentService.report(`http500:${route}`, `Server error on ${route}`, `${String(err?.message || 'Unknown error').slice(0, 300)}\nRequest ID: ${requestId}`);
  }
  res.status(status).json({
    error: status >= 500 ? 'Something went wrong on our side. Please try again.' : String(err?.message || 'Request failed'),
    requestId,
  });
}
