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
      if (path === '/repos/founder/site/pulls/7') {
        return {
          state: 'open',
          draft: false,
          merged: false,
          mergeable_state: 'clean',
          html_url: 'https://github.com/founder/site/pull/7',
          head: { sha: 'sha123' },
        };
      }
      if (path === '/repos/founder/site/commits/sha123/check-runs?per_page=50') {
        return {
          check_runs: [
            { name: 'build', status: 'completed', conclusion: 'success', html_url: 'https://github.com/founder/site/actions/1' },
            { name: 'e2e', status: 'in_progress', conclusion: null, html_url: null },
            { name: 'lint', status: 'completed', conclusion: 'failure', html_url: null },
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

  it('summarises pull request state and check-run results', async () => {
    const status = await githubAppService.getPullRequestStatus('u1', 'founder/site', '7');
    expect(status).toMatchObject({
      repoFullName: 'founder/site',
      prNumber: 7,
      state: 'open',
      merged: false,
      draft: false,
      mergeableState: 'clean',
      headSha: 'sha123',
      summary: { total: 3, passed: 1, failed: 1, pending: 1 },
    });
    expect(status.checks[0]).toMatchObject({ name: 'build', conclusion: 'success' });
  });

  it('rejects a non-numeric pull request number', async () => {
    await expect(githubAppService.getPullRequestStatus('u1', 'founder/site', 'abc')).rejects.toThrow(/pullNumber/);
  });
});
