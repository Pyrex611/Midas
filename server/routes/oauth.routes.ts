import { Router, Request, Response } from 'express';
import { oauthService } from '../services/oauth.service';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { createRateLimiter } from '../middleware/rateLimit.middleware';
import { buildDashboardUrl, getPublicOrigin } from '../lib/urls';

const router = Router();

const oauthIpLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 40,
  keyPrefix: 'oauth_pub',
  message: 'Too many OAuth requests. Please slow down and try again shortly.',
  failClosed: true,
});

const oauthRegisterLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  keyPrefix: 'oauth_reg',
  message: 'Too many client registration attempts. Please try again in a few minutes.',
  failClosed: true,
});

// 1. Dynamic Client Registration (RFC 7591 — Gemini CLI, Cursor, Windsurf, mcp-remote)
router.post('/register', oauthRegisterLimiter, async (req: Request, res: Response) => {
  try {
    const client = await oauthService.registerDynamicClient(req.body || {});
    res.status(201).json(client);
  } catch (err: any) {
    res.status(400).json({ error: 'invalid_client_metadata', error_description: err?.message });
  }
});

// 2. Browser Authorize Entrypoint -> Redirects cleanly to MIDAS /dashboard/oauth/consent
router.get('/authorize', oauthIpLimiter, async (req: Request, res: Response) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    await oauthService.validateAuthorizeParams({
      response_type: q.response_type,
      client_id: q.client_id,
      redirect_uri: q.redirect_uri,
      code_challenge: q.code_challenge,
      code_challenge_method: q.code_challenge_method,
      scope: q.scope,
      resource: q.resource,
      state: q.state,
    });

    const consentBase = buildDashboardUrl('/oauth/consent', req);
    const forwardQs = new URLSearchParams();
    for (const key of ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'scope', 'resource', 'state']) {
      if (q[key]) forwardQs.set(key, q[key]!);
    }

    res.redirect(302, `${consentBase}?${forwardQs.toString()}`);
  } catch (err: any) {
    res.status(400).send(`
      <html><body style="font-family:sans-serif;max-width:520px;margin:72px auto;padding:24px;">
        <h2>OAuth Authorization Error</h2>
        <p>${String(err?.message || 'Invalid authorization request').replace(/</g, '&lt;')}</p>
      </body></html>
    `);
  }
});

// 3. Authenticated Consent Metadata Probe (called by /dashboard/oauth/consent)
router.get('/client-info', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = req.query as Record<string, string | undefined>;
    const info = await oauthService.validateAuthorizeParams({
      response_type: q.response_type || 'code',
      client_id: q.client_id,
      redirect_uri: q.redirect_uri,
      code_challenge: q.code_challenge,
      code_challenge_method: q.code_challenge_method || 'S256',
      scope: q.scope,
      resource: q.resource,
      state: q.state,
    });

    const consentId = await oauthService.createPendingConsent({
      userId: req.user!.id,
      clientId: info.client.clientId,
      redirectUri: info.redirectUri,
      codeChallenge: info.codeChallenge,
      resource: info.resource,
      requestedScopes: info.requestedScopes,
      state: info.state,
    });

    res.json({
      consentId,
      clientId: info.client.clientId,
      clientName: info.client.clientName,
      cimdUrl: info.client.cimdUrl || null,
      isDynamic: info.client.isDynamic,
      redirectUri: info.redirectUri,
      redirectHost: info.redirectHost,
      requestedScopes: info.requestedScopes,
      resource: info.resource,
      state: info.state,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Invalid client authorization parameters' });
  }
});

// 4. Authenticated Consent Approval -> Returns Redirect URL with code, state & RFC 9207 iss
router.post('/approve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = req.body || {};
    const decision = body.decision === 'deny' ? 'deny' : 'allow';
    const requestId = String(body.consentId || '');
    const issuer = getPublicOrigin(req);

    if (decision === 'deny') {
      const denied = await oauthService.denyPendingConsent(req.user!.id, requestId);
      const target = new URL(denied.redirectUri);
      target.searchParams.set('error', 'access_denied');
      target.searchParams.set('error_description', 'User denied access in MIDAS');
      if (denied.state) target.searchParams.set('state', denied.state);
      target.searchParams.set('iss', issuer);
      return res.json({ redirectTo: target.toString() });
    }

    const approved = await oauthService.approvePendingConsent({
      userId: req.user!.id,
      requestId,
      scopes: Array.isArray(body.scopes) ? body.scopes.map(String) : undefined,
    });

    const target = new URL(approved.redirectUri);
    target.searchParams.set('code', approved.code);
    if (approved.state) target.searchParams.set('state', approved.state);
    target.searchParams.set('iss', issuer);

    res.json({ redirectTo: target.toString() });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not approve authorization' });
  }
});

// 5. Token Exchange & Refresh Token Rotation (application/x-www-form-urlencoded OR JSON)
router.post('/token', oauthIpLimiter, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const grantType = String(body.grant_type || '');

    let basicClientId: string | undefined;
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Basic ')) {
      try {
        const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
        basicClientId = decoded.split(':')[0];
      } catch {}
    }

    const clientId = String(body.client_id || basicClientId || '');

    if (grantType === 'authorization_code') {
      const tokenPayload = await oauthService.exchangeAuthorizationCode({
        code: String(body.code || ''),
        clientId,
        redirectUri: String(body.redirect_uri || ''),
        codeVerifier: String(body.code_verifier || ''),
        resource: body.resource ? String(body.resource) : undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      return res.json(tokenPayload);
    }

    if (grantType === 'refresh_token') {
      const tokenPayload = await oauthService.rotateRefreshToken({
        refreshToken: String(body.refresh_token || ''),
        clientId: clientId || undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      return res.json(tokenPayload);
    }

    return res.status(400).json({ error: 'unsupported_grant_type' });
  } catch (err: any) {
    const msg = String(err?.message || 'invalid_grant');
    const code = msg.includes(':') ? msg.split(':')[0].trim() : 'invalid_grant';
    return res.status(400).json({ error: code, error_description: msg });
  }
});

// 6. RFC 7009 Token Revocation + Dashboard Grant Manager
router.post('/revoke', oauthIpLimiter, async (req: Request, res: Response) => {
  const token = req.body?.token;
  if (typeof token === 'string') {
    await oauthService.revokeByToken(token).catch(() => {});
  }
  res.status(200).json({ success: true });
});

router.get('/grants', requireAuth, async (req: AuthRequest, res: Response) => {
  const grants = await oauthService.listGrantsForUser(req.user!.id);
  res.json(grants);
});

router.delete('/grants/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  await oauthService.revokeGrantForUser(req.user!.id, req.params.id);
  res.json({ success: true });
});

export default router;