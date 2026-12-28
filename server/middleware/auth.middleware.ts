import 'dotenv/config';
import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { ClerkExpressRequireAuth, clerkClient } from '@clerk/clerk-sdk-node';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
/** Full Clerk id keeps the fallback local part unique; truncating it made two users collide. */
export function clerkFallbackEmail(clerkId: string): string {
  return `user-${clerkId}@clerk.local`;
}

import { trackEvent } from '../lib/track';
import { notificationService } from '../services/notification.service';
import { sendAuthInfrastructureError, setMcpAuthChallenge } from '../lib/mcpAuthChallenge';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    isAdmin: boolean;
  };
  auth?: any;
}

type CachedUser = { id: string; email: string; isAdmin: boolean };

const CACHE_TTL_MS = 3 * 60 * 1000;
const userCache = new Map<string, { value: CachedUser; expiresAt: number }>();

export function invalidateUserCache(userIdOrEmail?: string): void {
  if (!userIdOrEmail) {
    userCache.clear();
    return;
  }
  const needle = userIdOrEmail.toLowerCase().trim();
  for (const [k, entry] of userCache.entries()) {
    if (entry.value.id === userIdOrEmail || entry.value.email.toLowerCase() === needle) {
      userCache.delete(k);
    }
  }
}

const cleanKey = (key?: string) => (key ? key.trim().replace(/^["']|["']$/g, '') : '');

const resolvedPublishableKey = cleanKey(
  process.env.CLERK_PUBLISHABLE_KEY ||
  process.env.VITE_CLERK_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
);
if (resolvedPublishableKey && !process.env.CLERK_PUBLISHABLE_KEY) {
  process.env.CLERK_PUBLISHABLE_KEY = resolvedPublishableKey;
}

const resolvedSecretKey = cleanKey(process.env.CLERK_SECRET_KEY);
if (resolvedSecretKey && !process.env.CLERK_SECRET_KEY) {
  process.env.CLERK_SECRET_KEY = resolvedSecretKey;
}

let clerkHandlerInstance: any = null;
function getClerkHandler() {
  if (!clerkHandlerInstance) {
    clerkHandlerInstance = ClerkExpressRequireAuth();
  }
  return clerkHandlerInstance;
}

function decodeJwtIssuer(token: string): string {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return String(payload.iss || '').toLowerCase();
  } catch {
    return '';
  }
}

async function authenticateSupabaseToken(token: string, req: Request, res: Response, next: NextFunction) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return sendAuthInfrastructureError(res, 'Supabase Auth is not configured on this server');
  }

  const tokenKey = `sb:${crypto.createHash('sha256').update(token).digest('hex').slice(0, 24)}`;
  const cached = userCache.get(tokenKey);
  if (cached && cached.expiresAt > Date.now()) {
    (req as AuthRequest).user = cached.value;
    return next();
  }

  try {
    const supaRes = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
      },
      signal: AbortSignal.timeout(5_000),
    });

    if (!supaRes.ok) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired Supabase session' });
    }

    const supaUser: any = await supaRes.json();
    const sbId = supaUser?.id;
    const email = supaUser?.email ? String(supaUser.email).toLowerCase().trim() : null;
    if (!sbId || !email) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: Supabase identity missing email' });
    }

    const displayName =
      supaUser?.user_metadata?.full_name ||
      supaUser?.user_metadata?.name ||
      email.split('@')[0];

    let user = await prisma.user.findUnique({
      where: { supabaseAuthId: sbId },
      select: { id: true, email: true, isAdmin: true },
    });

    if (!user) {
      const alreadyExisted = !!(await prisma.user.findUnique({ where: { email }, select: { id: true } }));
      user = await prisma.user.upsert({
        where: { email },
        update: { supabaseAuthId: sbId },
        create: {
          supabaseAuthId: sbId,
          email,
          name: displayName,
        },
        select: { id: true, email: true, isAdmin: true },
      });
      if (!alreadyExisted) {
        void notificationService.notifyAdminsOfSignup(email, displayName);
        void trackEvent({ userId: user.id, event: 'signup_completed', source: 'supabase_auth' });
      }
    }

    const resolved: CachedUser = { id: user.id, email: user.email, isAdmin: user.isAdmin };
    userCache.set(tokenKey, { value: resolved, expiresAt: Date.now() + CACHE_TTL_MS });

    (req as AuthRequest).user = resolved;
    next();
  } catch (err: any) {
    logger.error({ err: err?.message }, '[AUTH] Supabase session validation failed');
    return sendAuthInfrastructureError(res, 'Authentication verification failed');
  }
}

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const mode = env.AUTH_PROVIDER || 'dual';
  const issuer = bearerToken ? decodeJwtIssuer(bearerToken) : '';
  const hasClerkKeys = Boolean(process.env.CLERK_SECRET_KEY && process.env.CLERK_PUBLISHABLE_KEY);
  const hasSupabaseKeys = Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);

  const looksLikeSupabase =
    mode === 'supabase' ||
    (mode === 'dual' && (issuer.includes('supabase') || (!hasClerkKeys && hasSupabaseKeys)));

  if (looksLikeSupabase) {
    if (!bearerToken) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: Missing Bearer session token' });
    }
    return authenticateSupabaseToken(bearerToken, req, res, next);
  }

  if (!hasClerkKeys) {
    if (!bearerToken) {
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    }
    logger.error('[AUTH] Neither Clerk keys nor Supabase configuration matched incoming token');
    return sendAuthInfrastructureError(res, 'Authentication service not configured');
  }

  getClerkHandler()(req, res, async (err: any) => {
    if (err) {
      logger.error({ err: err?.message || err }, '[AUTH] Clerk token verification failed');
      setMcpAuthChallenge(req, res, { error: 'invalid_token' });
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired session' });
    }

    try {
      const authReq = req as AuthRequest;
      const clerkId = authReq.auth?.userId;
      if (!clerkId) {
        setMcpAuthChallenge(req, res, { error: 'invalid_token' });
        return res.status(401).json({ error: 'Unauthorized: Missing User Identity' });
      }

      const cacheKey = `clerk:${clerkId}`;
      const cached = userCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        authReq.user = cached.value;
        return next();
      }

      let user = await prisma.user.findUnique({
        where: { clerkId },
        select: { id: true, email: true, isAdmin: true },
      });

      if (!user) {
        let email = authReq.auth.sessionClaims?.email;
        let name = authReq.auth.sessionClaims?.fullName;

        if (!email) {
          try {
            const clerkUser = await clerkClient.users.getUser(clerkId);
            email =
              clerkUser.emailAddresses?.find((e: any) => e.id === clerkUser.primaryEmailAddressId)?.emailAddress ||
              clerkUser.emailAddresses?.[0]?.emailAddress;
            name = `${clerkUser.firstName || ''} ${clerkUser.lastName || ''}`.trim() || clerkUser.username;
          } catch {}
        }

        if (!email) email = clerkFallbackEmail(clerkId);
        if (!name) name = email.split('@')[0];

        const alreadyExisted = !!(await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } }));
        user = await prisma.user.upsert({
          where: { email: email.toLowerCase().trim() },
          update: { clerkId },
          create: { clerkId, email: email.toLowerCase().trim(), name },
          select: { id: true, email: true, isAdmin: true },
        });
        if (!alreadyExisted) void notificationService.notifyAdminsOfSignup(email, name);
      }

      const resolvedUser: CachedUser = { id: user.id, email: user.email, isAdmin: user.isAdmin };
      userCache.set(cacheKey, { value: resolvedUser, expiresAt: Date.now() + CACHE_TTL_MS });

      authReq.user = resolvedUser;
      next();
    } catch (dbErr: any) {
      logger.error({ dbErr: dbErr?.message || dbErr }, '[AUTH] Database session validation failed');
      sendAuthInfrastructureError(res, 'Database session validation failed');
    }
  });
};