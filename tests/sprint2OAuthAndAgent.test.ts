import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    mcpOAuthClient: {
      findUnique: vi.fn(),
      create: vi.fn(),
      upsert: vi.fn(),
    },
    mcpOAuthAuthorizationCode: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    mcpOAuthGrant: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      findMany: vi.fn(),
    },
    user: { findUnique: vi.fn() },
  },
  safePublicFetchMock: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));
vi.mock('../server/lib/ssrfGuard', () => ({
  safePublicFetch: mocks.safePublicFetchMock,
}));

import { OAuthService, matchesRegisteredRedirectUri } from '../server/services/oauth.service';

describe('Sprint 2: Multi-Agent OAuth 2.1 + CIMD + DCR + PKCE S256', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.mcpOAuthAuthorizationCode.create.mockResolvedValue({});
    mocks.prismaMock.mcpOAuthGrant.create.mockResolvedValue({});
    mocks.prismaMock.mcpOAuthGrant.update.mockResolvedValue({});
  });

  it('registers dynamic clients and matches loopback RFC 8252 ephemeral ports', async () => {
    mocks.prismaMock.mcpOAuthClient.create.mockImplementation(async ({ data }: any) => ({
      ...data,
      createdAt: new Date(),
    }));

    const svc = new OAuthService();
    const client = await svc.registerDynamicClient({
      client_name: 'Gemini CLI',
      redirect_uris: ['http://127.0.0.1/callback'],
    });

    expect(client.client_id.startsWith('midas_cl_')).toBe(true);
    expect(matchesRegisteredRedirectUri('http://127.0.0.1:54321/callback', client.redirect_uris)).toBe(true);
    expect(matchesRegisteredRedirectUri('https://evil.com/callback', client.redirect_uris)).toBe(false);
  });

  it('resolves HTTPS CIMD metadata documents safely and issues/exchanges PKCE S256 codes', async () => {
    const cimdUrl = 'https://claude.ai/oauth/client-metadata.json';
    mocks.safePublicFetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        client_id: cimdUrl,
        client_name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
        token_endpoint_auth_method: 'none',
      }),
    });
    mocks.prismaMock.mcpOAuthClient.upsert.mockResolvedValue({});
    mocks.prismaMock.mcpOAuthClient.findUnique.mockResolvedValue({
      clientId: cimdUrl,
      clientName: 'Claude',
      redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
      tokenEndpointAuthMethod: 'none',
    });

    const svc = new OAuthService();
    const verifier = 'v'.repeat(48);
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

    const rawCode = await svc.issueAuthorizationCode({
      userId: '00000000-0000-0000-0000-000000000001',
      clientId: cimdUrl,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeChallenge: challenge,
      scopes: ['campaigns:read', 'town_crier:write'],
      resource: 'https://midas.pyrexxai.com/mcp',
    });

    expect(rawCode.startsWith('midas_ac_')).toBe(true);

    const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
    mocks.prismaMock.mcpOAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code_1',
      codeHash,
      clientId: cimdUrl,
      userId: '00000000-0000-0000-0000-000000000001',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      resource: 'https://midas.pyrexxai.com/mcp',
      scopes: ['campaigns:read', 'town_crier:write'],
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });
    mocks.prismaMock.mcpOAuthAuthorizationCode.updateMany.mockResolvedValue({ count: 1 });

    const tokens = await svc.exchangeAuthorizationCode({
      code: rawCode,
      clientId: cimdUrl,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeVerifier: verifier,
      resource: 'https://midas.pyrexxai.com/mcp',
    });

    expect(tokens.access_token.startsWith('midas_oat_')).toBe(true);
    expect(tokens.refresh_token.startsWith('midas_ort_')).toBe(true);
    expect(tokens.scope).toBe('campaigns:read town_crier:write');
  });

  it('rejects PKCE mismatch during token exchange', async () => {
    const svc = new OAuthService();
    const challenge = crypto.createHash('sha256').update('correct-verifier-'.repeat(3)).digest('base64url');
    mocks.prismaMock.mcpOAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code_2',
      clientId: 'midas_cl_abc',
      userId: '00000000-0000-0000-0000-000000000001',
      redirectUri: 'http://127.0.0.1:8888/cb',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      resource: null,
      scopes: ['*'],
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
    });

    await expect(
      svc.exchangeAuthorizationCode({
        code: 'midas_ac_any',
        clientId: 'midas_cl_abc',
        redirectUri: 'http://127.0.0.1:8888/cb',
        codeVerifier: 'wrong-verifier-'.repeat(4),
      })
    ).rejects.toThrow(/PKCE code_verifier verification failed/);
  });
});