import prisma from '../lib/prisma';
import { emailService } from './email.service';
import { senderService } from './sender.service';
import { sandboxService } from './sandbox.service';
import { logger } from '../config/logger';

export class DigestService {
  async sendWeeklyOwnerDigests(options?: { force?: boolean }): Promise<{ sent: number; skipped: number }> {
    const summary = { sent: 0, skipped: 0 };
    const now = new Date();

    // Execute strictly on Mondays (UTC) unless forced manually
    if (!options?.force && now.getUTCDay() !== 1) {
      return summary;
    }

    const sixDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const eligibleSettings = await prisma.userSettings.findMany({
      where: {
        digestEnabled: true,
        OR: [{ lastDigestSentAt: null }, { lastDigestSentAt: { lt: sixDaysAgo } }],
      },
      include: {
        user: { select: { id: true, email: true, name: true } },
        dedicatedNewsletterSender: { include: { domain: true } },
      },
      take: 15,
    });

    for (const st of eligibleSettings) {
      try {
        const userId = st.userId;
        const [
          outboundSent,
          humanOpens,
          repliesCount,
          bouncesCount,
          newSubscribers,
          recoveredCarts,
        ] = await Promise.all([
          prisma.outboundEmail.count({
            where: { userId, isIncoming: false, sentAt: { gte: sevenDaysAgo } },
          }),
          prisma.outboundEmail.count({
            where: { userId, isIncoming: false, openedAt: { gte: sevenDaysAgo } },
          }),
          prisma.outboundEmail.count({
            where: { userId, isIncoming: true, sentAt: { gte: sevenDaysAgo } },
          }),
          prisma.outboundEmail.count({
            where: { userId, isIncoming: false, bouncedAt: { gte: sevenDaysAgo } },
          }),
          prisma.newsletterRecipient.count({
            where: { userId, status: 'SUBSCRIBED', createdAt: { gte: sevenDaysAgo } },
          }),
          prisma.captureSession.count({
            where: { userId, status: 'RECOVERED', completedAt: { gte: sevenDaysAgo } },
          }),
        ]);

        const totalActivity = outboundSent + newSubscribers + repliesCount + recoveredCarts;
        if (totalActivity === 0 && !options?.force) {
          summary.skipped++;
          continue;
        }

        const openRate = outboundSent > 0 ? Math.round((humanOpens / outboundSent) * 100) : 0;
        const ownerName = st.user.name || st.user.email.split('@')[0];

        const bodyText = [
          `Hi ${ownerName},`,
          '',
          `Here is your 7-day MIDAS Deliverability & Audience Digest:`,
          '',
          `• Cold Emails Dispatched: ${outboundSent}`,
          `• Human Open Rate (Bot-Filtered): ${openRate}% (${humanOpens} opens)`,
          `• Prospect Replies Captured: ${repliesCount}`,
          `• Bounces Recorded: ${bouncesCount}`,
          `• New Town Crier Subscribers: ${newSubscribers}`,
          `• Cart Recovery Conversions: ${recoveredCarts}`,
          '',
          `Manage notifications or disable this weekly digest anytime under Profile -> Settings.`,
        ].join('\n');

        let dispatched = false;
        let sender =
          st.dedicatedNewsletterSender?.status === 'active' &&
          st.dedicatedNewsletterSender.domain?.status === 'active'
            ? await senderService.ensureSenderDailyReset(st.dedicatedNewsletterSender.id)
            : null;

        if (!sender) {
          const fallback = await prisma.sender.findFirst({
            where: { userId, status: 'active', domain: { status: 'active' } },
            include: { domain: true },
          });
          if (fallback) sender = await senderService.ensureSenderDailyReset(fallback.id);
        }

        if (sender) {
          const res = await emailService.sendEmailNow(
            { ...sender.domain, senderLocalPart: sender.localPart },
            st.user.email,
            `MIDAS Weekly Digest: ${repliesCount} replies · +${newSubscribers} subscribers`,
            bodyText.replace(/\n/g, '<br>'),
            bodyText,
            `tc_digest_${userId}_${now.toISOString().slice(0, 10)}`,
            st.companyName || 'MIDAS Telemetry',
            undefined,
            undefined,
            undefined,
            {
              brandName: st.companyName || 'MIDAS',
              brandInitials: st.brandInitials || 'M',
              brandColorHex: st.brandColorHex || '#4A2559',
              logoUrl: st.logoUrl,
              brandingEnabled: true,
              templateStyle: 'card',
            }
          );
          dispatched = res.success;
        } else if (sandboxService.isConfigured()) {
          const sb = await sandboxService.sendSandboxTest({
            userId,
            userEmail: st.user.email,
            toEmail: st.user.email,
            subject: `[MIDAS SANDBOX] Weekly Digest: ${repliesCount} replies · +${newSubscribers} subscribers`,
            body: bodyText,
          });
          dispatched = sb.success;
        }

        if (dispatched) {
          await prisma.userSettings.update({
            where: { userId },
            data: { lastDigestSentAt: now },
          });
          summary.sent++;
        } else {
          summary.skipped++;
        }
      } catch (err: any) {
        logger.warn({ err: err?.message, userId: st.userId }, '[DIGEST] Weekly owner digest failed');
        summary.skipped++;
      }
    }

    return summary;
  }
}

export const digestService = new DigestService();