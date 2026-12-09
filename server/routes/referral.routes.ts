import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { referralService } from '../services/referral.service';

const router = Router();

router.get('/me', async (req: AuthRequest, res: Response) => {
  try {
    const summary = await referralService.getPartnerSummary(req.user!.id);
    res.json(summary);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load partner summary' });
  }
});

router.patch('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const updated = await referralService.updateProfileSettings(req.user!.id, req.body || {});
    res.json(updated);
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: 'This referral code is already claimed' });
    }
    res.status(400).json({ error: err?.message || 'Could not update referral profile' });
  }
});

router.post('/attribute', async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.body?.code || '').trim();
    if (!code) return res.status(400).json({ error: 'Referral code is required' });
    const conversion = await referralService.attributeSignup(req.user!.id, code);
    res.json({ success: Boolean(conversion), conversion });
  } catch (err: any) {
    res.status(400).json({ error: err?.message });
  }
});

export default router;