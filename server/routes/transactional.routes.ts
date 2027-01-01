import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import {
  sendTransactional,
  sendTransactionalTest,
  getTransactionalUsage,
  listTransactionalProjects,
  createTransactionalProject,
  updateTransactionalProject,
  listWorkspaceMembers,
  addWorkspaceMember,
  updateWorkspaceMember,
  removeWorkspaceMember,
  listWorkspaceAuditLogs,
  listTransactionalTemplates,
  getTransactionalTemplate,
  createTransactionalTemplate,
  updateTransactionalTemplate,
  deleteTransactionalTemplate,
  seedTransactionalTemplates,
  previewTransactionalTemplate,
  sendTransactionalTemplateTest,
  listRecipientGroups,
  createRecipientGroup,
  updateRecipientGroup,
  deleteRecipientGroup,
  listTransactionalLogs,
  getTransactionalLog,
  retryTransactionalLog,
  connectTransactionalBrevo,
  getTransactionalBrevoStatus,
  verifyTransactionalBrevo,
} from '../controllers/transactional.controller';

const router = Router();

router.post('/send', requireScopeIfApiKey('transactional:send'), sendTransactional);
router.post('/send-test', requireScopeIfApiKey('transactional:send'), sendTransactionalTest);
router.get('/usage', requireScopeIfApiKey('transactional:read'), getTransactionalUsage);

router.get('/projects', requireScopeIfApiKey('transactional:read'), listTransactionalProjects);
router.post('/projects', requireScopeIfApiKey('transactional:admin'), createTransactionalProject);
router.patch('/projects/:slug', requireScopeIfApiKey('transactional:admin'), updateTransactionalProject);

router.get('/members', requireScopeIfApiKey('transactional:read'), listWorkspaceMembers);
router.post('/members', requireScopeIfApiKey('transactional:admin'), addWorkspaceMember);
router.patch('/members/:id', requireScopeIfApiKey('transactional:admin'), updateWorkspaceMember);
router.delete('/members/:id', requireScopeIfApiKey('transactional:admin'), removeWorkspaceMember);

router.get('/audit-logs', requireScopeIfApiKey('transactional:admin'), listWorkspaceAuditLogs);

router.get('/templates', requireScopeIfApiKey('templates:read'), listTransactionalTemplates);
router.get('/templates/:slug', requireScopeIfApiKey('templates:read'), getTransactionalTemplate);
router.post('/templates/seed', requireScopeIfApiKey('templates:write'), seedTransactionalTemplates);
router.post('/templates', requireScopeIfApiKey('templates:write'), createTransactionalTemplate);
router.patch('/templates/:slug', requireScopeIfApiKey('templates:write'), updateTransactionalTemplate);
router.delete('/templates/:slug', requireScopeIfApiKey('templates:write'), deleteTransactionalTemplate);
router.post('/templates/:slug/preview', requireScopeIfApiKey('templates:read'), previewTransactionalTemplate);
router.post('/templates/:slug/send-test', requireScopeIfApiKey('transactional:send'), sendTransactionalTemplateTest);

router.get('/groups', requireScopeIfApiKey('transactional:read'), listRecipientGroups);
router.post('/groups', requireScopeIfApiKey('transactional:admin'), createRecipientGroup);
router.patch('/groups/:slug', requireScopeIfApiKey('transactional:admin'), updateRecipientGroup);
router.delete('/groups/:slug', requireScopeIfApiKey('transactional:admin'), deleteRecipientGroup);

router.get('/logs', requireScopeIfApiKey('transactional:read'), listTransactionalLogs);
router.get('/logs/:id', requireScopeIfApiKey('transactional:read'), getTransactionalLog);
router.post('/logs/:id/retry', requireScopeIfApiKey('transactional:send'), retryTransactionalLog);

router.post('/esp/brevo/connect', requireScopeIfApiKey('transactional:admin'), connectTransactionalBrevo);
router.get('/esp/brevo', requireScopeIfApiKey('transactional:admin'), getTransactionalBrevoStatus);
router.post('/esp/brevo/verify', requireScopeIfApiKey('transactional:admin'), verifyTransactionalBrevo);

export default router;
