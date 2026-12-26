import crypto from 'crypto';
import prisma from '../lib/prisma';
import { hashApiKey } from '../lib/apiKeys';
import { safePublicFetch } from '../lib/ssrfGuard';
import { logger } from '../config/logger';

export const SUPPORTED_MCP_SCOPES = [
  '*',
  'campaigns:read',
  'campaigns:write',
  'leads:read',
  'leads:write',
  'town_crier:read',
  'town_crier:write',
  'town_crier:send',
  'events:read',
  'events:write',
  'domains:read',
  'domains:write',
  'knowledge:read',
  'knowledge:write',
  'inbox:read',
  'inbox:write',
  'analytics:read',
  'integrations:read',
  'integrations:write',
] as const;

// Least-privilege scopes for authorization requests that omit `scope`.
const DEFAULT_MCP_SCOPES = ['campaigns:read'] as const;
const ACCESS_TOKEN_TTL_SEC = 3600; // 1 hour
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CONSENT_TTL_MS = 10 * 60 * 1000; // 10 minutes

function normalizeResourceUrl(value?: string | null): string {
  return String(value || '').trim().replace(/\/+$/, '').toLowerCase();
}

export interface ResolvedOAuthClient {
  clientId: string;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: string;
  cimdUrl?: string | null;
  isDynamic: boolean;
}

