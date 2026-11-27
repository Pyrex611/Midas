import { Router, Response } from 'express';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { requireApiKeyScope, ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { eventTriggerService } from '../services/eventTrigger.service';

const router = Router();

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
    const { email, eventName, properties, idempotencyKey } = req.body || {};
    const outcome = await eventTriggerService.trackEvent(req.user!.id, {
      email,
      eventName,
      properties,
      idempotencyKey,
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
    const {
      name,
      eventName,
      actionType = 'SEND_TRANSACTIONAL',
      delayMinutes = 0,
      templateSubject,
      templateBody,
      templateStyle = 'card',
      senderId,
      targetCampaignId,
      targetGongId,
      conditionsJson,
    } = req.body || {};

    if (!name?.trim() || !eventName?.trim()) {
      return res.status(400).json({ error: 'name and eventName are required' });
    }

    const rule = await prisma.eventTriggerRule.create({
      data: {
        userId,
        name: name.trim(),
        eventName: eventName.trim(),
        actionType,
        delayMinutes: Math.max(0, Number(delayMinutes) || 0),
        templateSubject: templateSubject?.trim() || null,
        templateBody: templateBody?.trim() || null,
        templateStyle,
        senderId: senderId || null,
        targetCampaignId: targetCampaignId || null,
        targetGongId: targetGongId || null,
        conditionsJson: conditionsJson || null,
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