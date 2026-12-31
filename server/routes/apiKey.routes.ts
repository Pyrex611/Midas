import { Router } from 'express';
import {
  listWorkspaceApiKeys,
  createWorkspaceApiKey,
  revokeWorkspaceApiKey,
  revealWorkspaceApiKey,
} from '../controllers/apiKey.controller';

const router = Router();

router.get('/', listWorkspaceApiKeys);
router.post('/', createWorkspaceApiKey);
router.get('/:id/reveal', revealWorkspaceApiKey);
router.delete('/:id', revokeWorkspaceApiKey);

export default router;