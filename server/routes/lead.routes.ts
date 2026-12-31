import { Router } from 'express';
import {
  uploadLeads,
  previewLeadIntake,
  importLeadIntake,
  getLeads,
  getLead,
  getLeadActivity,
  updateLead,
  deleteLead,
  enrichLead,
  getUploadJobs,
  getBlocklist,
  addBlocklist,
  bulkAddBlocklist,
  deleteBlocklist,
} from '../controllers/lead.controller';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';

const router = Router();

router.post('/upload', requireScopeIfApiKey('leads:write'), idempotencyGuard(), ...uploadLeads);
router.post('/intake/preview', requireScopeIfApiKey('leads:write'), ...previewLeadIntake);
router.post('/intake/import', requireScopeIfApiKey('leads:write'), idempotencyGuard(), ...importLeadIntake);
router.get('/jobs', requireScopeIfApiKey('leads:read'), getUploadJobs);

router.get('/blocklist', requireScopeIfApiKey('leads:read'), getBlocklist);
router.post('/blocklist', requireScopeIfApiKey('leads:write'), idempotencyGuard(), addBlocklist);
router.post('/blocklist/bulk', requireScopeIfApiKey('leads:write'), idempotencyGuard(), bulkAddBlocklist);
router.delete('/blocklist/:id', requireScopeIfApiKey('leads:write'), deleteBlocklist);

router.get('/', requireScopeIfApiKey('leads:read'), getLeads);
router.get('/:id', requireScopeIfApiKey('leads:read'), getLead);
router.get('/:id/activity', requireScopeIfApiKey('leads:read'), getLeadActivity);
router.post('/:id/enrich', requireScopeIfApiKey('leads:write'), enrichLead);
router.put('/:id', requireScopeIfApiKey('leads:write'), updateLead);
router.delete('/:id', requireScopeIfApiKey('leads:write'), deleteLead);

export default router;