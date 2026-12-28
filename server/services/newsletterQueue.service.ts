import crypto from 'crypto';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { getInfraOrigin, getPublicOrigin } from '../lib/urls';
import { emailService } from './email.service';
import { personalisationService } from './personalisation.service';
import { notificationService } from './notification.service';
import { artifactService } from './artifact.service';
import { planGuardService } from './billing/planGuard.service';
import { captureRecoveryService } from './captureRecovery.service';
import { EspAttachment } from './esp/types';
import { env } from '../config/env';
import { withCronLock } from '../lib/cronLock';
import { isEmailBlocked } from '../lib/blocklist';
import { claimSenderDailySlot, releaseSenderDailySlot } from '../lib/senderQuota';
import { recoverStuckQueueRows } from '../lib/queueRecovery';
import { selectNewsletterSender } from '../lib/newsletterSender';

export class NewsletterQueueService {
  private async ensureRecipientUnsubscribeToken(recipientId: string, currentToken: string | null): Promise<string> {
    if (currentToken && currentToken.trim()) return currentToken.trim();
    const token = crypto.randomBytes(16).toString('hex');
    await prisma.newsletterRecipient.update({
      where: { id: recipientId },
      data: { unsubscribeToken: token },
    });
    return token;
  }

  async processNewsletterQueue(): Promise<{
    claimed: number;
    sent: number;
    deferred: number;
    failed: number;
    recoveries?: { claimed: number; sent: number; suppressed: number; deferred: number };
  }> {
    const summary: {
      claimed: number;
      sent: number;
      deferred: number;
      failed: number;
      recoveries?: { claimed: number; sent: number; suppressed: number; deferred: number };
    } = { claimed: 0, sent: 0, deferred: 0, failed: 0 };
    const batchSize = env.SEND_SWEEP_BATCH_SIZE || 5;
    const cooldownSeconds = env.SENDER_COOLDOWN_SECONDS || 20;

    const planLimitCache = new Map<string, boolean>();
    const blocklistCache = new Map<string, Array<{ pattern: string; scope?: string | null }>>();
    const artifactMapCache = new Map<string, Record<string, { id?: string; url: string; type: string; title: string }>>();
    const attachmentsCache = new Map<string, EspAttachment[]>();

    try {
      // Promote any scheduled broadcasts whose scheduledFor timestamp has arrived
      const dueScheduled = await prisma.newsletterBroadcast.findMany({
        where: {
          status: 'SCHEDULED',
          deliveryMode: 'EMAIL_AND_WEB',
          scheduledFor: { lte: new Date() },
        },
        select: { id: true, userId: true },
        take: 3,
      });
      for (const b of dueScheduled) {
        await this.queueBroadcast(b.id, b.userId, { triggerSweep: false }).catch((err) => {
          logger.warn({ err: err?.message, broadcastId: b.id }, '[NEWSLETTER] Scheduled broadcast promotion failed');
        });
      }

      // Requeue abandoned claims; hold rows that reached the provider so recovery can never double-send.
      await recoverStuckQueueRows(
        'NewsletterQueueItem',
        'Held for review: delivery outcome unknown after a worker restart. Check sent mail before re-queuing.'
      );

      await this.finalizeOrphanedBroadcasts();

      let itemIds: string[] = [];
      try {
        itemIds = await prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT q.id FROM "NewsletterQueueItem" q
            JOIN "NewsletterBroadcast" b ON q.broadcast_id = b.id
            WHERE q.status = 'PENDING'
            AND b.status IN ('QUEUED', 'SENDING')
            ORDER BY q.created_at ASC
            LIMIT ${batchSize}
            FOR UPDATE OF q SKIP LOCKED
          `;

          if (locked.length === 0) return [];
          const ids = locked.map(i => i.id);

          await tx.newsletterQueueItem.updateMany({
            where: { id: { in: ids } },
            data: { status: 'PROCESSING' },
          });

          return ids;
        }, { maxWait: 5000, timeout: 8000 });
      } catch (txErr: any) {
        logger.warn({ err: txErr?.message }, 'Newsletter queue claim transaction rolled back');
      }

      if (itemIds.length > 0) {
        summary.claimed = itemIds.length;

        const itemsToProcess = await prisma.newsletterQueueItem.findMany({
          where: { id: { in: itemIds } },
          include: {
            broadcast: {
              include: {
                gong: {
                  include: {
                    dedicatedSender: { include: { domain: true } },
                  },
                },
              },
            },
          },
        });

        const infraOrigin = getInfraOrigin();
        const publicOrigin = getPublicOrigin();

        for (const item of itemsToProcess) {
          let claimedSenderId: string | null = null;
          const releaseSenderSlot = async () => {
            if (!claimedSenderId) return;
            const senderId = claimedSenderId;
            claimedSenderId = null;
            await releaseSenderDailySlot(senderId);
          };
          try {
            const recipient = await prisma.newsletterRecipient.findUnique({
              where: { id: item.recipientId },
            });

            if (!recipient || recipient.status !== 'SUBSCRIBED') {
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'FAILED', error: 'Recipient is unsubscribed or removed' },
              });
              summary.failed++;
              continue;
            }

            if (!blocklistCache.has(item.userId)) {
              blocklistCache.set(item.userId, await prisma.blocklist.findMany({ where: { userId: item.userId } }));
            }
            if (isEmailBlocked(recipient.email, blocklistCache.get(item.userId) || [], 'newsletter')) {
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'FAILED', error: 'Recipient is suppressed for newsletter delivery' },
              });
              summary.failed++;
              continue;
            }

            if (!planLimitCache.has(item.userId)) {
              planLimitCache.set(item.userId, await planGuardService.isOverMonthlyEmailLimit(item.userId));
            }
            if (planLimitCache.get(item.userId)) {
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'PENDING' },
              });
              summary.deferred++;
              continue;
            }

            const userSettings = await prisma.userSettings.findUnique({
              where: { userId: item.userId },
              include: { dedicatedNewsletterSender: { include: { domain: true } } },
            });

            let eligibleSender = await selectNewsletterSender(item.userId, item.broadcast.gong, userSettings, cooldownSeconds);

            if (!eligibleSender) {
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'PENDING' },
              });
              summary.deferred++;
              continue;
            }

            if (eligibleSender.lastDispatchedAt) {
              const msSinceLast = Date.now() - new Date(eligibleSender.lastDispatchedAt).getTime();
              if (msSinceLast < cooldownSeconds * 1000) {
                await prisma.newsletterQueueItem.update({
                  where: { id: item.id },
                  data: { status: 'PENDING' },
                });
                summary.deferred++;
                continue;
              }
            }

            const claimed = await claimSenderDailySlot(eligibleSender.id);

            if (!claimed) {
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'PENDING' },
              });
              summary.deferred++;
              continue;
            }
            claimedSenderId = eligibleSender.id;

            const dispatchKey = item.id;
            // Moving to DISPATCHING is the point of no return: the recovery sweep never requeues it.
            const dispatchMark = await prisma.newsletterQueueItem.updateMany({
              where: { id: item.id, status: 'PROCESSING' },
              data: { status: 'DISPATCHING', idempotencyKey: dispatchKey },
            });
            if (dispatchMark.count === 0) {
              await releaseSenderSlot();
              continue;
            }

            if (!artifactMapCache.has(item.userId)) {
              artifactMapCache.set(item.userId, await artifactService.getArtifactMapForUser(item.userId));
            }
            const scopeKey = `${item.broadcastId}:${item.broadcast.gongId || 'none'}`;
            if (!attachmentsCache.has(scopeKey)) {
              attachmentsCache.set(
                scopeKey,
                await artifactService.resolveMimeAttachmentsForScope(item.userId, {
                  broadcastId: item.broadcastId,
                  gongId: item.broadcast.gongId,
                })
              );
            }

            const rawArtifacts = artifactMapCache.get(item.userId) || {};
            const artifacts = typeof artifactService.trackArtifactMap === 'function'
              ? artifactService.trackArtifactMap(rawArtifacts, { recipientId: recipient.id })
              : rawArtifacts;
            const mimeAttachments = attachmentsCache.get(scopeKey);

            const token = await this.ensureRecipientUnsubscribeToken(recipient.id, recipient.unsubscribeToken);
            const unsubUrl = `${infraOrigin}/api/public/town-crier/recipients/unsubscribe/${token}`;
            const managePreferencesUrl = `${publicOrigin}/p/${token}`;

            const { subject, body } = personalisationService.personalise(
              recipient,
              item.broadcast.subject,
              item.broadcast.body,
              null,
              eligibleSender.displayName || userSettings?.companyName || 'The Team',
              unsubUrl,
              {
                companyName: userSettings?.companyName,
                physicalAddress: userSettings?.physicalAddress,
                customOptOutText: userSettings?.customOptOutText,
                managePreferencesUrl,
                artifacts,
              }
            );

            const chosenTemplateStyle = item.broadcast.templateStyle || item.broadcast.gong?.templateStyle || 'card';

            const result = await emailService.sendEmailNow(
              { ...eligibleSender.domain, senderLocalPart: eligibleSender.localPart },
              recipient.email,
              subject,
              body.replace(/\n/g, '<br>'),
              body,
              `tc_${item.id}`,
              eligibleSender.displayName || userSettings?.companyName || null,
              undefined,
              unsubUrl,
              { idempotencyKey: dispatchKey },
              {
                brandName: userSettings?.companyName,
                brandInitials: userSettings?.brandInitials,
                brandColorHex: userSettings?.brandColorHex,
                logoUrl: userSettings?.logoUrl,
                brandingEnabled: userSettings?.brandingEnabled ?? true,
                templateStyle: chosenTemplateStyle,
              },
              mimeAttachments
            );

            if (result.success) {
              claimedSenderId = null;
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'SENT' },
              });
              await planGuardService.recordEmailSent(item.userId, 1);
              summary.sent++;
            } else {
              await releaseSenderSlot();
              await prisma.newsletterQueueItem.update({
                where: { id: item.id },
                data: { status: 'FAILED', error: result.error },
              });
              summary.failed++;
            }

            const remaining = await prisma.newsletterQueueItem.count({
              where: { broadcastId: item.broadcastId, status: { in: ['PENDING', 'PROCESSING', 'DISPATCHING'] } },
            });
            if (remaining === 0) {
              await this.finalizeBroadcast(item.broadcast);
            } else {
              await prisma.newsletterBroadcast.update({
                where: { id: item.broadcastId },
                data: { status: 'SENDING' },
              });
            }
          } catch (itemErr: any) {
            summary.failed++;
            await releaseSenderSlot();
            await prisma.newsletterQueueItem.update({
              where: { id: item.id },
              data: { status: 'FAILED', error: itemErr.message },
            });
          }
        }
      }

      summary.recoveries = await captureRecoveryService.processDueRecoveries();
    } catch (error) {
      logger.error({ error }, 'Fatal error during newsletter queue drain');
    }

    return summary;
  }

  private async finalizeBroadcast(broadcast: { id: string; userId: string; subject: string }): Promise<void> {
    const [sentCount, failedCount] = await Promise.all([
      prisma.newsletterQueueItem.count({ where: { broadcastId: broadcast.id, status: 'SENT' } }),
      prisma.newsletterQueueItem.count({ where: { broadcastId: broadcast.id, status: 'FAILED' } }),
    ]);
    if (sentCount === 0 && failedCount === 0) return;
    const finalStatus = sentCount === 0 && failedCount > 0 ? 'FAILED' : 'COMPLETED';

    await prisma.newsletterBroadcast.update({
      where: { id: broadcast.id },
      data: { status: finalStatus },
    });

    notificationService
      .create({
        userId: broadcast.userId,
        title: finalStatus === 'FAILED' ? 'Newsletter Broadcast Failed' : 'Newsletter Broadcast Completed',
        message:
          failedCount > 0
            ? `"${broadcast.subject}" finished: ${sentCount} sent, ${failedCount} failed.`
            : `"${broadcast.subject}" has finished sending to all ${sentCount} subscriber(s).`,
        type: finalStatus === 'FAILED' ? 'URGENT' : failedCount > 0 ? 'WARNING' : 'SUCCESS',
        link: '/town-crier',
      })
      .catch(() => {});
  }

  private async finalizeOrphanedBroadcasts(): Promise<void> {
    try {
      const stuck = await prisma.newsletterBroadcast.findMany({
        where: {
          status: { in: ['QUEUED', 'SENDING'] },
          queueItems: { none: { status: { in: ['PENDING', 'PROCESSING', 'DISPATCHING'] } } },
        },
        select: { id: true, userId: true, subject: true },
        take: 20,
      });
      for (const broadcast of stuck) {
        await this.finalizeBroadcast(broadcast).catch((err) =>
          logger.warn({ err: err?.message, broadcastId: broadcast.id }, '[NEWSLETTER] Finalizing orphaned broadcast failed')
        );
      }
    } catch (err: any) {
      logger.warn({ err: err?.message }, '[NEWSLETTER] Orphaned broadcast check failed');
    }
  }

  async queueBroadcast(
    broadcastId: string,
    userId: string,
    opts?: { triggerSweep?: boolean }
  ): Promise<{ queuedCount: number; alreadyQueued?: boolean }> {
    const broadcast = await prisma.newsletterBroadcast.findFirst({
      where: { id: broadcastId, userId },
    });
    if (!broadcast) throw new Error('Broadcast not found');
    // Only a never-sent draft/scheduled issue may be queued; re-publishing must never add duplicate queue rows.
    if (broadcast.status !== 'DRAFT' && broadcast.status !== 'SCHEDULED') {
      return { queuedCount: 0, alreadyQueued: true };
    }

    const cleanTag = broadcast.tagFilter?.trim() || null;

    const recipients = await prisma.newsletterRecipient.findMany({
      where: {
        userId,
        status: 'SUBSCRIBED',
        ...(broadcast.gongId
          ? {
              OR: [
                { gongId: broadcast.gongId },
                { gongSubscriptions: { some: { gongId: broadcast.gongId, status: 'SUBSCRIBED' } } },
              ],
            }
          : {}),
        ...(cleanTag ? { tags: { has: cleanTag } } : {}),
      },
      select: { id: true },
    });

    if (recipients.length === 0) {
      throw new Error(
        cleanTag
          ? `No active subscribed recipients found matching tag "${cleanTag}"`
          : 'No active subscribed recipients found for this broadcast'
      );
    }

    const CHUNK_SIZE = 500;
    const inserted = await prisma.$transaction(async (tx) => {
      const claimed = await tx.newsletterBroadcast.updateMany({
        where: { id: broadcast.id, userId, status: { in: ['DRAFT', 'SCHEDULED'] } },
        data: { status: 'QUEUED', queuedAt: new Date() },
      });
      if (claimed.count === 0) return 0;

      let count = 0;
      for (let i = 0; i < recipients.length; i += CHUNK_SIZE) {
        const batch = recipients.slice(i, i + CHUNK_SIZE).map(r => ({
          broadcastId: broadcast.id,
          recipientId: r.id,
          userId,
          status: 'PENDING',
        }));
        await tx.newsletterQueueItem.createMany({ data: batch });
        count += batch.length;
      }
      return count;
    }, { maxWait: 5000, timeout: 30000 });

    if (inserted === 0) return { queuedCount: 0, alreadyQueued: true };

    if (opts?.triggerSweep !== false) {
      withCronLock('newsletter', () => this.processNewsletterQueue()).catch(err => {
        logger.error({ err }, 'Opportunistic newsletter queue sweep failed');
      });
    }

    return { queuedCount: inserted };
  }
}

export const newsletterQueueService = new NewsletterQueueService();