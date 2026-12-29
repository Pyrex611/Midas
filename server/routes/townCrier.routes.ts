import { Router } from 'express';
import {
  getTownCrierAnalytics,
  exportRecipients,
  listCaptureSessions,
  listRecipients,
  addRecipient,
  deleteRecipient,
  listBroadcasts,
  createBroadcast,
  generateBroadcastVariants,
  toggleFavoriteBroadcast,
  queueBroadcast,
  publishWebBroadcast,
  deleteBroadcast,
  triggerNewsletterSweep,
  sendPreviewToSelf,
  listGongs,
  createGong,
  updateGong,
  deleteGong,
  rotateGongPublishableKey,
  listConsentRecords,
} from '../controllers/townCrier.controller';
import {
  listSequenceSteps,
  createSequenceStep,
  updateSequenceStep,
  deleteSequenceStep,
  reorderSequenceSteps,
  sendSequenceTest,
  triggerSequenceSweep,
} from '../controllers/sequence.controller';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';

const router = Router();
const read = requireScopeIfApiKey('town_crier:read');
const write = requireScopeIfApiKey('town_crier:write');
const send = requireScopeIfApiKey('town_crier:send');

// Audience Analytics & Contacts Dump
router.get('/analytics', read, getTownCrierAnalytics);
router.get('/recipients/export', read, exportRecipients);
router.get('/consent-records', read, listConsentRecords);

// Gong Channel CRUD
router.get('/gongs', read, listGongs);
router.post('/gongs', write, idempotencyGuard(), createGong);
router.put('/gongs/:id', write, updateGong);
router.delete('/gongs/:id', write, deleteGong);
router.post('/gongs/:id/rotate-key', write, rotateGongPublishableKey);

// Recipients (Subscribers) & Cart Recovery Sessions
router.get('/capture-sessions', read, listCaptureSessions);
router.get('/recipients', read, listRecipients);
router.post('/recipients', write, idempotencyGuard(), addRecipient);
// POST /recipients/import is mounted in app.ts so API keys and dashboard sessions share one route.
router.delete('/recipients/:id', write, deleteRecipient);

// Gong Sequences (drip steps, test sends, due sweep)
router.get('/gongs/:gongId/sequences', read, listSequenceSteps);
router.post('/gongs/:gongId/sequences', write, idempotencyGuard(), createSequenceStep);
router.post('/gongs/:gongId/sequences/reorder', write, reorderSequenceSteps);
router.put('/sequences/:id', write, updateSequenceStep);
router.delete('/sequences/:id', write, deleteSequenceStep);
router.post('/sequences/test', send, sendSequenceTest);
router.post('/sequences/sweep', send, triggerSequenceSweep);

// Broadcasts & Test Preview
router.get('/broadcasts', read, listBroadcasts);
router.post('/broadcasts', write, idempotencyGuard(), createBroadcast);
router.post('/broadcasts/generate-variants', write, idempotencyGuard(), generateBroadcastVariants);
router.patch('/broadcasts/:id/favorite', write, toggleFavoriteBroadcast);
router.post('/broadcasts/:id/queue', send, queueBroadcast);
router.post('/broadcasts/:id/publish', send, publishWebBroadcast);
router.delete('/broadcasts/:id', write, deleteBroadcast);
router.post('/test-preview', send, sendPreviewToSelf);

// Manual Bounded Sweep (<= 5 sends)
router.post('/sweep', send, triggerNewsletterSweep);

export default router;
