import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { verifyApiKey } from '../lib/apiKeys';
import { logger } from '../config/logger';
import { sendAuthInfrastructureError, setMcpAuthChallenge } from '../lib/mcpAuthChallenge';

export interface ApiKeyRequest extends Request {
  apiUser?: {
    id: string;
    scopes: string[];
    keyId: string;
    isPublishableKey?: boolean;
    pinnedGongId?: string;
    pinnedGong?: any;
  };
}

export function isOriginAllowed(req: Request, allowedOrigins: string[]): boolean {
  if (!allowedOrigins || allowedOrigins.length === 0) return true;

  const rawOrigin = (req.headers.origin as string) || (req.headers.referer as string) || '';
  if (!rawOrigin.trim()) {
    // Reject requests missing Origin/Referer whenever origin pinning is explicitly configured
    return false;
  }

  let requestHost = '';
  let requestOrigin = '';
  try {
    const u = new URL(rawOrigin);
    requestHost = u.hostname.toLowerCase();
    requestOrigin = `${u.protocol}//${u.host}`.toLowerCase();
  } catch {
    return false;
  }

  return allowedOrigins.some((pattern) => {
    const clean = pattern.trim().toLowerCase().replace(/\/$/, '');
    if (!clean) return false;
    if (clean === '*') return true;
    if (clean.startsWith('https://*.') || clean.startsWith('http://*.') || clean.startsWith('*.')) {
      const domainSuffix = clean.replace(/^https?:\/\/\*\./, '').replace(/^\*\./, '');
      return requestHost === domainSuffix || requestHost.endsWith(`.${domainSuffix}`);
    }
    return requestOrigin === clean || requestHost === clean;
  });
}

export async function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    setMcpAuthChallenge(req, res, { error: 'invalid_token' });
    return res.status(401).json({
      error: 'Unauthorized: Missing API Key. Expected Bearer midas_live_... or Bearer tc_live_...',
    });
  }

  if (authHeader.startsWith('Bearer midas_pk_')) {
    setMcpAuthChallenge(req, res, { error: 'insufficient_scope' });
    return res.status(403).json({
      error: 'Forbidden: Publishable keys (midas_pk_) are restricted strictly to public Town Crier signup endpoints.',
    });
  }

  if (!authHeader.startsWith('Bearer midas_live_') && !authHeader.startsWith('Bearer tc_live_')) {
    setMcpAuthChallenge(req, res, { error: 'invalid_token' });
    return res.status(401).json({
      error: 'Unauthorized: Invalid or missing API Key. Expected Bearer midas_live_... or Bearer tc_live_...',
    });
  }

  const rawKey = authHeader.replace(/^Bearer\s+/i, '').trim();
  const prefix = rawKey.startsWith('midas_live_') ? rawKey.slice(0, 19) : rawKey.slice(0, 16);

  try {
    const keyRecord = await prisma.apiKey.findFirst({
      where: { keyPrefix: prefix, revokedAt: null },
    });

    if (!keyRecord || !verifyApiKey(rawKey, keyRecord.keyHash)) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: API Key not found or invalid' });
    }

    (req as ApiKeyRequest).apiUser = {
      id: keyRecord.userId,
      scopes: keyRecord.scopes || ['*'],
      keyId: keyRecord.id,
      isPublishableKey: false,
    };

    prisma.apiKey.update({
      where: { id: keyRecord.id },
      data: { lastUsedAt: new Date() },
    }).catch((err) => {
      logger.warn({ err: err?.message }, 'Failed to update apiKey lastUsedAt');
    });

    next();
  } catch (error) {
    logger.error({ error }, 'API key authentication failure');
    sendAuthInfrastructureError(res);
  }
}

export async function requirePublishableOrApiKey(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer midas_pk_')) {
    const rawKey = authHeader.replace(/^Bearer\s+/i, '').trim();
    try {
      const gong = await prisma.gong.findUnique({
        where: { publishableKey: rawKey },
        include: { dedicatedSender: { include: { domain: true } } },
      });

      if (!gong) {
        return res.status(401).json({ error: 'Unauthorized: Invalid or rotated Gong publishable key' });
      }

      const referer = String(req.headers.referer || '');
      let isHostedMidasPage = false;
      try {
        if (referer) {
          const refUrl = new URL(referer);
          const allowedMidasHosts = new Set<string>(['midas.pyrexxai.com', 'midas-aem.vercel.app']);
          const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(':')[0].toLowerCase();
          if (reqHost) allowedMidasHosts.add(reqHost);
          if (process.env.PUBLIC_APP_URL) allowedMidasHosts.add(new URL(process.env.PUBLIC_APP_URL).hostname.toLowerCase());
          if (process.env.APP_URL) allowedMidasHosts.add(new URL(process.env.APP_URL).hostname.toLowerCase());
          if (
            allowedMidasHosts.has(refUrl.hostname.toLowerCase()) &&
            (refUrl.pathname.startsWith('/g/') || refUrl.pathname.startsWith('/p/') || refUrl.pathname.startsWith('/api/public/town-crier/recover/'))
          ) {
            isHostedMidasPage = true;
          }
        }
      } catch {}

      if (!isHostedMidasPage && !isOriginAllowed(req, gong.allowedOrigins || [])) {
        return res.status(403).json({
          error: 'Forbidden: Missing or unauthorized Origin for this pinned publishable key',
        });
      }

      (req as ApiKeyRequest).apiUser = {
        id: gong.userId,
        scopes: ['town_crier:ingest'],
        keyId: gong.id,
        isPublishableKey: true,
        pinnedGongId: gong.id,
        pinnedGong: gong,
      };
      return next();
    } catch (error) {
      logger.error({ error }, 'Publishable key verification failure');
      return sendAuthInfrastructureError(res, 'Authentication verification failed');
    }
  }

  return requireApiKey(req, res, next);
}

export function requireApiKeyScope(requiredScope: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const apiReq = req as ApiKeyRequest;
    if (!apiReq.apiUser) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Authentication required' });
    }

    const scopes = apiReq.apiUser.scopes || [];
    if (scopes.includes('*') || scopes.includes(requiredScope)) {
      return next();
    }

    const [domain] = requiredScope.split(':');
    if (scopes.includes(`${domain}:*`)) {
      return next();
    }

    setMcpAuthChallenge(req, res, { error: 'insufficient_scope', scope: requiredScope });
    return res.status(403).json({
      error: `Forbidden: API Key lacks required permission "${requiredScope}"`,
      requiredScope,
    });
  };
}