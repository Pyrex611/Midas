import { Router } from 'express';
import { getProfile, updateProfile, getDashboardSummary } from '../controllers/user.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.get('/dashboard-summary', requireAuth, getDashboardSummary);
router.get('/profile', requireAuth, getProfile);
router.put('/profile', requireAuth, updateProfile);

export default router;