import { Router, Response } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest, requireApiKeyScope } from '../middleware/apiKeyAuth.middleware';
import { signalService } from '../services/signal.service';

const router = Router();

const SignalSchema = z.object({
  email: z.string().email().max(255),
  source: z.string().max(80).optional(),
  eventName: z.string().trim().min(1).max(120),
  summary: z.string().max(500).optional(),
  properties: z.record(z.string(), z.any()).optional(),
  idempotencyKey: z.string().max(160).optional(),
  campaignId: z.string().optional(),
  upsertsLead: z.boolean().optional(),
});

function checkSignalScope(req: any, res: Response, next: any) {
  const apiReq = req as ApiKeyRequest;
  if (!apiReq.apiUser) return next();
  const scopes = apiReq.apiUser.scopes || [];
  if (
    scopes.includes('*') ||
    scopes.includes('events:*') ||
    scopes.includes('events:write') ||
    scopes.includes('leads:*') ||
    scopes.includes('leads:write')
  ) {
    return next();
  }
  return requireApiKeyScope('events:write')(req, res, next);
}

router.post('/ingest', checkSignalScope, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = SignalSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signal payload' });
    }
    const result = await signalService.ingestSignal(req.user!.id, {
      email: parsed.data.email,
      source: parsed.data.source,
      eventName: parsed.data.eventName,
      summary: parsed.data.summary,
      properties: parsed.data.properties,
      idempotencyKey: parsed.data.idempotencyKey,
      campaignId: parsed.data.campaignId,
      upsertsLead: parsed.data.upsertsLead,
    });
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Signal ingestion failed' });
  }
});

export default router;