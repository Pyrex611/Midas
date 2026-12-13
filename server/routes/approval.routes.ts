import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { approvalService } from '../services/approval.service';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json(await approvalService.list(req.user!.id));
});

router.post('/:id/decision', requireAuth, async (req: AuthRequest, res: Response) => {
  const ok = await approvalService.decide(req.user!.id, req.params.id, req.body?.approve === true);
  if (!ok) return res.status(404).json({ error: 'This request has expired or was already handled.' });
  res.json({ success: true });
});

export default router;
