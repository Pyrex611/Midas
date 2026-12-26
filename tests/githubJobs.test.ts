import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  findFirst: vi.fn(),
  generate: vi.fn(),
  open: vi.fn(),
  waits: [] as Promise<any>[],
}));

vi.mock('../server/lib/prisma', () => ({ default: { agentJob: { create: m.create, update: m.update, findFirst: m.findFirst } } }));
vi.mock('../server/lib/waitUntil', () => ({ safeWaitUntil: (p: Promise<any>) => m.waits.push(p) }));
vi.mock('../server/services/githubApp.service', () => ({
  githubAppService: { generateIntegrationFiles: m.generate, openIntegrationPullRequest: m.open },
}));

import { getGithubJob, startGithubPlanPr, startGithubOpenPr } from '../server/controllers/github.controller';

const res = () => {
  const r: any = { statusCode: 200 };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  return r;
};
const req = (body: any = {}) => ({ body, params: {}, user: { id: 'u1', email: 'u@x.io' } }) as any;

describe('GitHub integration jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.waits.length = 0;
    m.create.mockResolvedValue({ id: 'job_gh_1' });
    m.update.mockResolvedValue({});
  });

  it('queues plan generation and records the result', async () => {
    m.generate.mockResolvedValue({ prTitle: 'feat: integrate MIDAS', files: [{ path: 'MidasSignup.tsx' }] });
    const r = res();
    await startGithubPlanPr(req({ repoFullName: 'acme/site', preset: 'newsletter_modal' }), r);

    expect(r.statusCode).toBe(202);
    expect(r.body).toEqual({ jobId: 'job_gh_1', status: 'QUEUED' });
    expect(m.create.mock.calls[0][0].data.input).toMatchObject({ kind: 'github_plan_pr', repoFullName: 'acme/site' });

    await Promise.all(m.waits);
    expect(m.generate).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', repoFullName: 'acme/site' }));
    expect(m.update).toHaveBeenLastCalledWith({
      where: { id: 'job_gh_1' },
      data: { status: 'DONE', result: { prTitle: 'feat: integrate MIDAS', files: [{ path: 'MidasSignup.tsx' }] } },
    });
  });

  it('records a failure with the upstream status so the client can react', async () => {
    const err: any = new Error('Chief plan limit reached');
    err.status = 403;
    m.generate.mockRejectedValue(err);
    await startGithubPlanPr(req({ repoFullName: 'acme/site' }), res());
    await Promise.all(m.waits);

    expect(m.update).toHaveBeenLastCalledWith({
      where: { id: 'job_gh_1' },
      data: { status: 'FAILED', error: 'Chief plan limit reached', result: { errorStatus: 403 } },
    });
  });

  it('queues PR opening with the planned files', async () => {
    m.open.mockResolvedValue({ prNumber: 12, url: 'https://github.com/acme/site/pull/12' });
    const files = [{ path: 'MidasSignup.tsx', content: 'export default () => null;' }];
    const r = res();
    await startGithubOpenPr(
      req({ repoFullName: 'acme/site', preset: 'blog_with_newsletter', planToken: 'signed-plan', prTitle: 'feat: integrate', files }),
      r
    );
    await Promise.all(m.waits);

    expect(r.statusCode).toBe(202);
    expect(m.open).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        repoFullName: 'acme/site',
        preset: 'blog_with_newsletter',
        planToken: 'signed-plan',
        files,
      })
    );
  });

  it('requires a signed plan token before queuing a pull request', async () => {
    const r = res();
    await startGithubOpenPr(
      req({ repoFullName: 'acme/site', preset: 'newsletter_modal', files: [{ path: 'MidasSignup.tsx', code: 'export default () => null;' }] }),
      r
    );
    expect(r.statusCode).toBe(400);
    expect(r.body.error).toMatch(/plan token/i);
    expect(m.create).not.toHaveBeenCalled();
  });

  it('serves GitHub job status only for the owning user and GitHub job kinds', async () => {
    m.findFirst.mockResolvedValueOnce({
      id: 'job_gh_1',
      status: 'DONE',
      input: { kind: 'github_plan_pr', repoFullName: 'acme/site' },
      result: { files: [] },
      error: null,
      updatedAt: new Date(),
    });
    const ok = res();
    await getGithubJob({ params: { id: 'job_gh_1' }, user: { id: 'u1' } } as any, ok, vi.fn());
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toMatchObject({ id: 'job_gh_1', status: 'DONE' });
    expect(m.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'job_gh_1', userId: 'u1' } }));

    m.findFirst.mockResolvedValueOnce({
      id: 'job_other',
      status: 'DONE',
      input: { kind: 'agent_chat' },
      result: { secret: true },
      error: null,
      updatedAt: new Date(),
    });
    const hidden = res();
    await getGithubJob({ params: { id: 'job_other' }, user: { id: 'u1' } } as any, hidden, vi.fn());
    expect(hidden.statusCode).toBe(404);
  });

  it('rejects unknown integration presets before queuing', async () => {
    const badPlan = res();
    await startGithubPlanPr(req({ repoFullName: 'acme/site', preset: 'everything' }), badPlan);
    expect(badPlan.statusCode).toBe(400);
    expect(badPlan.body.error).toMatch(/preset/i);

    const badOpen = res();
    await startGithubOpenPr(req({ repoFullName: 'acme/site', preset: 'everything', files: [] }), badOpen);
    expect(badOpen.statusCode).toBe(400);
    expect(badOpen.body.error).toMatch(/preset/i);
    expect(m.create).not.toHaveBeenCalled();
  });

  it('validates required input before creating a job', async () => {
    const badPlan = res();
    await startGithubPlanPr(req({}), badPlan);
    expect(badPlan.statusCode).toBe(400);
    expect(badPlan.body.error).toMatch(/repoFullName/);

    const badOpen = res();
    await startGithubOpenPr(req({ repoFullName: 'acme/site' }), badOpen);
    expect(badOpen.statusCode).toBe(400);
    expect(badOpen.body.error).toMatch(/files/);
    expect(m.create).not.toHaveBeenCalled();
  });

  it('rejects malformed repository names before calling GitHub', async () => {
    for (const repoFullName of ['acme', 'acme/site/contents', 'acme/..', 'acme/site?x=1', '../acme/site']) {
      const r = res();
      await startGithubPlanPr(req({ repoFullName }), r);
      expect(r.statusCode).toBe(400);
      expect(r.body.error).toMatch(/owner\/repo/);
    }
    expect(m.create).not.toHaveBeenCalled();
  });
});
