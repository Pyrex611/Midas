import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { githubAppService } from '../server/services/githubApp.service';
import { planGuardService } from '../server/services/billing/planGuard.service';

const mocks = vi.hoisted(() => ({
  prisma: {
    gitHubConnection: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

const savedKey = process.env.ENCRYPTION_KEY;

describe('GitHub connection hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    vi.spyOn(planGuardService, 'assertIntegrationPresetAccess').mockResolvedValue(undefined as any);
    vi.spyOn(planGuardService, 'getOrInitSubscription').mockResolvedValue({
      subscription: { plan: 'CHIEF', status: 'ACTIVE' } as any,
      config: { allowedIntegrationPresets: ['newsletter_modal', 'blog_with_newsletter', 'custom'], tier: 'CHIEF' } as any,
      isAdmin: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = savedKey;
  });

  it('rejects malformed selected repositories before calling GitHub', async () => {
    const ghFetch = vi.spyOn(githubAppService as any, 'ghFetch');
    await expect(githubAppService.connectWithPat('u1', 'ghp_token', '../evil')).rejects.toThrow(/owner\/repo/);
    await expect(githubAppService.connectWithPat('u1', 'ghp_token', 'not-a-repo')).rejects.toThrow(/owner\/repo/);
    expect(ghFetch).not.toHaveBeenCalled();
  });

  it('normalizes a valid selected repository and verifies its default branch', async () => {
    const ghFetch = vi.spyOn(githubAppService as any, 'ghFetch').mockImplementation(async (_token: string, path: string) => {
      if (path === '/user') return { login: 'acme' };
      if (path === '/repos/acme/site') return { default_branch: 'main' };
      throw new Error(`Unexpected GitHub path ${path}`);
    });
    mocks.prisma.gitHubConnection.upsert.mockImplementation(async ({ create }: any) => create);

    const result = await githubAppService.connectWithPat('u1', ' ghp_token ', ' acme/site ');
    expect(result).toMatchObject({ connected: true, accountLogin: 'acme', selectedRepo: 'acme/site', defaultBranch: 'main' });
    expect(ghFetch).toHaveBeenCalledWith('ghp_token', '/repos/acme/site');
    expect(mocks.prisma.gitHubConnection.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1' },
        create: expect.objectContaining({ selectedRepo: 'acme/site', defaultBranch: 'main', authType: 'PERSONAL_TOKEN' }),
      })
    );
  });

  it('preserves GitHub HTTP status on API errors so jobs can report 403/404/409 accurately', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Resource not accessible by integration' }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
    );
    await expect((githubAppService as any).ghFetch('token', '/repos/acme/site')).rejects.toMatchObject({
      message: 'Resource not accessible by integration',
      status: 403,
    });
    vi.unstubAllGlobals();
  });

  it('verifies app installations against repository access rather than only exchanging a token', async () => {
    mocks.prisma.gitHubConnection.findUnique.mockResolvedValue({
      id: 'conn1',
      authType: 'APP_INSTALLATION',
      installationId: '123',
      accountLogin: 'acme',
      selectedRepo: 'acme/site',
      defaultBranch: 'main',
      updatedAt: new Date(),
    });
    vi.spyOn(githubAppService as any, 'resolveTokenForUser').mockResolvedValue({
      token: 'ghs_install',
      connection: { authType: 'APP_INSTALLATION' },
    });
    const ghFetch = vi.spyOn(githubAppService as any, 'ghFetch').mockResolvedValue({ repositories: [] });

    const status = await githubAppService.getStatus('u1', true);
    expect(ghFetch).toHaveBeenCalledWith('ghs_install', '/installation/repositories?per_page=1');
    expect(status).toMatchObject({ connected: true, tokenStatus: 'valid' });
  });
});
