import { Router } from 'express';
import { emailQueueService } from '../services/emailQueue.service';
import { followUpService } from '../services/followUp.service';
import { leadQueueService } from '../services/leadQueue.service';
import { newsletterQueueService } from '../services/newsletterQueue.service';
import { sequenceService } from '../services/sequence.service';
import { snapshotService } from '../services/snapshot.service';
import { imapSyncService } from '../services/imapSync.service';
import { withCronLock } from '../lib/cronLock';
import { verifyCronRequest } from '../middleware/cronAuth.middleware';
import { processDueAgentJobs } from '../lib/agentJobWorker';
import { registrarService } from '../services/registrar.service';

const router = Router();

const handlers = {
  queue: async (_req: any, res: any) => {
    const result = await withCronLock('queue', () => emailQueueService.processQueue());
    res.json({ success: true, ...result });
  },
  followups: async (_req: any, res: any) => {
    const result = await withCronLock('followups', () => followUpService.checkFollowUps());
    res.json({ success: true, ...result });
  },
  leads: async (_req: any, res: any) => {
    const result = await withCronLock('leads', () => leadQueueService.processPendingUploads());
    res.json({ success: true, ...result });
  },
  newsletter: async (_req: any, res: any) => {
    const result = await withCronLock('newsletter', () => newsletterQueueService.processNewsletterQueue());
    res.json({ success: true, ...result });
  },
  sequences: async (_req: any, res: any) => {
    const result = await withCronLock('sequences', () => sequenceService.processDueSequences());
    res.json({ success: true, ...result });
  },
  snapshots: async (_req: any, res: any) => {
    const result = await withCronLock('snapshots', () => snapshotService.captureDailySnapshots());
    res.json({ success: true, ...result });
  },
  imap: async (_req: any, res: any) => {
    const result = await withCronLock('imap', () => imapSyncService.pollDomains());
    res.json({ success: true, ...result });
  },
  jobs: async (_req: any, res: any) => {
    const result = await processDueAgentJobs();
    let registrarOrders: { checked: number; completed: number } | { error: string } | null = null;
    try {
      registrarOrders = await registrarService.syncPendingRegistrarOrders();
    } catch (err: any) {
      registrarOrders = { error: String(err?.message || 'registrar sync failed') };
    }
    res.json({ success: true, ...result, registrarOrders });
  },
};

router.get('/queue', verifyCronRequest, handlers.queue);
router.post('/queue', verifyCronRequest, handlers.queue);

router.get('/followups', verifyCronRequest, handlers.followups);
router.post('/followups', verifyCronRequest, handlers.followups);

router.get('/leads', verifyCronRequest, handlers.leads);
router.post('/leads', verifyCronRequest, handlers.leads);

router.get('/newsletter', verifyCronRequest, handlers.newsletter);
router.post('/newsletter', verifyCronRequest, handlers.newsletter);

router.get('/sequences', verifyCronRequest, handlers.sequences);
router.post('/sequences', verifyCronRequest, handlers.sequences);

router.get('/snapshots', verifyCronRequest, handlers.snapshots);
router.post('/snapshots', verifyCronRequest, handlers.snapshots);

router.get('/imap', verifyCronRequest, handlers.imap);
router.post('/imap', verifyCronRequest, handlers.imap);

router.get('/jobs', verifyCronRequest, handlers.jobs);
router.post('/jobs', verifyCronRequest, handlers.jobs);

export default router;