import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import {
  listSubscriptions,
  createSubscription,
  deleteSubscription,
  testSubscription,
  listDeliveries,
  replayDelivery,
} from '../controllers/webhookSubscription.controller';

const router = Router();

router.get('/', requireScopeIfApiKey('events:read'), listSubscriptions);
router.post('/', requireScopeIfApiKey('events:write'), createSubscription);
router.delete('/:id', requireScopeIfApiKey('events:write'), deleteSubscription);
router.post('/:id/test', requireScopeIfApiKey('events:write'), testSubscription);
router.get('/:id/deliveries', requireScopeIfApiKey('events:read'), listDeliveries);
router.post('/deliveries/:deliveryId/replay', requireScopeIfApiKey('events:write'), replayDelivery);

export default router;