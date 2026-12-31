import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { notificationService } from './notification.service';
import { systemLogService } from './systemLog.service';

const QUIET_MS = 30 * 60 * 1000;

/**
 * Alerts super admins (in-app, push, email) and the support mailbox when the platform has a problem.
 * Each incident key alerts at most once per 30 minutes, and reporting never throws or blocks the request.
 */
class IncidentService {
  private lastSent = new Map<string, number>();

  supportEmail(): string | null {
    return (process.env.SUPPORT_EMAIL || env.SUPPORT_EMAIL || '').trim() || null;
  }

  async report(key: string, title: string, detail: string): Promise<boolean> {
    const now = Date.now();
    if (now - (this.lastSent.get(key) || 0) < QUIET_MS) return false;
    this.lastSent.set(key, now);
    void systemLogService.record({
      level: 'error',
      source: 'incident',
      message: title,
      context: { key, detail: detail.slice(0, 1500) },
    });
    try {
      const admins = await prisma.user.findMany({ where: { isAdmin: true }, select: { id: true, email: true }, take: 20 });
      const text = `${title}\n\n${detail.slice(0, 1500)}\n\nTime: ${new Date().toISOString()}`;
      await Promise.allSettled(admins.map((a) => notificationService.create({ userId: a.id, title: `Platform issue: ${title}`.slice(0, 120), message: detail.slice(0, 200), type: 'URGENT', link: '/admin', metadata: { incidentKey: key } })));
      const { authEmailHookService } = await import('./authEmailHook.service');
      const recipients = new Set<string>(admins.map((a) => a.email).filter((e) => e && !e.endsWith('@clerk.local')));
      const support = this.supportEmail();
      if (support) recipients.add(support);
      await Promise.allSettled([...recipients].map((to) => authEmailHookService.sendPlatformEmail(to, `[MIDAS ALERT] ${title}`, text)));
      return true;
    } catch (err: any) {
      logger.error({ err: err?.message, key }, '[INCIDENT] Could not deliver alert');
      return false;
    }
  }
}

export const incidentService = new IncidentService();
