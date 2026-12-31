import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  gitHubConnection: { findUnique: vi.fn() },
  agentJob: { findMany: vi.fn() },
}));
vi.mock('../server/lib/prisma', () => ({ default: prismaMock }));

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

describe('Recent GitHub integration jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters to GitHub jobs and surfaces the last error', async () => {
    prismaMock.agentJob.findMany.mockResolvedValue([
      { id: 'j3', status: 'FAILED', input: { kind: 'github_plan_pr', repoFullName: 'Pyrex611/Midas-web', preset: 'blog' }, result: null, error: 'GitHub not connected', createdAt: new Date('2026-12-30T10:00:00Z'), updatedAt: new Date() },
      { id: 'j2', status: 'DONE', input: { kind: 'github_open_pr', repoFullName: 'founder/site', preset: 'blog' }, result: { prNumber: 9, prUrl: 'https://github.com/founder/site/pull/9' }, error: null, createdAt: new Date('2026-12-29T10:00:00Z'), updatedAt: new Date() },
      { id: 'j1', status: 'DONE', input: { kind: 'agent_chat' }, result: {}, error: null, createdAt: new Date('2026-12-28T10:00:00Z'), updatedAt: new Date() },
    ]);

    const jobs = await githubAppService.listRecentJobs('u1', 5);
    expect(jobs.map((job: any) => job.id)).toEqual(['j3', 'j2']);
    expect(jobs[0]).toMatchObject({
      kind: 'github_plan_pr',
      status: 'FAILED',
      repoFullName: 'Pyrex611/Midas-web',
      preset: 'blog',
      error: 'GitHub not connected',
    });
    expect(jobs[1]).toMatchObject({ kind: 'github_open_pr', prNumber: 9, prUrl: 'https://github.com/founder/site/pull/9' });
  });
});
