import prisma from '../lib/prisma';
import { logger } from '../config/logger';

export type SystemLogLevel = 'error' | 'warn' | 'info';

export interface SystemLogInput {
  level?: SystemLogLevel;
  source: string;
  message: string;
  path?: string;
  method?: string;
  statusCode?: number;
  requestId?: string;
  userId?: string;
  context?: Record<string, unknown>;
}

const SENSITIVE_KEY = /authorization|cookie|token|password|secret|api[_-]?key|passphrase/i;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/** Drops credential-looking keys and caps deep values so logs stay safe to store and display. */
export function sanitizeLogContext(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  if (typeof value !== 'object') return value;
  if (depth > 4) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 25).map((item) => sanitizeLogContext(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
    if (SENSITIVE_KEY.test(key)) {
      out[key] = '[redacted]';
    } else {
      out[key] = sanitizeLogContext(val, depth + 1);
    }
  }
  return out;
}

class SystemLogService {
  private lastPrunedAt = 0;

  /** Persists an operational log line for the admin log viewer. Never throws. */
  async record(input: SystemLogInput): Promise<void> {
    try {
      await prisma.systemLog.create({
        data: {
          level: input.level || 'error',
          source: String(input.source || 'app').slice(0, 60),
          message: String(input.message || 'Unknown error').slice(0, 2000),
          path: input.path ? String(input.path).slice(0, 300) : null,
          method: input.method ? String(input.method).slice(0, 12) : null,
          statusCode: typeof input.statusCode === 'number' ? input.statusCode : null,
          requestId: input.requestId ? String(input.requestId).slice(0, 64) : null,
          userId: input.userId ? String(input.userId).slice(0, 64) : null,
          context: input.context ? (sanitizeLogContext(input.context) as any) : undefined,
        },
      });
      if (Date.now() - this.lastPrunedAt > 60 * 60 * 1000) {
        this.lastPrunedAt = Date.now();
        void prisma.systemLog.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } } }).catch(() => {});
      }
    } catch (err: any) {
      logger.error({ err: err?.message, source: input.source }, '[SYSLOG] Could not persist log entry');
    }
  }

  async list(filters: { level?: string; source?: string; requestId?: string; q?: string; limit?: number } = {}) {
    const limit = Math.min(200, Math.max(1, Math.floor(Number(filters.limit) || 50)));
    const where: any = {};
    if (filters.level && ['error', 'warn', 'info'].includes(filters.level)) where.level = filters.level;
    if (filters.source) where.source = String(filters.source).slice(0, 60);
    if (filters.requestId) where.requestId = String(filters.requestId).slice(0, 64);
    if (filters.q) {
      const q = String(filters.q).slice(0, 120);
      where.OR = [{ message: { contains: q, mode: 'insensitive' } }, { path: { contains: q, mode: 'insensitive' } }];
    }
    const [logs, total] = await Promise.all([
      prisma.systemLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit }),
      prisma.systemLog.count({ where }),
    ]);
    return { logs, total, limit };
  }
}

export const systemLogService = new SystemLogService();
