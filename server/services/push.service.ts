import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';

class PushService {
  private configured: boolean | null = null;

  private webpush: typeof import('web-push') | null = null;

  /** Loaded lazily and defensively: a problem with this optional library must never stop the server from starting. */
  private lib(): typeof import('web-push') | null {
    if (this.webpush) return this.webpush;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      this.webpush = require('web-push');
    } catch (err: any) {
      logger.error({ err: err?.message }, '[PUSH] web-push could not be loaded; push alerts are disabled');
      this.webpush = null;
    }
    return this.webpush;
  }

  private ensure(): boolean {
    if (this.configured !== null) return this.configured;
    if (!this.lib()) { this.configured = false; return false; }
    const pub = process.env.VAPID_PUBLIC_KEY || env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY || env.VAPID_PRIVATE_KEY;
    const subject = process.env.VAPID_SUBJECT || env.VAPID_SUBJECT || 'mailto:support@pyrexxai.com';
    if (pub && priv) { this.lib()!.setVapidDetails(subject, pub, priv); this.configured = true; }
    else this.configured = false;
    return this.configured;
  }

  publicKey(): string | null {
    return this.ensure() ? (process.env.VAPID_PUBLIC_KEY || env.VAPID_PUBLIC_KEY || null) : null;
  }

  async subscribe(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, userAgent?: string) {
    return prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 200) },
      create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, userAgent: userAgent?.slice(0, 200) },
    });
  }

  async unsubscribe(userId: string, endpoint: string) {
    await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } });
  }

  /** Sends to every device of a user. Dead subscriptions are removed. Never throws. */
  async sendToUser(userId: string, payload: { title: string; body: string; url?: string; tag?: string }) {
    if (!this.ensure()) return;
    try {
      const subs = await prisma.pushSubscription.findMany({ where: { userId }, take: 10 });
      await Promise.all(subs.map(async (s) => {
        try {
          await this.lib()!.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
        } catch (err: any) {
          if (err?.statusCode === 404 || err?.statusCode === 410) await prisma.pushSubscription.deleteMany({ where: { endpoint: s.endpoint } });
          else logger.warn({ status: err?.statusCode }, '[PUSH] delivery failed');
        }
      }));
    } catch (err: any) {
      logger.error({ error: err.message }, '[PUSH] send failed');
    }
  }
}

export const pushService = new PushService();
