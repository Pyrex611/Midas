import prisma from '../lib/prisma';
import { emailQueueService } from './emailQueue.service';
import { logger } from '../config/logger';
import { withCronLock } from '../lib/cronLock';

export async function reconcileCampaignQueue(
  campaignId: string,
  userId: string
): Promise<{ queuedCount: number; message: string }> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
    include: {
      drafts: { where: { isActive: true }, orderBy: { createdAt: 'desc' } },
      followUpSteps: { where: { enabled: true }, orderBy: { stepNumber: 'asc' } },
      leads: {
        include: {
          sentEmails: {
            include: { draft: { select: { stepNumber: true } } },
            orderBy: { sentAt: 'asc' },
          },
          pendingEmails: { where: { campaignId, status: { in: ['PENDING', 'PROCESSING'] } } },
        },
      },
    },
  });

  if (!campaign) throw new Error('Campaign not found');
  const ownerId = campaign.userId;

  let initialDraft = campaign.drafts.find(d => d.useCase === 'initial') || campaign.drafts[0];
  if (!initialDraft) {
    initialDraft = await prisma.draft.create({
      data: {
        userId: ownerId,
        campaignId,
        subject: `Quick question regarding {{company}}`,
        body: `Hi {{name}},\n\nI noticed your work at {{company}}. We help teams automate pipeline conversion without adding overhead.\n\nWorth exploring?\n\nBest,\n{{senderName}}`,
        tone: 'professional',
        useCase: 'initial',
      },
    });
  }

  let newlyQueued = 0;

  for (const lead of campaign.leads) {
    if (lead.status === 'UNSUBSCRIBED' || lead.status === 'BOUNCED' || lead.outreachStatus === 'PAUSED_NEWSLETTER') {
      await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id, campaignId } });
      continue;
    }

    // Preserve OOO_FROZEN leads; only stop on real non-OOO replies
    const hasHumanReply = lead.sentEmails.some(e => e.isIncoming && e.intent !== 'OUT_OF_OFFICE');
    if (hasHumanReply) {
      await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id, campaignId } });
      continue;
    }

    if (lead.outreachStatus === 'OOO_FROZEN') {
      continue;
    }

    const hasSentInitial = lead.sentEmails.some(e => !e.isIncoming);
    const hasActiveQueueItem = lead.pendingEmails.length > 0;

    if (!hasSentInitial && !hasActiveQueueItem) {
      await prisma.pendingEmail.create({
        data: {
          userId: ownerId,
          campaignId,
          leadId: lead.id,
          draftId: initialDraft.id,
          subject: initialDraft.subject,
          body: initialDraft.body,
          status: 'PENDING',
          priority: 1,
          scheduledAt: new Date(),
        },
      });

      await prisma.lead.update({
        where: { id: lead.id },
        data: { outreachStatus: 'PENDING', campaignId },
      });

      newlyQueued++;
    }

    if (hasSentInitial && !hasActiveQueueItem && campaign.followUpSteps.length > 0) {
      const initialOutbound = lead.sentEmails.find(e => !e.isIncoming);
      if (initialOutbound) {
        const completedSteps = new Set<number>();
        for (const e of lead.sentEmails) {
          if (e.id !== initialOutbound.id && !e.isIncoming && e.status === 'SENT' && e.draft?.stepNumber) {
            completedSteps.add(e.draft.stepNumber);
          }
        }

        for (let i = 0; i < campaign.followUpSteps.length; i++) {
          const step = campaign.followUpSteps[i];
          if (completedSteps.has(step.stepNumber)) continue;

          if (i > 0 && !completedSteps.has(campaign.followUpSteps[i - 1].stepNumber)) {
            break;
          }

          const targetDate = new Date(initialOutbound.sentAt);
          targetDate.setDate(targetDate.getDate() + step.delayDays);

          if (new Date() >= targetDate) {
            const followUpDraft =
              campaign.drafts.find(d => d.useCase === 'followup' && d.stepNumber === step.stepNumber) ||
              initialDraft;

            await prisma.pendingEmail.create({
              data: {
                userId: ownerId,
                campaignId,
                leadId: lead.id,
                draftId: followUpDraft.id,
                subject: followUpDraft.subject,
                body: followUpDraft.body,
                inReplyTo: initialOutbound.messageId,
                domainId: initialOutbound.domainId,
                status: 'PENDING',
                priority: 2,
                scheduledAt: new Date(),
              },
            });

            newlyQueued++;
            break;
          }
        }
      }
    }
  }

  if (newlyQueued > 0) {
    withCronLock('queue', () => emailQueueService.processQueue()).catch(err => {
      logger.error({ err }, 'Background queue sweep trigger failed on reconcile');
    });
  }

  return {
    queuedCount: newlyQueued,
    message: `Reconciliation complete: ${newlyQueued} lead(s) staged into active dispatch queue.`,
  };
}