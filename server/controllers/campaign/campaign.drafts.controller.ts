import { Response, NextFunction } from 'express';
import prisma from '../../lib/prisma';
import { aiService } from '../../services/ai.service';
import { skillsService } from '../../services/skills.service';
import { complianceService } from '../../services/compliance.service';
import { personalisationService } from '../../services/personalisation.service';
import { artifactService } from '../../services/artifact.service';
import { emailService } from '../../services/email.service';
import { senderService } from '../../services/sender.service';
import { sandboxService } from '../../services/sandbox.service';
import { AuthRequest } from '../../middleware/auth.middleware';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';
import { logger } from '../../config/logger';
import { recordWorkspaceAudit } from '../../lib/workspaceAudit';

const DRAFT_UPDATABLE_FIELDS = ['subject', 'body', 'isActive', 'useCase', 'stepNumber'] as const;

async function auditDraft(actorId: string, campaignId: string, action: string, draftId: string, metadata: Record<string, any> = {}) {
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { userId: true } });
    const workspace = await prisma.workspace.findUnique({ where: { ownerId: campaign?.userId || actorId }, select: { id: true } });
    if (workspace?.id) {
      await recordWorkspaceAudit({
        workspaceId: workspace.id,
        actorId,
        action,
        targetType: 'draft',
        targetId: draftId,
        metadata: { campaignId, ...metadata },
      });
    }
  } catch {}
}

function parseDraftFields(body: any, opts: { requireCopy?: boolean } = {}): { data: Record<string, any>; changed: string[] } {
  const data: Record<string, any> = {};
  const changed: string[] = [];
  if (body?.subject !== undefined) {
    if (typeof body.subject !== 'string' || !body.subject.trim()) throw new Error('subject must be a non-empty string');
    data.subject = body.subject.trim();
    changed.push('subject');
  }
  if (body?.body !== undefined) {
    if (typeof body.body !== 'string' || !body.body.trim()) throw new Error('body must be a non-empty string');
    data.body = body.body;
    changed.push('body');
  }
  if (body?.isActive !== undefined) {
    data.isActive = Boolean(body.isActive);
    changed.push('isActive');
  }
  if (body?.useCase !== undefined) {
    const useCase = String(body.useCase).trim().toLowerCase();
    if (!['initial', 'followup'].includes(useCase)) throw new Error('useCase must be "initial" or "followup"');
    data.useCase = useCase;
    changed.push('useCase');
  }
  if (body?.stepNumber !== undefined) {
    if (body.stepNumber === null) {
      data.stepNumber = null;
    } else {
      const step = Number(body.stepNumber);
      if (!Number.isInteger(step) || step < 1 || step > 50) throw new Error('stepNumber must be an integer between 1 and 50');
      data.stepNumber = step;
    }
    changed.push('stepNumber');
  }
  if (opts.requireCopy && (data.subject === undefined || data.body === undefined)) {
    throw new Error('subject and body are required');
  }
  return { data, changed };
}

export const getCampaignDrafts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const includeInactive = String(req.query?.includeInactive ?? '') === 'true';
    const drafts = await prisma.draft.findMany({
      where: { campaignId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: { createdAt: 'desc' },
    });
    res.json(drafts);
  } catch (error) { next(error); }
};

export const updateDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const draftId = req.params.draftId as string;
    let parsed: { data: Record<string, any>; changed: string[] };
    try {
      parsed = parseDraftFields(req.body || {});
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    const existing = await prisma.draft.findFirst({ where: { id: draftId, campaignId } });
    if (!existing) return res.status(404).json({ error: 'Draft not found on this campaign' });
    const nextUseCase = parsed.data.useCase ?? existing.useCase;
    let nextStep = parsed.data.stepNumber !== undefined ? parsed.data.stepNumber : existing.stepNumber;
    if (nextUseCase === 'initial') nextStep = null;
    if (nextUseCase === 'followup' && (!nextStep || nextStep < 1)) {
      return res.status(400).json({ error: 'stepNumber is required when useCase is "followup"' });
    }
    if (parsed.data.useCase !== undefined && nextStep !== existing.stepNumber) parsed.data.stepNumber = nextStep;
    if (nextUseCase === 'initial' && existing.stepNumber !== null) parsed.data.stepNumber = null;
    const updated = await prisma.draft.update({ where: { id: existing.id }, data: parsed.data });
    await auditDraft(req.user!.id, campaignId, 'campaign.draft.updated', draftId, { fields: parsed.changed });
    res.json(updated);
  } catch (error) { next(error); }
};

