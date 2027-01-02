import { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger';

export function requestTimeoutGuard(timeoutMs: number = 15000) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Allow long-running one-time database migration requests to use Vercel's full maxDuration
    if (req.originalUrl.startsWith('/api/admin/migration')) {
      return next();
    }

    // AI, repository, and DNS provisioning operations get the full function budget (vercel.json maxDuration: 300s).
    const isLongRunning = /\/(api\/(ai|github|town-crier|campaigns|knowledge|leads|inbox|mcp|domains|artifacts|cron|registrar)|mcp)(\/|\?|$)|generate|draft|enrich/.test(req.originalUrl);
    const effectiveTimeoutMs = isLongRunning ? 290000 : timeoutMs;

    const timer = setTimeout(() => {
      if (res.headersSent) return;
      logger.error(
        { method: req.method, path: req.originalUrl, timeoutMs },
        'Request exceeded timeout guard — likely a hung upstream dependency'
      );
      res.status(503).json({
        error: 'This request is taking much longer than expected and has been stopped. Please try again shortly.',
      });
    }, effectiveTimeoutMs);

    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}