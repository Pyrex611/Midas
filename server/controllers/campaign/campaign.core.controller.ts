import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../../lib/prisma';
import { aiService } from '../../services/ai.service';
import { emailQueueService } from '../../services/emailQueue.service';
import { AuthRequest } from '../../middleware/auth.middleware';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';
import { logger } from '../../config/logger';
import { withCronLock } from '../../lib/cronLock';
import { checkColdSendPreflight } from '../../services/compliance.service';
import { trackEvent } from '../../lib/track';

const CAMPAIGN_UPDATABLE_FIELDS = ['name', 'description', 'context', 'reference', 'senderName'] as const;

const CreateCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Campaign name is required').max(200),
  description: z.string().max(2000).optional().nullable(),
  context: z.string().max(10000).optional().nullable(),
  reference: z.string().max(5000).optional().nullable(),
  senderName: z.string().max(150).optional().nullable(),
  leadIds: z.array(z.string()).optional(),
  autoReplyEnabled: z.boolean().optional(),
  sendHourUTC: z.number().int().min(0).max(23).optional(),
  objective: z.string().max(1000).optional().nullable(),
  targetTool: z.string().max(500).optional().nullable(),
  extendedObjective: z.string().max(10000).optional().nullable(),
});

export const createCampaign = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const parsed = CreateCampaignSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid campaign payload' });
    }

    const {
      name,
      description,
      context,
      reference,
      senderName,
      leadIds,
      autoReplyEnabled,
      sendHourUTC,
      objective,
      targetTool,
      extendedObjective,
    } = parsed.data;

    // Strictly verify lead ownership & eligibility before connecting or queueing
    let ownedEligibleLeadIds: string[] = [];
    if (leadIds && leadIds.length > 0) {
      const owned = await prisma.lead.findMany({
        where: {
          id: { in: leadIds },
          userId,
          status: { notIn: ['UNSUBSCRIBED', 'BOUNCED'] },
        },
        select: { id: true },
      });
      ownedEligibleLeadIds = owned.map((l) => l.id);
    }

    if (ownedEligibleLeadIds.length > 0) {
      const settings = await prisma.userSettings.findUnique({
        where: { userId },
        select: { physicalAddress: true },
      });
      const gate = checkColdSendPreflight({
        providers: [],
        physicalAddress: settings?.physicalAddress,
        hasOptOut: true,
      });
      if (gate.ok === false) return res.status(400).json({ error: gate.error });
    }

    const campaign = await prisma.$transaction(async (tx) => {
      const camp = await tx.campaign.create({
        data: {
          userId,
          name,
          description: description || null,
          context: context || null,
          reference: reference || null,
          senderName: senderName || null,
          status: ownedEligibleLeadIds.length > 0 ? 'ACTIVE' : 'DRAFT',
          startedAt: ownedEligibleLeadIds.length > 0 ? new Date() : null,
          autoReplyEnabled: autoReplyEnabled ?? false,
          sendHourUTC: sendHourUTC ?? 9,
          objective: objective || null,
          targetTool: targetTool || null,
          extendedObjective: extendedObjective || null,
          ...(ownedEligibleLeadIds.length > 0 && {
            leads: { connect: ownedEligibleLeadIds.map((lid) => ({ id: lid })) },
          }),
        },
      });

      await tx.campaignMember.create({
        data: { campaignId: camp.id, userId, role: 'OWNER' },
      });

      return camp;
    });

    void trackEvent({ userId, event: 'campaign_created', source: 'dashboard', properties: { campaignId: campaign.id } });

    let initialDraftData = {
      subject: `Quick question regarding {{company}}`,
      body: `Hi {{name}},\n\nI noticed your work at {{company}}. We help teams automate pipeline conversion without adding overhead.\n\nWorth exploring?\n\nBest,\n{{senderName}}`,
    };

    let draftFallbackUsed = false;
    try {
      const { draft, attempts } = await aiService.generateDraftResilient({
        tone: 'professional',
        useCase: 'initial',
        campaignContext: context,
        reference,
        userId,
        campaignId: campaign.id,
      });
      if (draft) initialDraftData = draft;
      else {
        draftFallbackUsed = true;
        logger.error({ attempts, campaignId: campaign.id }, 'All AI draft attempts failed — saved baseline template');
      }
    } catch (aiErr: any) {
      logger.warn({ err: aiErr?.message }, 'Primary draft AI synthesis timed out or failed — utilizing baseline');
    }

    const savedInitialDraft = await prisma.draft.create({
      data: {
        userId,
        campaignId: campaign.id,
        subject: initialDraftData.subject,
        body: initialDraftData.body,
        tone: 'professional',
        useCase: 'initial',
      },
    });

    await prisma.followUpStep.create({
      data: { campaignId: campaign.id, stepNumber: 1, delayDays: 3 },
    });

    if (ownedEligibleLeadIds.length > 0) {
      await prisma.lead.updateMany({
        where: { id: { in: ownedEligibleLeadIds }, userId },
        data: { outreachStatus: 'PENDING', campaignId: campaign.id },
      });

      await prisma.pendingEmail.createMany({
        data: ownedEligibleLeadIds.map((leadId) => ({
          userId,
          campaignId: campaign.id,
          leadId,
          draftId: savedInitialDraft.id,
          subject: savedInitialDraft.subject,
          body: savedInitialDraft.body,
          status: 'PENDING',
          priority: 1,
          scheduledAt: new Date(),
        })),
      });

      withCronLock('queue', () => emailQueueService.processQueue()).catch(err => {
        logger.error({ err }, 'Background queue trigger failed');
      });
    }

    res.status(201).json({
      success: true,
      campaignId: campaign.id,
      draftFallbackUsed,
      message: ownedEligibleLeadIds.length > 0
        ? `Campaign started with ${ownedEligibleLeadIds.length} leads queued`
        : 'Campaign created',
    });
  } catch (error) {
    next(error);
  }
};