export const deleteDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const draftId = req.params.draftId as string;
    const result = await prisma.draft.deleteMany({ where: { id: draftId, campaignId } });
    if (result.count > 0) await auditDraft(req.user!.id, campaignId, 'campaign.draft.deleted', draftId, {});
    res.status(204).send();
  } catch (error) { next(error); }
};

export const createCustomDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    let parsed: { data: Record<string, any>; changed: string[] };
    try {
      parsed = parseDraftFields(req.body || {}, { requireCopy: true });
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }
    const useCase = parsed.data.useCase || 'initial';
    const stepNumber = useCase === 'followup' ? parsed.data.stepNumber : null;
    if (useCase === 'followup' && (!stepNumber || stepNumber < 1)) {
      return res.status(400).json({ error: 'stepNumber is required when useCase is "followup"' });
    }
    const draft = await prisma.draft.create({
      data: {
        userId: ownerId,
        campaignId,
        subject: parsed.data.subject,
        body: parsed.data.body,
        tone: 'custom',
        useCase,
        stepNumber,
        isActive: parsed.data.isActive === undefined ? true : parsed.data.isActive,
      },
    });
    await auditDraft(req.user!.id, campaignId, 'campaign.draft.created', draft.id, { fields: parsed.changed, useCase, stepNumber });
    res.status(201).json(draft);
  } catch (error) { next(error); }
};

export const generateCampaignDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const draftData = await aiService.generateDraft({
      tone: 'professional',
      useCase: 'initial',
      campaignContext: campaign.context,
      reference: campaign.reference,
      userId: campaign.userId || req.user!.id,
      campaignId: campaign.id,
    });

    const draft = await prisma.draft.create({
      data: {
        userId: campaign.userId || req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'initial',
      },
    });

    res.status(201).json(draft);
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to generate campaign draft');
    res.status(400).json({ error: error.message || 'Failed to generate AI draft' });
  }
};

export const generateAdaptiveDraftPortfolio = async (req: CampaignRequest, res: Response) => {
  try {
    const campaignId = req.params.campaignId as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const result = await skillsService.generateAdaptiveOutboundPortfolio({
      campaignId,
      userId: ownerId,
      tone: req.body?.tone,
      saveToDb: true,
    });
    res.status(201).json(result);
  } catch (error: any) {
    res.status(400).json({ error: error?.message || 'Failed to generate adaptive draft portfolio' });
  }
};

export const generateStepDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const stepNumber = req.params.stepNumber as string;
    const stepNum = parseInt(stepNumber, 10);

    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const draftData = await aiService.generateDraft({
      tone: 'professional',
      useCase: 'followup',
      campaignContext: campaign.context,
      reference: campaign.reference,
      stepNumber: stepNum,
      userId: campaign.userId || req.user!.id,
      campaignId: campaign.id,
    });

    const draft = await prisma.draft.create({
      data: {
        userId: campaign.userId || req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'followup',
        stepNumber: stepNum,
      },
    });

    res.status(201).json(draft);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to generate step draft' });
  }
};

export const gradeCampaignDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.campaign?.userId || req.user!.id;
    const { subject, body } = req.body;

    if (!subject || !body || typeof subject !== 'string' || typeof body !== 'string') {
      return res.status(400).json({ error: 'Valid subject and body strings are required for deliverability grading' });
    }

    const grade = await complianceService.gradeEmail(userId, subject, body);
    res.json(grade);
  } catch (error) {
    next(error);
  }
};

