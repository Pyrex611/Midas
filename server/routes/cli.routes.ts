import { Router } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';

const router = Router();

/** Identity for CLI login validation: works with a dashboard session or an API key. */
router.get('/whoami', (req, res) => {
  const user = (req as AuthRequest).user;
  const api = (req as ApiKeyRequest).apiUser;
  res.json({
    authenticated: Boolean(user),
    email: user?.email || null,
    userId: user?.id || null,
    isAdmin: Boolean(user?.isAdmin),
    authType: api ? 'api_key' : 'session',
    scopes: api ? api.scopes : ['*'],
    keyId: api?.keyId || null,
  });
});

export default router;
