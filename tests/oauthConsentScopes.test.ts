import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    mcpOAuthClient: { findUnique: vi.fn(), upsert: vi.fn() },
    mcpOAuthConsentRequest: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    mcpOAuthAuthorizationCode: { create: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

import { OAuthService } from '../server/services/oauth.service';

const client = {
  clientId: 'midas_cl_1',
  clientName: 'Test Client',
  redirectUris: ['https://client.example/cb'],
  tokenEndpointAuthMethod: 'none',
  cimdUrl: null,
  isDynamic: true,
};

function consent(overrides: Record<string, any> = {}) {
  return {
    id: 'consent_row_1',
    requestId: 'midas_ocr_1',
    userId: 'user_1',
    clientId: 'midas_cl_1',
    redirectUri: 'https://client.example/cb',
    codeChallenge: 'challenge_1',
    codeChallengeMethod: 'S256',
    resource: null,
    scopes: ['campaigns:read'],
    state: 'state_1',
    expiresAt: new Date(Date.now() + 60_000),
    consumedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('OAuth consent scopes and server-side pending requests (F11)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.mcpOAuthClient.findUnique.mockResolvedValue(client);
    mocks.prisma.mcpOAuthConsentRequest.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.mcpOAuthAuthorizationCode.create.mockResolvedValue({});
  });

  it('defaults a missing scope to least-privilege read access instead of wildcard', async () => {
    const params = await new OAuthService().validateAuthorizeParams({
      response_type: 'code',
      client_id: 'midas_cl_1',
      redirect_uri: 'https://client.example/cb',
      code_challenge: 'challenge_1',
    });

    expect(params.requestedScopes).toEqual(['campaigns:read']);
    expect(params.requestedScopes).not.toContain('*');
  });

  it('rejects unsupported scopes instead of widening to wildcard', async () => {
    await expect(
      new OAuthService().validateAuthorizeParams({
        response_type: 'code',
        client_id: 'midas_cl_1',
        redirect_uri: 'https://client.example/cb',
        code_challenge: 'challenge_1',
        scope: 'openid bogus',
      })
    ).rejects.toThrow(/invalid_scope/);
  });

  it('stores the validated request and refuses scopes the client never asked for', async () => {
    const svc = new OAuthService();
    mocks.prisma.mcpOAuthConsentRequest.findUnique.mockResolvedValue(consent());

    await expect(
      svc.approvePendingConsent({ userId: 'user_1', requestId: 'midas_ocr_1', scopes: ['leads:write'] })
    ).rejects.toThrow(/invalid_scope/);
    await expect(
      svc.approvePendingConsent({ userId: 'user_1', requestId: 'midas_ocr_1', scopes: ['*'] })
    ).rejects.toThrow(/invalid_scope/);
    expect(mocks.prisma.mcpOAuthConsentRequest.updateMany).not.toHaveBeenCalled();

    const approved = await svc.approvePendingConsent({
      userId: 'user_1',
      requestId: 'midas_ocr_1',
      scopes: ['campaigns:read'],
    });
    expect(approved.redirectUri).toBe('https://client.example/cb');
    expect(approved.state).toBe('state_1');
    expect(mocks.prisma.mcpOAuthAuthorizationCode.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        clientId: 'midas_cl_1',
        redirectUri: 'https://client.example/cb',
        codeChallenge: 'challenge_1',
        scopes: ['campaigns:read'],
      }),
    });
  });

  it('records pending consent with the requested scopes and rejects another user or replay', async () => {
    const svc = new OAuthService();
    mocks.prisma.mcpOAuthConsentRequest.findUnique.mockResolvedValue(consent());

    const requestId = await svc.createPendingConsent({
      userId: 'user_1',
      clientId: 'midas_cl_1',
      redirectUri: 'https://client.example/cb',
      codeChallenge: 'challenge_1',
      requestedScopes: ['campaigns:read'],
      state: 'state_1',
    });
    expect(requestId).toMatch(/^midas_ocr_/);
    expect(mocks.prisma.mcpOAuthConsentRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        requestId,
        userId: 'user_1',
        clientId: 'midas_cl_1',
        redirectUri: 'https://client.example/cb',
        scopes: ['campaigns:read'],
        state: 'state_1',
      }),
    });

    await expect(
      svc.approvePendingConsent({ userId: 'other_user', requestId: 'midas_ocr_1', scopes: ['campaigns:read'] })
    ).rejects.toThrow(/expired or not found/);

    mocks.prisma.mcpOAuthConsentRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      svc.approvePendingConsent({ userId: 'user_1', requestId: 'midas_ocr_1', scopes: ['campaigns:read'] })
    ).rejects.toThrow(/expired or already used/);
  });
});
