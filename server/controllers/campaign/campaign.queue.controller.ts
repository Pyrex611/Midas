import { Response, NextFunction } from 'express';
import prisma from '../../lib/prisma';
import { emailQueueService } from '../../services/emailQueue.service';
import { reconcileCampaignQueue } from '../../services/queueReconciliation.service';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';
import { logger } from '../../config/logger';
import { withCronLock } from '../../lib/cronLock';
import { checkColdSendPreflight } from '../../services/compliance.service';

export { reconcileCampaignQueue };

export const pauseCampaign = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const updated = await prisma.campaign.update({
      where: { id },
      data: { status: 'PAUSED' },
    });
    logger.info({ campaignId: id }, 'Campaign paused by operator');
    res.json(updated);
  } catch (error) { next(error); }
};

export const resumeCampaign = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;

    const existing = await prisma.campaign.findUnique({
      where: { id },
      include: { senderLinks: { include: { sender: { include: { domain: true } } } } },
    });
    if (!existing) return res.status(404).json({ error: 'Campaign not found' });
    const settings = await prisma.userSettings.findUnique({
      where: { userId: ownerId },
      select: { physicalAddress: true },
    });
    const gate = checkColdSendPreflight({
      providers: existing.senderLinks.map((l) => l.sender?.domain?.espProvider),
      physicalAddress: settings?.physicalAddress,
      hasOptOut: true,
    });
    if (gate.ok === false) return res.status(400).json({ error: gate.error });

    const updated = await prisma.campaign.update({
      where: { id },
      data: { status: 'ACTIVE' },
    });

    const reconciliation = await reconcileCampaignQueue(id, ownerId);
    logger.info({ campaignId: id, reconciliation }, 'Campaign resumed and reconciled');

    res.json({ ...updated, reconciliation });
  } catch (error) { next(error); }
};

export const reconcileQueueEndpoint = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const result = await reconcileCampaignQueue(id, ownerId);
    res.json(result);
  } catch (error) { next(error); }
};

/**
 * POST /api/campaigns/:id/repersonalize-queue
 * Refreshes pending queue items from the latest active draft templates in copy
 * reserves, keeping raw templates intact so emailQueueService resolves Spintax,
 * {{artifact:slug}} links, and unsubscribe headers cleanly at dispatch time.
 */
export const repersonalizeCampaignQueue = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.id as string;

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: {
        drafts: { where: { isActive: true }, orderBy: { createdAt: 'desc' } },
      },
    });

    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const activeInitialDrafts = campaign.drafts.filter(d => d.useCase === 'initial');
    const latestInitialDraft = activeInitialDrafts[0] || campaign.drafts[0];

    if (!latestInitialDraft) {
      return res.status(400).json({ error: 'No active email drafts found in this campaign. Create or generate an AI draft first.' });
    }

    const pendingList = await prisma.pendingEmail.findMany({
      where: { campaignId, status: 'PENDING' },
      select: { id: true },
    });

    if (pendingList.length === 0) {
      return res.json({ success: true, updatedCount: 0, message: 'No pending emails in queue to refresh.' });
    }

    let updatedCount = 0;
    for (let i = 0; i < pendingList.length; i++) {
      const item = pendingList[i];
      const targetDraft = activeInitialDrafts.length > 1
        ? activeInitialDrafts[i % activeInitialDrafts.length]
        : latestInitialDraft;

      await prisma.pendingEmail.update({
        where: { id: item.id },
        data: {
          draftId: targetDraft.id,
          subject: targetDraft.subject,
          body: targetDraft.body,
        },
      });
      updatedCount++;
    }

    logger.info({ campaignId, updatedCount }, 'Queue refreshed with fresh templates from copy reserves');
    res.json({
      success: true,
      updatedCount,
      message: `Refreshed ${updatedCount} queued email(s) with fresh templates from active draft reserves.`,
    });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to refresh queue');
    res.status(400).json({ error: error.message || 'Failed to refresh queue from reserves' });
  }
};

