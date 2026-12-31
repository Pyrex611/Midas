import { Router } from 'express';
import { handleTransactionalBrevoWebhook } from '../controllers/transactional.controller';

const router = Router();

router.post('/brevo', handleTransactionalBrevoWebhook);

export default router;
