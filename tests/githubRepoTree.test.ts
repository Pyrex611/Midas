import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../server/lib/prisma', () => ({ default: { gitHubConnection: { findUnique: vi.fn() } } }));

import { githubAppService } from '../server/services/githubApp.service';

describe('GitHub repository tree preview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(githubAppService as any, 'resolveTokenForUser').mockResolvedValue({
      token: 'ghp_test',
      connection: { authType: 'PERSONAL_TOKEN' },
    });
    vi.spyOn(githubAppService as any, 'ghFetch').mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/founder/site') return { default_branch: 'main' };
      if (path === '/repos/founder/site/git/trees/main?recursive=1') {
        return {
          truncated: false,
          tree: [
            { type: 'blob', path: 'package.json', size: 120 },
            { type: 'tree', path: 'app' },
            { type: 'blob', path: 'app/page.tsx', size: 340 },
          ],
        };
      }
      throw new Error(`Unexpected GitHub path ${path}`);
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('returns a bounded file list and default branch for a valid repository', async () => {
    const tree = await githubAppService.getRepoTree('u1', 'founder/site');
    expect(tree).toEqual({
      repoFullName: 'founder/site',
      defaultBranch: 'main',
      totalFiles: 2,
      truncated: false,
      entries: [
        { path: 'package.json', size: 120 },
        { path: 'app/page.tsx', size: 340 },
      ],
    });
  });

  it('rejects repository names that are not owner/repo', async () => {
    await expect(githubAppService.getRepoTree('u1', 'not a repo')).rejects.toThrow(/owner\/repo/);
  });
});
