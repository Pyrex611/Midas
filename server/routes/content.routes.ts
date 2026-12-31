import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import {
  generateContentPortfolio,
  refineContentDraft,
  consolidateContentDrafts,
} from '../controllers/content.controller';

const router = Router();
const write = requireScopeIfApiKey('town_crier:write');

router.post('/portfolio', write, idempotencyGuard(), generateContentPortfolio);
router.post('/refine', write, idempotencyGuard(), refineContentDraft);
router.post('/consolidate', write, idempotencyGuard(), consolidateContentDrafts);

export default router;
