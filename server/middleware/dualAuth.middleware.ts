import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { requireAuth, AuthRequest } from './auth.middleware';
import { requireApiKey, requireApiKeyScope, ApiKeyRequest } from './apiKeyAuth.middleware';
import { oauthService } from '../services/oauth.service';
import { logger } from '../config/logger';
import {
  resolveMcpResource,
  sendAuthInfrastructureError,
  setMcpAuthChallenge,
  isMcpRequest,
} from '../lib/mcpAuthChallenge';

/**
 * Unified Multi-Plane Authentication Middleware:
 * Accepts:
 *  1. Secret Programmatic API Key (`Bearer midas_live_...` / `Bearer tc_live_...`)
 *  2. OAuth 2.1 AI Agent Access Token (`Bearer midas_oat_...`)
 *  3. Dashboard Session JWT (Supabase or Clerk)
 * Explicitly rejects `midas_pk_` browser keys so client tokens never access private routes.
 */
export const requireAuthOrApiKey = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization || '';

  if (authHeader.startsWith('Bearer midas_pk_')) {
    setMcpAuthChallenge(req, res, { error: 'insufficient_scope' });
    return res.status(403).json({
      error: 'Forbidden: Publishable keys (midas_pk_) are strictly restricted to public Town Crier subscription embeds.',
    });
  }

  if (authHeader.startsWith('Bearer midas_oat_')) {
    const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    try {
      const verified = await oauthService.verifyAccessToken(
        rawToken,
        isMcpRequest(req) ? { resource: resolveMcpResource(req) } : undefined
      );
      if (!verified) {
        setMcpAuthChallenge(req, res, { error: 'invalid_token' });
        return res.status(401).json({ error: 'Unauthorized: OAuth token is invalid, expired, or revoked' });
      }
      (req as AuthRequest).user = verified.user;
      (req as ApiKeyRequest).apiUser = {
        id: verified.user.id,
        scopes: verified.scopes,
        keyId: verified.grantId,
        isPublishableKey: false,
      };
      return next();
    } catch (err: any) {
      logger.error({ err: err?.message }, '[DUAL-AUTH] OAuth access token verification failed');
      return sendAuthInfrastructureError(res);
    }
  }

  const isApiKey =
    authHeader.startsWith('Bearer midas_live_') ||
    authHeader.startsWith('Bearer tc_live_');

  if (isApiKey) {
    return requireApiKey(req, res, async () => {
      try {
        const apiReq = req as ApiKeyRequest;
        const userId = apiReq.apiUser?.id;
        if (!userId) {
          setMcpAuthChallenge(req, res, { error: 'invalid_token' });
          return res.status(401).json({ error: 'Unauthorized: Missing API key identity' });
        }

        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true, isAdmin: true },
        });

        if (!user) {
          setMcpAuthChallenge(req, res, { error: 'invalid_token' });
          return res.status(401).json({ error: 'Unauthorized: API key owner no longer exists' });
        }

        (req as AuthRequest).user = {
          id: user.id,
          email: user.email,
          isAdmin: user.isAdmin,
        };

        next();
      } catch (err: any) {
        logger.error({ err: err?.message }, '[DUAL-AUTH] Failed to hydrate API key user');
        sendAuthInfrastructureError(res);
      }
    });
  }

  return requireAuth(req, res, next);
};

export const requireScopeIfApiKey = (requiredScope: string) => {
  const scopeGuard = requireApiKeyScope(requiredScope);
  return (req: Request, res: Response, next: NextFunction) => {
    const apiReq = req as ApiKeyRequest;
    if (!apiReq.apiUser) {
      return next();
    }
    return scopeGuard(req, res, next);
  };
};

/** Keeps sensitive account and repository actions limited to a signed-in dashboard session. */
export const requireSessionOnly = (req: Request, res: Response, next: NextFunction) => {
  if ((req as ApiKeyRequest).apiUser) {
    return res.status(403).json({
      error: 'Forbidden: This action requires a signed-in MIDAS dashboard session. API keys and OAuth tokens cannot connect repositories or open pull requests directly.',
    });
  }
  return next();
};