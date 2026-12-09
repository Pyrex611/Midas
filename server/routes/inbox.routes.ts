import { Router } from 'express';
import { getUnifiedInbox, sendManualReply, startConversation } from '../controllers/inbox.controller';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';

const router = Router();

router.get('/', requireScopeIfApiKey('inbox:read'), getUnifiedInbox);
router.post('/start', requireScopeIfApiKey('inbox:write'), startConversation);
router.post('/:leadId/reply', requireScopeIfApiKey('inbox:write'), sendManualReply);

export default router;