export const sendCampaignDraftPreviewToSelf = async (req: CampaignRequest, res: Response) => {
  try {
    const userId = req.campaign?.userId || req.user!.id;
    const userEmail = req.user!.email;
    const campaignId = req.params.campaignId as string;
    const { subject, body } = req.body || {};

    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Subject and body are required to send a preview' });
    }

    const [campaign, userSettings, artifacts] = await Promise.all([
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { senderLinks: { include: { sender: { include: { domain: true } } } } },
      }),
      prisma.userSettings.findUnique({ where: { userId } }),
      artifactService.getArtifactMapForUser(userId),
    ]);

    const activeSender = campaign?.senderLinks
      .map((l) => l.sender)
      .find((s) => s.status === 'active' && s.domain?.status === 'active');

    const previewLead = {
      name: userEmail.split('@')[0],
      email: userEmail,
      company: userSettings?.companyName || 'Acme Robotics',
      position: 'VP Growth',
    };

    const { subject: pSubject, body: pBody } = personalisationService.personalise(
      previewLead,
      subject,
      body,
      campaign?.reference,
      activeSender?.displayName || campaign?.senderName || 'MIDAS Preview',
      undefined,
      {
        companyName: userSettings?.companyName,
        physicalAddress: userSettings?.physicalAddress,
        artifacts,
      }
    );

    if (activeSender) {
      const freshSender = await senderService.ensureSenderDailyReset(activeSender.id);
      const resMail = await emailService.sendEmailNow(
        { ...freshSender.domain, senderLocalPart: freshSender.localPart },
        userEmail,
        `[PREVIEW] ${pSubject}`,
        pBody.replace(/\n/g, '<br>'),
        pBody,
        `tc_cprev_${Date.now()}`,
        freshSender.displayName || campaign?.senderName || null,
        undefined,
        undefined,
        undefined,
        {
          brandName: userSettings?.companyName,
          brandInitials: userSettings?.brandInitials,
          brandColorHex: userSettings?.brandColorHex,
          logoUrl: userSettings?.logoUrl,
          brandingEnabled: userSettings?.brandingEnabled,
        }
      );
      if (!resMail.success) throw new Error(resMail.error || 'Preview dispatch rejected');
      return res.json({ success: true, to: userEmail, via: `${freshSender.localPart}@${freshSender.domain.domainName}` });
    }

    const sb = await sandboxService.sendSandboxTest({
      userId,
      userEmail,
      toEmail: userEmail,
      subject: `[PREVIEW] ${pSubject}`,
      body: pBody,
    });
    res.json({ success: true, to: userEmail, via: `sandbox@${sb.sandboxDomain}` });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to send preview email' });
  }
};

export const getReplyDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const draft = await prisma.draft.findFirst({
      where: { leadId, campaignId, isReplyDraft: true, isActive: true },
    });
    if (!draft) return res.status(404).json({ error: 'No reply draft found' });
    res.json(draft);
  } catch (error) {
    next(error);
  }
};

export const generateReplyDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const userId = req.user!.id;

    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const latestReply = await prisma.outboundEmail.findFirst({
      where: { leadId, campaignId, isIncoming: true },
      orderBy: { sentAt: 'desc' },
    });
    if (!latestReply) return res.status(400).json({ error: 'No incoming reply found' });

    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    let analysis = { sentiment: 'neutral' };
    if (latestReply.analysis) {
      try {
        analysis = typeof latestReply.analysis === 'string' ? JSON.parse(latestReply.analysis) : latestReply.analysis;
      } catch {}
    }

    const draftData = await aiService.generateDraft({
      tone: 'professional',
      useCase: 'reply',
      campaignContext: campaign?.context,
      reference: campaign?.reference,
      originalEmail: latestReply.body,
      sentiment: analysis.sentiment,
      userId: campaign?.userId || userId,
      campaignId,
    });

    await prisma.draft.deleteMany({
      where: { leadId, campaignId, isReplyDraft: true },
    });

    const savedDraft = await prisma.draft.create({
      data: {
        userId: campaign?.userId || userId,
        leadId,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'reply',
        isReplyDraft: true,
      },
    });

    res.json(savedDraft);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to synthesize reply draft' });
  }
};