export function isValidRedirectUriFormat(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function matchesRegisteredRedirectUri(requested: string, registeredList: string[]): boolean {
  let reqUrl: URL;
  try {
    reqUrl = new URL(requested.trim());
  } catch {
    return false;
  }

  for (const reg of registeredList) {
    if (reg === requested.trim()) return true;
    try {
      const regUrl = new URL(reg);
      // RFC 8252 §7.3 loopback redirect URI exception: port may vary dynamically on localhost/127.0.0.1
      const isLoopback =
        reqUrl.protocol === 'http:' &&
        regUrl.protocol === 'http:' &&
        reqUrl.hostname === regUrl.hostname &&
        (reqUrl.hostname === '127.0.0.1' || reqUrl.hostname === 'localhost' || reqUrl.hostname === '[::1]') &&
        reqUrl.pathname === regUrl.pathname;
      if (isLoopback) return true;
    } catch {}
  }

  return false;
}

function normalizeScopes(rawScope?: string | string[] | null, strict = false): string[] {
  const isEmpty =
    rawScope == null ||
    (Array.isArray(rawScope) ? rawScope.length === 0 : !String(rawScope).trim());
  if (isEmpty) {
    // strict (granting): an empty selection must never widen to full access
    if (strict) throw new Error('invalid_scope: select at least one permission');
    return [...DEFAULT_MCP_SCOPES];
  }

  const tokens = (Array.isArray(rawScope)
    ? rawScope.map((s) => String(s).trim())
    : String(rawScope)
        .split(/[\s,]+/)
        .map((s) => s.trim())
  ).filter(Boolean);
  if (tokens.length === 0) {
    if (strict) throw new Error('invalid_scope: select at least one permission');
    return [...DEFAULT_MCP_SCOPES];
  }

  const unsupported = tokens.find((s) => !(SUPPORTED_MCP_SCOPES as readonly string[]).includes(s));
  if (unsupported) throw new Error(`invalid_scope: unsupported scope "${unsupported}"`);
  return Array.from(new Set<string>(tokens));
}

export class OAuthService {
  public async resolveClient(clientId: string): Promise<ResolvedOAuthClient> {
    const cleanId = (clientId || '').trim();
    if (!cleanId) throw new Error('client_id is required');

    // 1. CIMD (Client ID Metadata Document — 2026-07-28 MCP Standard)
    if (cleanId.startsWith('https://')) {
      let cimdUrl: URL;
      try {
        cimdUrl = new URL(cleanId);
      } catch {
        throw new Error('Invalid HTTPS CIMD client_id URL');
      }

      const res = await safePublicFetch(cimdUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        allowRedirects: false,
        timeoutMs: 5_000,
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch CIMD client metadata (HTTP ${res.status})`);
      }

      const meta = await res.json().catch(() => null);
      if (!meta || typeof meta !== 'object') {
        throw new Error('CIMD endpoint did not return valid JSON');
      }
      if (meta.client_id !== cleanId) {
        throw new Error('CIMD metadata client_id mismatch');
      }
      if (!Array.isArray(meta.redirect_uris) || meta.redirect_uris.length === 0) {
        throw new Error('CIMD metadata missing redirect_uris');
      }

      const validRedirects = meta.redirect_uris.map(String).filter(isValidRedirectUriFormat).slice(0, 20);
      if (validRedirects.length === 0) {
        throw new Error('CIMD metadata contains no valid HTTPS or localhost redirect_uris');
      }

      const clientName = String(meta.client_name || cimdUrl.hostname).slice(0, 120);
      const tokenMethod = String(meta.token_endpoint_auth_method || 'none');

      await prisma.mcpOAuthClient.upsert({
        where: { clientId: cleanId },
        update: { clientName, redirectUris: validRedirects, tokenEndpointAuthMethod: tokenMethod },
        create: {
          clientId: cleanId,
          clientName,
          redirectUris: validRedirects,
          tokenEndpointAuthMethod: tokenMethod,
          cimdUrl: cleanId,
          isDynamic: true,
        },
      });

      return {
        clientId: cleanId,
        clientName,
        redirectUris: validRedirects,
        tokenEndpointAuthMethod: tokenMethod,
        cimdUrl: cleanId,
        isDynamic: true,
      };
    }

    // 2. Dynamic / Registered Client Lookup
    const stored = await prisma.mcpOAuthClient.findUnique({ where: { clientId: cleanId } });
    if (!stored) {
      throw new Error('Unknown OAuth client_id. Register via /api/oauth/register or supply a valid HTTPS CIMD URL.');
    }

    return {
      clientId: stored.clientId,
      clientName: stored.clientName,
      redirectUris: stored.redirectUris,
      tokenEndpointAuthMethod: stored.tokenEndpointAuthMethod,
      cimdUrl: stored.cimdUrl,
      isDynamic: stored.isDynamic,
    };
  }

  public async registerDynamicClient(input: {
    client_name?: string;
    redirect_uris?: string[];
    token_endpoint_auth_method?: string;
  }) {
    const rawUris = Array.isArray(input.redirect_uris) ? input.redirect_uris.map(String) : [];
    const validRedirects = rawUris.filter(isValidRedirectUriFormat).slice(0, 20);

    if (validRedirects.length === 0) {
      throw new Error('At least one valid HTTPS or localhost redirect_uri is required for registration');
    }

    const clientId = `midas_cl_${crypto.randomBytes(16).toString('hex')}`;
    const clientName = String(input.client_name || 'Connected AI Client').trim().slice(0, 120) || 'Connected AI Client';
    const tokenEndpointAuthMethod = 'none';

    const created = await prisma.mcpOAuthClient.create({
      data: {
        clientId,
        clientName,
        redirectUris: validRedirects,
        tokenEndpointAuthMethod,
        isDynamic: true,
      },
    });

    return {
      client_id: created.clientId,
      client_name: created.clientName,
      redirect_uris: created.redirectUris,
      token_endpoint_auth_method: created.tokenEndpointAuthMethod,
      client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
    };
  }

  public async validateAuthorizeParams(params: {
    response_type?: string;
    client_id?: string;
    redirect_uri?: string;
    code_challenge?: string;
    code_challenge_method?: string;
    scope?: string;
    resource?: string;
    state?: string;
  }) {
    if (params.response_type !== 'code') {
      throw new Error('Unsupported response_type: only "code" is supported');
    }
    if (!params.code_challenge || (params.code_challenge_method || 'S256') !== 'S256') {
      throw new Error('PKCE with code_challenge_method=S256 is strictly required');
    }
    if (!params.redirect_uri) {
      throw new Error('redirect_uri is required');
    }

    const client = await this.resolveClient(params.client_id || '');
    if (!matchesRegisteredRedirectUri(params.redirect_uri, client.redirectUris)) {
      throw new Error('redirect_uri does not match registered client redirect_uris');
    }

    const requestedScopes = normalizeScopes(params.scope);
    let redirectHost = '';
    try { redirectHost = new URL(params.redirect_uri).host; } catch {}

    return {
      client,
      redirectUri: params.redirect_uri.trim(),
      redirectHost,
      codeChallenge: params.code_challenge.trim(),
      requestedScopes,
      resource: params.resource?.trim() || null,
      state: params.state || null,
    };
  }

  public async createPendingConsent(input: {
    userId: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    resource?: string | null;
    requestedScopes: string[];
    state?: string | null;
  }): Promise<string> {
    const requestId = `midas_ocr_${crypto.randomBytes(24).toString('hex')}`;
    await prisma.mcpOAuthConsentRequest.create({
      data: {
        requestId,
        userId: input.userId,
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        codeChallenge: input.codeChallenge,
        codeChallengeMethod: 'S256',
        resource: input.resource || null,
        scopes: normalizeScopes(input.requestedScopes, true),
        state: input.state || null,
        expiresAt: new Date(Date.now() + CONSENT_TTL_MS),
      },
    });
    return requestId;
  }

  private async loadPendingConsent(userId: string, requestId: string) {
    if (!requestId) throw new Error('invalid_request: consent request is required');
    const consent = await prisma.mcpOAuthConsentRequest.findUnique({ where: { requestId } });
    if (!consent || consent.userId !== userId || consent.consumedAt || consent.expiresAt <= new Date()) {
      throw new Error('invalid_request: authorization request expired or not found');
    }
    return consent;
  }

  public async denyPendingConsent(userId: string, requestId: string) {
    const consent = await this.loadPendingConsent(userId, requestId);
    await prisma.mcpOAuthConsentRequest.updateMany({
      where: { id: consent.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    return { redirectUri: consent.redirectUri, state: consent.state };
  }

  public async approvePendingConsent(input: { userId: string; requestId: string; scopes?: string[] }) {
    const consent = await this.loadPendingConsent(input.userId, input.requestId);
    const approvedScopes = normalizeScopes(input.scopes, true);
    const allowed = consent.scopes.includes('*') || approvedScopes.every((s) => consent.scopes.includes(s));
    if (!allowed) throw new Error('invalid_scope: requested scope was not part of the authorization request');

    const consumed = await prisma.mcpOAuthConsentRequest.updateMany({
      where: { id: consent.id, userId: input.userId, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw new Error('invalid_request: authorization request expired or already used');

    const code = await this.issueAuthorizationCode({
      userId: input.userId,
      clientId: consent.clientId,
      redirectUri: consent.redirectUri,
      codeChallenge: consent.codeChallenge,
      scopes: approvedScopes,
      resource: consent.resource,
    });
    return { code, redirectUri: consent.redirectUri, state: consent.state };
  }

  public async issueAuthorizationCode(input: {
    userId: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    scopes: string[];
    resource?: string | null;
  }): Promise<string> {
    const scopes = normalizeScopes(input.scopes, true); // reject before any lookup
    const validated = await this.validateAuthorizeParams({
      response_type: 'code',
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
      resource: input.resource || undefined,
    });

    const rawCode = `midas_ac_${crypto.randomBytes(24).toString('hex')}`;
    const codeHash = hashApiKey(rawCode);

    await prisma.mcpOAuthAuthorizationCode.create({
      data: {
        codeHash,
        clientId: validated.client.clientId,
        userId: input.userId,
        redirectUri: validated.redirectUri,
        codeChallenge: validated.codeChallenge,
        codeChallengeMethod: 'S256',
        resource: validated.resource,
        scopes,
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    });

    return rawCode;
  }

  private verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
    if (!codeVerifier || codeVerifier.length < 43 || codeVerifier.length > 128) return false;
    const computed = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(expectedChallenge, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  public async exchangeAuthorizationCode(input: {
    code: string;
    clientId: string;
    redirectUri: string;
    codeVerifier: string;
    resource?: string;
  }) {
    const codeHash = hashApiKey(input.code || '');
    const record = await prisma.mcpOAuthAuthorizationCode.findUnique({ where: { codeHash } });

    if (!record || record.consumedAt || record.expiresAt <= new Date()) {
      throw new Error('invalid_grant: authorization code is invalid or expired');
    }
    if (record.clientId !== (input.clientId || '').trim()) {
      throw new Error('invalid_grant: client_id mismatch');
    }
    if (record.redirectUri !== (input.redirectUri || '').trim()) {
      throw new Error('invalid_grant: redirect_uri mismatch');
    }
    if (record.resource && input.resource && record.resource !== input.resource.trim()) {
      throw new Error('invalid_target: resource indicator mismatch');
    }
    if (!this.verifyPkceS256(input.codeVerifier || '', record.codeChallenge)) {
      throw new Error('invalid_grant: PKCE code_verifier verification failed');
    }

    // Atomic single-use mark preventing parallel replay
    const claimed = await prisma.mcpOAuthAuthorizationCode.updateMany({
      where: { id: record.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new Error('invalid_grant: authorization code already consumed');
    }

    const client = await prisma.mcpOAuthClient.findUnique({ where: { clientId: record.clientId } });

    const accessToken = `midas_oat_${crypto.randomBytes(32).toString('hex')}`;
    const refreshToken = `midas_ort_${crypto.randomBytes(32).toString('hex')}`;

    await prisma.mcpOAuthGrant.create({
      data: {
        userId: record.userId,
        clientId: record.clientId,
        clientName: client?.clientName || record.clientId,
        scopes: record.scopes,
        resource: record.resource,
        accessTokenPrefix: accessToken.slice(0, 18),
        accessTokenHash: hashApiKey(accessToken),
        refreshTokenPrefix: refreshToken.slice(0, 18),
        refreshTokenHash: hashApiKey(refreshToken),
        refreshExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        expiresAt: new Date(Date.now() + ACCESS_TOKEN_TTL_SEC * 1000),
      },
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: refreshToken,
      scope: record.scopes.join(' '),
    };
  }

  private async detectRefreshReplay(refreshTokenHash: string): Promise<void> {
    const replayed = await prisma.mcpOAuthGrant.findFirst({
      where: { rotatedRefreshTokenHashes: { has: refreshTokenHash } },
      select: { id: true },
    });
    if (replayed) {
      await prisma.mcpOAuthGrant.updateMany({
        where: { id: replayed.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new Error('invalid_grant: refresh_token reuse detected; grant revoked');
    }
  }

  public async rotateRefreshToken(input: { refreshToken: string; clientId?: string }) {
    const rHash = hashApiKey(input.refreshToken || '');
    const grant = await prisma.mcpOAuthGrant.findUnique({ where: { refreshTokenHash: rHash } });

    if (!grant || grant.revokedAt) {
      if (!grant) await this.detectRefreshReplay(rHash);
      throw new Error('invalid_grant: refresh_token is invalid or revoked');
    }
    if (input.clientId && grant.clientId !== input.clientId.trim()) {
      throw new Error('invalid_grant: client_id mismatch on refresh');
    }

    const now = new Date();
    const effectiveRefreshExpiry =
      grant.refreshExpiresAt ??
      (grant.createdAt ? new Date(grant.createdAt.getTime() + REFRESH_TOKEN_TTL_MS) : null);
    if (!effectiveRefreshExpiry || effectiveRefreshExpiry <= now) {
      throw new Error('invalid_grant: refresh_token expired');
    }

    const newAccessToken = `midas_oat_${crypto.randomBytes(32).toString('hex')}`;
    const newRefreshToken = `midas_ort_${crypto.randomBytes(32).toString('hex')}`;

    // Atomic rotation: only one concurrent caller can consume the current refresh token.
    const rotated = await prisma.mcpOAuthGrant.updateMany({
      where: { id: grant.id, refreshTokenHash: rHash, revokedAt: null },
      data: {
        accessTokenPrefix: newAccessToken.slice(0, 18),
        accessTokenHash: hashApiKey(newAccessToken),
        refreshTokenPrefix: newRefreshToken.slice(0, 18),
        refreshTokenHash: hashApiKey(newRefreshToken),
        rotatedRefreshTokenHashes: { push: rHash },
        expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_SEC * 1000),
        refreshExpiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
        lastUsedAt: now,
      },
    });

    if (rotated.count === 0) {
      await prisma.mcpOAuthGrant.updateMany({
        where: { id: grant.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new Error('invalid_grant: refresh_token reuse detected; grant revoked');
    }

    return {
      access_token: newAccessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SEC,
      refresh_token: newRefreshToken,
      scope: grant.scopes.join(' '),
    };
  }

  public async verifyAccessToken(rawToken: string, options?: { resource?: string }) {
    const tokenHash = hashApiKey(rawToken.trim());
    const grant = await prisma.mcpOAuthGrant.findUnique({
      where: { accessTokenHash: tokenHash },
      include: { user: { select: { id: true, email: true, isAdmin: true } } },
    });

    if (!grant || grant.revokedAt || grant.expiresAt <= new Date() || !grant.user) {
      return null;
    }

    if (options?.resource && grant.resource) {
      if (normalizeResourceUrl(grant.resource) !== normalizeResourceUrl(options.resource)) {
        return null;
      }
    }

    prisma.mcpOAuthGrant
      .update({ where: { id: grant.id }, data: { lastUsedAt: new Date() } })
      .catch((err) => logger.warn({ err: err?.message }, '[OAUTH] Failed to update lastUsedAt'));

    return {
      grantId: grant.id,
      user: grant.user,
      scopes: grant.scopes || ['*'],
      clientName: grant.clientName,
    };
  }

  public async revokeByToken(rawToken: string) {
    if (!rawToken) return;
    const tokenHash = hashApiKey(rawToken.trim());
    await prisma.mcpOAuthGrant.updateMany({
      where: {
        OR: [{ accessTokenHash: tokenHash }, { refreshTokenHash: tokenHash }],
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  public async listGrantsForUser(userId: string) {
    return prisma.mcpOAuthGrant.findMany({
      where: { userId, revokedAt: null },
      select: {
        id: true,
        clientId: true,
        clientName: true,
        scopes: true,
        resource: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async revokeGrantForUser(userId: string, grantId: string) {
    await prisma.mcpOAuthGrant.updateMany({
      where: { id: grantId, userId },
      data: { revokedAt: new Date() },
    });
  }
}

export const oauthService = new OAuthService();