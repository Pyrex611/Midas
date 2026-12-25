import { Router, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { requireApiKeyScope, ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { eventTriggerService } from '../services/eventTrigger.service';

const router = Router();

const TrackEventSchema = z.object({
  email: z.string().email().max(255),
  eventName: z.string().trim().min(1).max(120),
  properties: z.record(z.string(), z.any()).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const CreateRuleSchema = z.object({
  name: z.string().trim().min(1).max(150),
  eventName: z.string().trim().min(1).max(120),
  actionType: z.enum(['SEND_TRANSACTIONAL', 'ENROLL_CAMPAIGN', 'SUBSCRIBE_GONG']).default('SEND_TRANSACTIONAL'),
  delayMinutes: z.number().int().min(0).max(43200).default(0),
  templateSubject: z.string().max(300).optional().nullable(),
  templateBody: z.string().max(50000).optional().nullable(),
  templateStyle: z.enum(['card', 'editorial', 'minimal', 'plain']).default('card'),
  senderId: z.string().optional().nullable(),
  targetCampaignId: z.string().optional().nullable(),
  targetGongId: z.string().optional().nullable(),
  conditionsJson: z.record(z.string(), z.any()).optional().nullable(),
});

function checkEventScope(scope: 'events:read' | 'events:write', fallbackScope: 'campaigns:read' | 'campaigns:write') {
  return (req: any, res: Response, next: any) => {
    const apiReq = req as ApiKeyRequest;
    if (!apiReq.apiUser) return next();
    const scopes = apiReq.apiUser.scopes || [];
    if (
      scopes.includes('*') ||
      scopes.includes('events:*') ||
      scopes.includes(scope) ||
      scopes.includes('campaigns:*') ||
      scopes.includes(fallbackScope)
    ) {
      return next();
    }
    return requireApiKeyScope(scope)(req, res, next);
  };
}

router.post('/track', checkEventScope('events:write', 'campaigns:write'), async (req: AuthRequest, res: Response) => {
  try {
    const parsed = TrackEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid event payload' });
    }
    const outcome = await eventTriggerService.trackEvent(req.user!.id, {
      email: parsed.data.email,
      eventName: parsed.data.eventName,
      properties: parsed.data.properties,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    res.status(outcome.duplicate ? 200 : 201).json({ success: true, ...outcome });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not track event' });
  }
});

router.get('/logs', checkEventScope('events:read', 'campaigns:read'), async (req: AuthRequest, res: Response) => {
  const logs = await prisma.behavioralEvent.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json(logs);
});

router.get('/rules', checkEventScope('events:read', 'campaigns:read'), async (req: AuthRequest, res: Response) => {
  const rules = await prisma.eventTriggerRule.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
  });
  res.json(rules);
});

router.post('/rules', checkEventScope('events:write', 'campaigns:write'), async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const parsed = CreateRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid trigger rule payload' });
    }

    const d = parsed.data;
    const [sender, targetCampaign, targetGong] = await Promise.all([
      d.senderId ? prisma.sender.findFirst({ where: { id: d.senderId, userId }, select: { id: true } }) : null,
      d.targetCampaignId ? prisma.campaign.findFirst({ where: { id: d.targetCampaignId, userId }, select: { id: true } }) : null,
      d.targetGongId ? prisma.gong.findFirst({ where: { id: d.targetGongId, userId }, select: { id: true } }) : null,
    ]);
    if (d.senderId && !sender) return res.status(400).json({ error: 'Sender not found' });
    if (d.targetCampaignId && !targetCampaign) return res.status(400).json({ error: 'Target campaign not found' });
    if (d.targetGongId && !targetGong) return res.status(400).json({ error: 'Target gong not found' });

    const rule = await prisma.eventTriggerRule.create({
      data: {
        userId,
        name: d.name,
        eventName: d.eventName,
        actionType: d.actionType,
        delayMinutes: d.delayMinutes,
        templateSubject: d.templateSubject?.trim() || null,
        templateBody: d.templateBody?.trim() || null,
        templateStyle: d.templateStyle,
        senderId: d.senderId || null,
        targetCampaignId: d.targetCampaignId || null,
        targetGongId: d.targetGongId || null,
        conditionsJson: d.conditionsJson ?? Prisma.JsonNull,
      },
    });
    res.status(201).json(rule);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not create rule' });
  }
});

router.patch('/rules/:id', checkEventScope('events:write', 'campaigns:write'), async (req: AuthRequest, res: Response) => {
  const updated = await prisma.eventTriggerRule.updateMany({
    where: { id: req.params.id, userId: req.user!.id },
    data: { isActive: req.body?.isActive !== undefined ? Boolean(req.body.isActive) : undefined },
  });
  if (updated.count === 0) return res.status(404).json({ error: 'Rule not found' });
  res.json({ success: true });
});

router.delete('/rules/:id', checkEventScope('events:write', 'campaigns:write'), async (req: AuthRequest, res: Response) => {
  await prisma.eventTriggerRule.deleteMany({
    where: { id: req.params.id, userId: req.user!.id },
  });
  res.json({ success: true });
});

export default router;