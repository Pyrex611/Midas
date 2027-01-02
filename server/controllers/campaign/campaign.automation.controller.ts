import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../../lib/prisma';
import { AuthRequest } from '../../middleware/auth.middleware';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';
import { planGuardService } from '../../services/billing/planGuard.service';

const FollowUpStepSchema = z.object({
  stepNumber: z.number().int().min(1),
  delayDays: z.number().int().min(1).max(365),
  draftId: z.string().trim().min(1).max(100).optional(),
});

export const updateAutoReply = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { autoReplyEnabled } = req.body;
    const enabled = Boolean(autoReplyEnabled);

    if (enabled) {
      const ownerId = req.campaign?.userId || req.user!.id;
      try {
        await planGuardService.assertFeatureAccess(ownerId, 'allowAutoReplyAgent');
      } catch (guardErr: any) {
        return res.status(403).json({ error: guardErr.message });
      }
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: { autoReplyEnabled: enabled },
    });
    res.json(updated);
  } catch (error) { next(error); }
};

export const updateSendHour = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { sendHourUTC } = req.body;
    const hour = Number(sendHourUTC);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      return res.status(400).json({ error: 'sendHourUTC must be an integer between 0 and 23' });
    }
    const updated = await prisma.campaign.update({
      where: { id },
      data: { sendHourUTC: hour },
    });
    res.json(updated);
  } catch (error) { next(error); }
};

export const updateActiveHours = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { activeStartHour, activeEndHour, timezone, useRecipientTimezone, pauseOnNewsletterSignup } = req.body;

    if (activeStartHour !== null && activeStartHour !== undefined) {
      const h = Number(activeStartHour);
      if (!Number.isInteger(h) || h < 0 || h > 23) {
        return res.status(400).json({ error: 'activeStartHour must be an integer between 0 and 23' });
      }
    }
    if (activeEndHour !== null && activeEndHour !== undefined) {
      const h = Number(activeEndHour);
      if (!Number.isInteger(h) || h > 23 || h < 0) {
        return res.status(400).json({ error: 'activeEndHour must be an integer between 0 and 23' });
      }
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        activeStartHour,
        activeEndHour,
        timezone,
        ...(useRecipientTimezone !== undefined ? { useRecipientTimezone: Boolean(useRecipientTimezone) } : {}),
        ...(pauseOnNewsletterSignup !== undefined ? { pauseOnNewsletterSignup: Boolean(pauseOnNewsletterSignup) } : {}),
      },
    });
    res.json(updated);
  } catch (error) { next(error); }
};

export const getFollowUpSteps = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const steps = await prisma.followUpStep.findMany({
      where: { campaignId: id },
      orderBy: { stepNumber: 'asc' },
    });
    res.json(steps);
  } catch (error) { next(error); }
};

export const setFollowUpSteps = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const parsed = z.array(FollowUpStepSchema).safeParse(req.body?.steps);
    if (!parsed.success) {
      return res.status(400).json({ error: 'steps must be an array of { stepNumber >= 1, delayDays >= 1 }' });
    }

    const sorted = [...parsed.data].sort((a, b) => a.stepNumber - b.stepNumber);
    const seenSteps = new Set<number>();

    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      if (seenSteps.has(curr.stepNumber)) {
        return res.status(400).json({ error: `Duplicate stepNumber #${curr.stepNumber}` });
      }
      seenSteps.add(curr.stepNumber);

      if (i > 0 && curr.delayDays <= sorted[i - 1].delayDays) {
        return res.status(400).json({
          error: `Follow-up delays are cumulative from Day 0: Step #${curr.stepNumber} (${curr.delayDays}d) must be greater than Step #${sorted[i - 1].stepNumber} (${sorted[i - 1].delayDays}d).`,
        });
      }
    }

    for (const step of sorted) {
      if (!step.draftId) continue;
      const draft = await prisma.draft.findFirst({ where: { id: step.draftId, campaignId: id }, select: { id: true, useCase: true, stepNumber: true } });
      if (!draft) {
        return res.status(400).json({ error: `Draft "${step.draftId}" does not belong to this campaign` });
      }
    }

    await prisma.followUpStep.deleteMany({ where: { campaignId: id } });
    const created = await Promise.all(
      sorted.map((step) =>
        prisma.followUpStep.create({
          data: { campaignId: id, stepNumber: step.stepNumber, delayDays: step.delayDays, draftId: step.draftId || null },
        })
      )
    );

    res.status(201).json(created);
  } catch (error) { next(error); }
};

export const deleteFollowUpStep = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const stepId = req.params.stepId as string;
    await prisma.followUpStep.deleteMany({ where: { id: stepId, campaignId: id } });
    res.status(204).send();
  } catch (error) { next(error); }
};