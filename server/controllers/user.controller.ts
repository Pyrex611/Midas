import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';

export const getProfile = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        isAdmin: true,
        createdAt: true,
      },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const campaigns = await prisma.campaign.findMany({
      where: { userId },
      include: {
        _count: {
          select: {
            leads: true,
            drafts: true,
            emails: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const campaignIds = campaigns.map((c) => c.id);
    const emailAggregates =
      campaignIds.length > 0
        ? await prisma.outboundEmail.groupBy({
            by: ['campaignId', 'isIncoming'],
            where: { campaignId: { in: campaignIds } },
            _count: { _all: true },
          })
        : [];

    const statsMap = new Map<string, { sent: number; replies: number }>();
    for (const row of emailAggregates) {
      if (!row.campaignId) continue;
      const entry = statsMap.get(row.campaignId) || { sent: 0, replies: 0 };
      if (row.isIncoming) entry.replies += row._count._all;
      else entry.sent += row._count._all;
      statsMap.set(row.campaignId, entry);
    }

    const campaignStats = campaigns.map((campaign) => {
      const counts = statsMap.get(campaign.id) || { sent: 0, replies: 0 };
      return {
        id: campaign.id,
        name: campaign.name,
        status: campaign.status,
        leads: campaign._count.leads,
        drafts: campaign._count.drafts,
        sentEmails: counts.sent,
        replies: counts.replies,
        replyRate: counts.sent > 0 ? Math.round((counts.replies / counts.sent) * 100) : 0,
      };
    });

    res.json({
      user,
      campaigns: campaignStats,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get profile');
    next(error);
  }
};

export const updateProfile = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { name } = req.body;

    if (typeof name !== 'string') {
      return res.status(400).json({ error: 'Name must be a string' });
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { name: name.trim() },
      select: { id: true, email: true, name: true },
    });

    res.json(updated);
  } catch (error) {
    logger.error({ error }, 'Failed to update profile');
    next(error);
  }
};

export const getDashboardSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      userRow,
      subscription,
      leadsTotal,
      leadsVerified,
      campaignsTotal,
      campaignsActive,
      queuedEmails,
      sentColdEmails,
      humanOpens,
      nonOooReplies,
      subscribersTotal,
      netGrowth30d,
      recoveredSignups,
      gongsCount,
      broadcastsCount,
      newsletterEmailsSent,
      domains,
      senders,
      eventsTracked,
      activeEventRules,
      activeWebhooks,
      activeApiKeys,
      connectedAgents,
    ] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true } }),
      prisma.subscription.findUnique({ where: { userId } }),
      prisma.lead.count({ where: { userId } }),
      prisma.lead.count({ where: { userId, verificationStatus: 'VALID' } }),
      prisma.campaign.count({ where: { userId } }),
      prisma.campaign.count({ where: { userId, status: 'ACTIVE' } }),
      prisma.pendingEmail.count({ where: { userId, status: 'PENDING' } }),
      prisma.outboundEmail.count({ where: { userId, isIncoming: false } }),
      prisma.outboundEmail.count({ where: { userId, isIncoming: false, openedAt: { not: null } } }),
      prisma.outboundEmail.count({
        where: { userId, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
      }),
      prisma.newsletterRecipient.count({ where: { userId, status: 'SUBSCRIBED' } }),
      prisma.newsletterRecipient.count({ where: { userId, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.captureSession.count({ where: { userId, status: 'RECOVERED' } }),
      prisma.gong.count({ where: { userId } }),
      prisma.newsletterBroadcast.count({ where: { userId } }),
      prisma.newsletterQueueItem.count({ where: { userId, status: 'SENT' } }),
      prisma.domain.findMany({ where: { userId }, select: { status: true } }),
      prisma.sender.findMany({ where: { userId, status: 'active' }, select: { sentCountToday: true, dailyLimit: true } }),
      prisma.behavioralEvent.count({ where: { userId } }),
      prisma.eventTriggerRule.count({ where: { userId, isActive: true } }),
      prisma.webhookSubscription.count({ where: { userId, isActive: true } }),
      prisma.apiKey.count({ where: { userId, revokedAt: null } }),
      prisma.mcpOAuthGrant.count({ where: { userId, revokedAt: null } }),
    ]);

    const dailyCapacityUsed = senders.reduce((acc, s) => acc + (s.sentCountToday || 0), 0);
    const dailyCapacityTotal = senders.reduce((acc, s) => acc + (s.dailyLimit || 0), 0);
    const planTier = userRow?.isAdmin ? 'ADMIN' : subscription?.plan || 'SCOUT';
    const tierLimits: Record<string, number> = { SCOUT: 2000, CHIEF: 15000, SYNDICATE: 100000, ADMIN: 9999999 };

    res.json({
      leads: { total: leadsTotal, verified: leadsVerified },
      campaigns: {
        total: campaignsTotal,
        active: campaignsActive,
        queuedEmails,
        sentColdEmails,
        humanOpenRate: sentColdEmails > 0 ? Math.round((humanOpens / sentColdEmails) * 100) : 0,
        replyRate: sentColdEmails > 0 ? Math.round((nonOooReplies / sentColdEmails) * 100) : 0,
      },
      townCrier: {
        subscribersTotal,
        netGrowth30d,
        recoveredSignups,
        gongsCount,
        broadcastsCount,
        newsletterEmailsSent,
      },
      infrastructure: {
        domainsTotal: domains.length,
        domainsActive: domains.filter((d) => d.status === 'active').length,
        sendersTotal: senders.length,
        dailyCapacityUsed,
        dailyCapacityTotal,
      },
      automation: {
        eventsTracked,
        activeEventRules,
        activeWebhooks,
        activeApiKeys,
        connectedAgents,
      },
      plan: {
        tier: planTier,
        isAdmin: Boolean(userRow?.isAdmin),
        emailsSentThisMonth: subscription?.emailsSentThisMonth || 0,
        monthlyEmailLimit: tierLimits[planTier] || 2000,
      },
    });
  } catch (error) {
    next(error);
  }
};