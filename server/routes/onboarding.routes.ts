import { Router } from 'express';
import { getFirstEmailChecklist, dismissFirstEmailChecklist } from '../controllers/onboarding.controller';

const router = Router();

router.get('/checklist', getFirstEmailChecklist);
router.post('/checklist/dismiss', dismissFirstEmailChecklist);

export default router;
