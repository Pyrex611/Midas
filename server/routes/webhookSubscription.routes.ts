import { Router } from 'express';
import {
  listSubscriptions,
  createSubscription,
  deleteSubscription,
  testSubscription,
  listDeliveries,
  replayDelivery,
} from '../controllers/webhookSubscription.controller';

const router = Router();

router.get('/', listSubscriptions);
router.post('/', createSubscription);
router.delete('/:id', deleteSubscription);
router.post('/:id/test', testSubscription);
router.get('/:id/deliveries', listDeliveries);
router.post('/deliveries/:deliveryId/replay', replayDelivery);

export default router;