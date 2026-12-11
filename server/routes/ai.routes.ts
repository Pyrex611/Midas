import { Router } from 'express';
import {
  optimizeContext,
  getAIDiagnostics,
  testAIConfiguration,
  getConfirmedIntegrations,
  confirmProvider,
  addModelToProvider,
  switchActiveProviderAndModel,
  deleteIntegration,
  deleteModel,
  transcribeVoiceCommand,
  runHomepageAgentCommand,
  startAgentJob,
  getAgentJob,
  extractVoicePersonaEndpoint,
} from '../controllers/ai.controller';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();

router.post('/optimize-context', requireAuth, optimizeContext);
router.post('/transcribe', requireAuth, transcribeVoiceCommand);
router.post('/agent-command', requireAuth, runHomepageAgentCommand);
router.post('/agent-jobs', requireAuth, startAgentJob);
router.get('/agent-jobs/:id', requireAuth, getAgentJob);
router.post('/extract-voice-persona', requireAuth, extractVoicePersonaEndpoint);
router.get('/diagnostics', requireAuth, getAIDiagnostics);
router.post('/test', requireAuth, testAIConfiguration);

// Dynamic Multi-Provider & Model Hub Endpoints
router.get('/integrations', requireAuth, getConfirmedIntegrations);
router.post('/confirm', requireAuth, confirmProvider);
router.post('/add-model', requireAuth, addModelToProvider);
router.post('/switch-active', requireAuth, switchActiveProviderAndModel);
router.delete('/integrations/:id', requireAuth, deleteIntegration);
router.delete('/integrations/:id/models', requireAuth, deleteModel);

export default router;