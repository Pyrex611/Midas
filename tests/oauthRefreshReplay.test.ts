import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    mcpOAuthGrant: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    mcpOAuthAuthorizationCode: {
      create: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    mcpOAuthClient: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
    },
    user: { findUnique: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import { OAuthService } from '../server/services/oauth.service';

const hash = (value: string) => crypto.createHash('sha256').update(value.trim()).digest('hex');
const now = Date.now();

function baseGrant(overrides: Record<string, any> = {}) {
  return {
    id: 'grant_1',
    userId: '00000000-0000-0000-0000-000000000001',
    clientId: 'midas_cl_1',
    clientName: 'Test Client',
    scopes: ['campaigns:read'],
    resource: 'https://midas.pyrexxai.com/mcp',
    accessTokenPrefix: 'midas_oat_old',
    accessTokenHash: hash('midas_oat_old'),
    refreshTokenPrefix: 'midas_ort_old',
    refreshTokenHash: hash('midas_ort_old'),
    refreshExpiresAt: new Date(now + 24 * 60 * 60 * 1000),
    rotatedRefreshTokenHashes: [] as string[],
    expiresAt: new Date(now + 60 * 60 * 1000),
    revokedAt: null as Date | null,
    lastUsedAt: null,
    createdAt: new Date(now - 60 * 60 * 1000),
    ...overrides,
  };
}

describe('OAuth refresh token hardening (F10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.mcpOAuthGrant.create.mockResolvedValue({});
    mocks.prismaMock.mcpOAuthGrant.update.mockResolvedValue({});
    mocks.prismaMock.mcpOAuthGrant.updateMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.mcpOAuthGrant.findFirst.mockResolvedValue(null);
  });

  it('rejects an expired refresh token without rotating it', async () => {
    const svc = new OAuthService();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue(
      baseGrant({ refreshExpiresAt: new Date(now - 1000) })
    );

    await expect(svc.rotateRefreshToken({ refreshToken: 'midas_ort_old', clientId: 'midas_cl_1' })).rejects.toThrow(
      /refresh_token expired/
    );
    expect(mocks.prismaMock.mcpOAuthGrant.updateMany).not.toHaveBeenCalled();
  });

  it('atomically rotates tokens and records the old refresh hash for replay detection', async () => {
    const svc = new OAuthService();
    const grant = baseGrant();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue(grant);

    const tokens = await svc.rotateRefreshToken({ refreshToken: 'midas_ort_old', clientId: 'midas_cl_1' });

    expect(tokens.access_token).toMatch(/^midas_oat_/);
    expect(tokens.refresh_token).toMatch(/^midas_ort_/);
    expect(mocks.prismaMock.mcpOAuthGrant.updateMany).toHaveBeenCalledWith({
      where: { id: 'grant_1', refreshTokenHash: hash('midas_ort_old'), revokedAt: null },
      data: expect.objectContaining({
        refreshTokenHash: hash(tokens.refresh_token),
        rotatedRefreshTokenHashes: { push: hash('midas_ort_old') },
      }),
    });
    const data = mocks.prismaMock.mcpOAuthGrant.updateMany.mock.calls[0][0].data;
    expect(data.refreshExpiresAt.getTime()).toBeGreaterThan(now + 29 * 24 * 60 * 60 * 1000);
  });

  it('fails closed and revokes the grant when a concurrent rotation loses the atomic claim', async () => {
    const svc = new OAuthService();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue(baseGrant());
    mocks.prismaMock.mcpOAuthGrant.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    await expect(svc.rotateRefreshToken({ refreshToken: 'midas_ort_old' })).rejects.toThrow(/reuse detected/);
    expect(mocks.prismaMock.mcpOAuthGrant.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'grant_1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('detects and revokes a replayed refresh token that was previously rotated away', async () => {
    const svc = new OAuthService();
    const oldHash = hash('midas_ort_old');
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue(null);
    mocks.prismaMock.mcpOAuthGrant.findFirst.mockResolvedValue({ id: 'grant_1' });

    await expect(svc.rotateRefreshToken({ refreshToken: 'midas_ort_old' })).rejects.toThrow(/reuse detected/);
    expect(mocks.prismaMock.mcpOAuthGrant.updateMany).toHaveBeenCalledWith({
      where: { id: 'grant_1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(mocks.prismaMock.mcpOAuthGrant.findFirst).toHaveBeenCalledWith({
      where: { rotatedRefreshTokenHashes: { has: oldHash } },
      select: { id: true },
    });
  });

  it('enforces audience on access tokens when the grant is pinned to a resource', async () => {
    const svc = new OAuthService();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue({
      ...baseGrant(),
      user: { id: 'u_1', email: 'owner@example.com', isAdmin: false },
    });

    await expect(
      svc.verifyAccessToken('midas_oat_old', { resource: 'https://evil.example/mcp' })
    ).resolves.toBeNull();
    await expect(
      svc.verifyAccessToken('midas_oat_old', { resource: 'https://midas.pyrexxai.com/mcp/' })
    ).resolves.toMatchObject({ grantId: 'grant_1', clientName: 'Test Client' });
  });

  it('stamps new grants with a 30-day refresh expiry', async () => {
    const svc = new OAuthService();
    mocks.prismaMock.mcpOAuthClient.findUnique.mockResolvedValue({
      clientId: 'midas_cl_1',
      clientName: 'Test Client',
      redirectUris: ['https://client.example/cb'],
      tokenEndpointAuthMethod: 'none',
    });
    mocks.prismaMock.mcpOAuthAuthorizationCode.findUnique.mockResolvedValue({
      id: 'code_1',
      clientId: 'midas_cl_1',
      userId: '00000000-0000-0000-0000-000000000001',
      redirectUri: 'https://client.example/cb',
      codeChallenge: crypto.createHash('sha256').update('v'.repeat(48)).digest('base64url'),
      resource: 'https://midas.pyrexxai.com/mcp',
      scopes: ['campaigns:read'],
      expiresAt: new Date(now + 60_000),
      consumedAt: null,
    });
    mocks.prismaMock.mcpOAuthAuthorizationCode.updateMany.mockResolvedValue({ count: 1 });

    await svc.exchangeAuthorizationCode({
      code: 'midas_ac_fixture',
      clientId: 'midas_cl_1',
      redirectUri: 'https://client.example/cb',
      codeVerifier: 'v'.repeat(48),
      resource: 'https://midas.pyrexxai.com/mcp',
    });

    const created = mocks.prismaMock.mcpOAuthGrant.create.mock.calls[0][0].data;
    expect(created.refreshExpiresAt).toBeInstanceOf(Date);
    expect(created.refreshExpiresAt.getTime()).toBeGreaterThan(now + 29 * 24 * 60 * 60 * 1000);
  });
});