export const getCampaignHealth = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        senderLinks: { include: { sender: { include: { domain: true } } } },
        _count: { select: { leads: true, pendingEmails: true } },
      },
    });

    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const alerts: Array<{
      severity: 'error' | 'warning' | 'info';
      title: string;
      message: string;
      actionLabel?: string;
      actionType?: 'RESUME' | 'ACTIVATE' | 'ASSIGN_SENDERS' | 'NAVIGATE_DOMAINS' | 'DISPATCH_NOW' | 'ADJUST_HOURS' | 'RECONCILE_QUEUE' | 'REPERSONALIZE';
    }> = [];

    if (campaign.status === 'PAUSED') {
      alerts.push({
        severity: 'warning',
        title: 'Campaign Outreach is Paused',
        message: 'All automated sends and follow-up loops are currently halted.',
        actionLabel: 'Resume Outreach',
        actionType: 'RESUME',
      });
    }

    if (campaign.status === 'DRAFT') {
      alerts.push({
        severity: 'warning',
        title: 'Campaign in Draft Status',
        message: 'This campaign has not been launched yet.',
        actionLabel: 'Activate Campaign',
        actionType: 'ACTIVATE',
      });
    }

    const activeSenders = campaign.senderLinks
      .map(l => l.sender)
      .filter(s => s.status === 'active' && s.domain?.status === 'active');

    if (campaign.senderLinks.length === 0) {
      alerts.push({
        severity: 'error',
        title: 'No Sending Mailboxes Assigned',
        message: 'No mailboxes are attached to this campaign. The queue cannot dispatch emails without an assigned sender.',
        actionLabel: 'Assign Senders',
        actionType: 'ASSIGN_SENDERS',
      });
    } else if (activeSenders.length === 0) {
      alerts.push({
        severity: 'error',
        title: 'Attached Senders or Domains Are Inactive',
        message: 'The mailboxes attached to this campaign belong to domains that have failed connectivity tests or are paused.',
        actionLabel: 'Check Domains',
        actionType: 'NAVIGATE_DOMAINS',
      });
    }

    const allSendersMaxed = activeSenders.length > 0 && activeSenders.every(s => s.sentCountToday >= s.dailyLimit);
    if (allSendersMaxed) {
      alerts.push({
        severity: 'info',
        title: 'Daily Mailbox Capacity Reached',
        message: 'All assigned senders have reached their daily warmup quotas for today. Sends will resume at the next scheduled window.',
      });
    }

    const queuedCount = await prisma.pendingEmail.count({
      where: { campaignId: id, status: 'PENDING' },
    });

    const unqueuedLeadsCount = await prisma.lead.count({
      where: {
        campaignId: id,
        outreachStatus: 'PENDING',
        pendingEmails: { none: { campaignId: id } },
      },
    });

    if (unqueuedLeadsCount > 0 && campaign.status === 'ACTIVE') {
      alerts.push({
        severity: 'warning',
        title: `${unqueuedLeadsCount} Lead(s) Not Yet Staged in Queue`,
        message: 'Leads are attached to this campaign but are missing active queue records.',
        actionLabel: 'Reconcile & Queue Leads Now',
        actionType: 'RECONCILE_QUEUE',
      });
    }

    const rawPlaceholdersCount = await prisma.pendingEmail.count({
      where: {
        campaignId: id,
        status: 'PENDING',
        // Only legacy unresolved placeholder copy; valid {{senderName}}/{{name}}/{{company}} merge tags must not trigger this alert.
        OR: [
          { body: { contains: 'Hello name' } },
          { body: { contains: 'regarding company' } },
        ],
      },
    });

    if (rawPlaceholdersCount > 0) {
      alerts.push({
        severity: 'warning',
        title: `${rawPlaceholdersCount} Queued Email(s) Have Stale Placeholder Copy`,
        message: 'These emails were queued before copy reserves were updated. Click to refresh them with fresh drafts.',
        actionLabel: 'Refresh from Copy Reserves',
        actionType: 'REPERSONALIZE',
      });
    }

    const hasUnsentQueued = queuedCount > 0 && campaign.status === 'ACTIVE' && activeSenders.length > 0 && !allSendersMaxed;
    if (hasUnsentQueued) {
      alerts.push({
        severity: 'info',
        title: `${queuedCount} Email(s) Queued for Dispatch`,
        message: 'Emails are waiting in queue for the next scheduled cron tick.',
        actionLabel: 'Trigger Send Sweep Now',
        actionType: 'DISPATCH_NOW',
      });
    }

    res.json({
      status: campaign.status,
      queuedCount,
      leadsCount: campaign._count.leads,
      activeSendersCount: activeSenders.length,
      alerts,
    });
  } catch (error) { next(error); }
};

export const dispatchCampaignNow = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: { senderLinks: { include: { sender: { include: { domain: true } } } } },
    });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    const settings = await prisma.userSettings.findUnique({
      where: { userId: ownerId },
      select: { physicalAddress: true },
    });
    const gate = checkColdSendPreflight({
      providers: campaign.senderLinks.map((l) => l.sender?.domain?.espProvider),
      physicalAddress: settings?.physicalAddress,
      hasOptOut: true,
    });
    if (gate.ok === false) return res.status(400).json({ error: gate.error });

    await reconcileCampaignQueue(id, ownerId);
    const summary = await withCronLock('queue', () => emailQueueService.processQueue());
    res.json({ success: true, summary });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to dispatch campaign queue' });
  }
};