export const getCampaigns = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const campaigns = await prisma.campaign.findMany({
      where: { OR: [{ userId }, { members: { some: { userId } } }] },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { leads: true, emails: true, drafts: true } },
        members: { where: { userId }, select: { role: true } },
      },
    });

    const withRole = campaigns.map(c => ({
      ...c,
      role: c.userId === userId ? 'OWNER' : (c.members[0]?.role ?? 'VIEWER'),
    }));

    res.json(withRole);
  } catch (error) {
    next(error);
  }
};

export const getCampaignDetails = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;

    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        leads: {
          select: {
            id: true,
            name: true,
            email: true,
            company: true,
            position: true,
            engagedViaNewsletter: true,
            timezone: true,
            outreachStatus: true,
            status: true,
            createdAt: true,
          },
        },
        drafts: { where: { isActive: true }, orderBy: { createdAt: 'desc' } },
        emails: { orderBy: { sentAt: 'desc' }, take: 200 },
        followUpSteps: { orderBy: { stepNumber: 'asc' } },
        senderLinks: { include: { sender: { include: { domain: true } } } },
      },
    });

    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const draftsWithStats = await Promise.all(
      campaign.drafts.map(async (d) => {
        const [opens, clicks] = await Promise.all([
          prisma.outboundEmail.count({ where: { draftId: d.id, openedAt: { not: null } } }),
          prisma.outboundEmail.count({ where: { draftId: d.id, clickedAt: { not: null } } }),
        ]);

        return {
          ...d,
          openCount: opens,
          clickCount: clicks,
          openRate: d.sentCount > 0 ? Math.round((opens / d.sentCount) * 100) : 0,
          clickRate: d.sentCount > 0 ? Math.round((clicks / d.sentCount) * 100) : 0,
          replyRate: d.sentCount > 0 ? Math.round((d.replyCount / d.sentCount) * 100) : 0,
        };
      })
    );

    const [
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      replyCount,
      bounceCount,
      unsubscribedCount,
      openedLeads,
      clickedLeads,
      repliedLeads,
    ] = await Promise.all([
      prisma.pendingEmail.count({ where: { campaignId: id, status: 'PENDING' } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, openedAt: { not: null } } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, clickedAt: { not: null } } }),
      prisma.outboundEmail.count({
        where: { campaignId: id, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
      }),
      prisma.outboundEmail.count({ where: { campaignId: id, status: 'BOUNCED' } }),
      prisma.lead.count({ where: { campaignId: id, status: 'UNSUBSCRIBED' } }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: false, openedAt: { not: null } },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: false, clickedAt: { not: null } },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
    ]);

    const totalLeads = campaign.leads.length;
    const contactedCount = campaign.leads.filter(l => l.outreachStatus === 'SENT' || l.status === 'CONTACTED' || l.status === 'REPLIED').length;

    const [oooCount, positiveReplyCount, stepEmails] = await Promise.all([
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: true, intent: 'OUT_OF_OFFICE' } }),
      prisma.outboundEmail.count({
        where: {
          campaignId: id,
          isIncoming: true,
          OR: [
            { intent: { in: ['INTERESTED_DEMO', 'INTERESTED_INFO'] } },
            { sentiment: { contains: 'positive', mode: 'insensitive' } },
          ],
        },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: false },
        select: { toAddress: true, status: true, repliedAt: true, draft: { select: { useCase: true, stepNumber: true } } },
        take: 1000,
      }),
    ]);

    const stepMap = new Map<string, { sentCount: number; replyCount: number }>();
    const ispBreakdown = {
      google: { sent: 0, bounced: 0, replied: 0 },
      microsoft: { sent: 0, bounced: 0, replied: 0 },
      other: { sent: 0, bounced: 0, replied: 0 },
    };

    for (const em of stepEmails) {
      const label = em.draft?.useCase === 'followup' && em.draft?.stepNumber ? `Follow-Up #${em.draft.stepNumber}` : 'Initial Touch';
      const entry = stepMap.get(label) || { sentCount: 0, replyCount: 0 };
      entry.sentCount++;
      if (em.repliedAt) entry.replyCount++;
      stepMap.set(label, entry);

      const dom = String(em.toAddress || '').split('@')[1]?.toLowerCase() || '';
      const bucket = /^(gmail\.com|googlemail\.com)$/.test(dom)
        ? ispBreakdown.google
        : /^(outlook\.com|hotmail\.com|live\.com|msn\.com)$/.test(dom)
        ? ispBreakdown.microsoft
        : ispBreakdown.other;
      bucket.sent++;
      if (em.status === 'BOUNCED') bucket.bounced++;
      if (em.repliedAt) bucket.replied++;
    }

    const analytics = {
      totalLeads,
      contactedCount,
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      replyCount,
      positiveReplyCount,
      positiveReplyRate: sentCount > 0 ? Math.round((positiveReplyCount / sentCount) * 100) : 0,
      oooCount,
      bounceCount,
      unsubscribedCount,
      stepBreakdown: Array.from(stepMap.entries()).map(([stepLabel, counts]) => ({ stepLabel, ...counts })),
      ispBreakdown,
      openedLeadIds: openedLeads.map((r) => r.leadId),
      clickedLeadIds: clickedLeads.map((r) => r.leadId),
      repliedLeadIds: repliedLeads.map((r) => r.leadId),
      openRate: sentCount > 0 ? Math.round((openedCount / sentCount) * 100) : 0,
      clickRate: sentCount > 0 ? Math.round((clickedCount / sentCount) * 100) : 0,
      replyRate: sentCount > 0 ? Math.round((replyCount / sentCount) * 100) : 0,
      bounceRate: sentCount > 0 ? Number(((bounceCount / sentCount) * 100).toFixed(1)) : 0,
    };

    res.json({
      ...campaign,
      drafts: draftsWithStats,
      queuedCount,
      analytics,
      role: req.campaignRole,
    });
  } catch (error) {
    next(error);
  }
};

export const updateCampaignStrategy = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.id;
    const { objective, targetTool, extendedObjective, context, reference, senderName } = req.body;

    const data: Record<string, any> = {};
    if (objective !== undefined) data.objective = objective;
    if (targetTool !== undefined) data.targetTool = targetTool;
    if (extendedObjective !== undefined) data.extendedObjective = extendedObjective;
    if (context !== undefined) data.context = context;
    if (reference !== undefined) data.reference = reference;
    if (senderName !== undefined) data.senderName = senderName;

    const updated = await prisma.campaign.update({ where: { id: campaignId }, data });
    res.json(updated);
  } catch (error) {
    next(error);
  }
};

export const updateCampaign = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const data: Record<string, any> = {};
    for (const field of CAMPAIGN_UPDATABLE_FIELDS) {
      if (req.body[field] !== undefined) data[field] = req.body[field];
    }
    const updated = await prisma.campaign.update({ where: { id }, data });
    res.json(updated);
  } catch (error) { next(error); }
};

export const deleteCampaign = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    await prisma.campaign.delete({ where: { id } });
    res.status(204).send();
  } catch (error) { next(error); }
};