import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import {
  generateContentPortfolio,
  refineContentDraft,
  consolidateContentDrafts,
  cancelContentJob,
  getContentJob,
} from '../controllers/content.controller';

const router = Router();
const read = requireScopeIfApiKey('town_crier:read');
const write = requireScopeIfApiKey('town_crier:write');

router.post('/portfolio', write, idempotencyGuard(), generateContentPortfolio);
router.post('/refine', write, idempotencyGuard(), refineContentDraft);
router.post('/consolidate', write, idempotencyGuard(), consolidateContentDrafts);
router.get('/jobs/:id', read, getContentJob);
router.post('/jobs/:id/cancel', write, cancelContentJob);

export default router;
