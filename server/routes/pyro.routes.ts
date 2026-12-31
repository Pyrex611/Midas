import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import { importPyroLeads } from '../controllers/pyro.controller';

const router = Router();

router.post('/import', requireScopeIfApiKey('leads:write'), idempotencyGuard(), importPyroLeads);

export default router;
