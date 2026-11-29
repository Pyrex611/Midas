import prisma from '../lib/prisma';
import { env } from '../config/env';
import { planGuardService } from './billing/planGuard.service';

export class SenderService {
  /**
   * Atomically evaluates whether a sender has crossed into a new calendar day (UTC)
   * relative to its lastSentReset timestamp. Using a conditional SQL update prevents
   * concurrent non-cron paths (send-now, direct inbox sends) from double-incrementing
   * warmup or wiping out concurrent intraday send counts, and caps auto-warmup
   * growth at MAX_WARMUP_DAILY_LIMIT while preserving higher manual dailyLimits.
   */
  async ensureSenderDailyReset(senderId: string): Promise<any> {
    const maxWarmupLimit = env.MAX_WARMUP_DAILY_LIMIT || 50;

    await prisma.$executeRaw`
      UPDATE "Sender"
      SET "sent_count_today" = 0,
          "last_sent_reset" = NOW(),
          "warmup_day" = "warmup_day" + 1,
          "daily_limit" = GREATEST("daily_limit", LEAST("daily_limit" + 5, ${maxWarmupLimit}))
      WHERE id = ${senderId}
      AND ("last_sent_reset" AT TIME ZONE 'UTC')::date < (NOW() AT TIME ZONE 'UTC')::date
    `;

    return prisma.sender.findUnique({
      where: { id: senderId },
      include: { domain: true },
    });
  }

  async createSender(
    userId: string,
    domainId: string,
    localPart: string,
    displayName?: string | null,
    dailyLimit: number = 20
  ) {
    await planGuardService.assertSenderCapacity(userId);

    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');
    if (!domain.sendTestPassedAt) {
      throw new Error("This domain hasn't passed its send test yet — run the connectivity test before adding senders.");
    }

    const clean = localPart.toLowerCase().trim().replace(/[^a-z0-9._-]/g, '');
    if (!clean) throw new Error('Invalid sender address');

    return prisma.sender.create({
      data: {
        domainId,
        userId,
        localPart: clean,
        displayName: displayName || null,
        dailyLimit,
      },
      include: { domain: true },
    });
  }

  async listSendersForDomain(userId: string, domainId: string) {
    return prisma.sender.findMany({
      where: { domainId, userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listAllSendersForUser(userId: string) {
    return prisma.sender.findMany({
      where: { userId },
      include: { domain: { select: { domainName: true, status: true, sendTestPassedAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async updateSender(
    userId: string,
    senderId: string,
    data: { displayName?: string; dailyLimit?: number; status?: 'active' | 'paused' }
  ) {
    const result = await prisma.sender.updateMany({
      where: { id: senderId, userId },
      data,
    });
    if (result.count === 0) throw new Error('Sender not found');
    return prisma.sender.findUnique({ where: { id: senderId } });
  }

  async deleteSender(userId: string, senderId: string) {
    const result = await prisma.sender.deleteMany({ where: { id: senderId, userId } });
    if (result.count === 0) throw new Error('Sender not found');
  }
}

export const senderService = new SenderService();