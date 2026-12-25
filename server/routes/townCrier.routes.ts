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
  deleteBroadcast,
  triggerNewsletterSweep,
  sendPreviewToSelf,
  listGongs,
  createGong,
  updateGong,
  deleteGong,
  rotateGongPublishableKey,
} from '../controllers/townCrier.controller';
import { idempotencyGuard } from '../middleware/idempotency.middleware';

const router = Router();

// Audience Analytics & Contacts Dump
router.get('/analytics', getTownCrierAnalytics);
router.get('/recipients/export', exportRecipients);

// Gong Channel CRUD (authenticated dashboard)
router.get('/gongs', listGongs);
router.post('/gongs', idempotencyGuard(), createGong);
router.put('/gongs/:id', updateGong);
router.delete('/gongs/:id', deleteGong);
router.post('/gongs/:id/rotate-key', rotateGongPublishableKey);

// Recipients (Subscribers) & Cart Recovery Sessions
router.get('/capture-sessions', listCaptureSessions);
router.get('/recipients', listRecipients);
router.post('/recipients', idempotencyGuard(), addRecipient);
// POST /recipients/import is mounted in app.ts with requireAuthOrApiKey so API keys and dashboard sessions share one route.
router.delete('/recipients/:id', deleteRecipient);

// Broadcasts & Test Preview
router.get('/broadcasts', listBroadcasts);
router.post('/broadcasts', idempotencyGuard(), createBroadcast);
router.post('/broadcasts/generate-variants', idempotencyGuard(), generateBroadcastVariants);
router.patch('/broadcasts/:id/favorite', toggleFavoriteBroadcast);
router.post('/broadcasts/:id/queue', queueBroadcast);
router.delete('/broadcasts/:id', deleteBroadcast);
router.post('/test-preview', sendPreviewToSelf);

// Manual Bounded Sweep (<= 5 sends)
router.post('/sweep', triggerNewsletterSweep);

export default router;