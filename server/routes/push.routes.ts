import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { pushService } from '../services/push.service';

const router = Router();

router.get('/public-key', requireAuth, (_req, res: Response) => {
  const key = pushService.publicKey();
  if (!key) return res.status(503).json({ error: 'Push alerts are not configured on this server yet.' });
  res.json({ publicKey: key });
});

router.post('/subscribe', requireAuth, async (req: AuthRequest, res: Response) => {
  const sub = req.body?.subscription;
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return res.status(400).json({ error: 'Invalid subscription' });
  await pushService.subscribe(req.user!.id, sub, req.headers['user-agent']);
  res.status(201).json({ success: true });
});

router.delete('/subscribe', requireAuth, async (req: AuthRequest, res: Response) => {
  if (req.body?.endpoint) await pushService.unsubscribe(req.user!.id, String(req.body.endpoint));
  res.json({ success: true });
});

export default router;
