import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => {
  const jobs: any[] = [];
  const matches = (row: any, where: any = {}) => {
    if (where.id && row.id !== where.id) return false;
    if (where.OR) {
      return where.OR.some((c: any) => {
        if (c.status && row.status !== c.status) return false;
        if (c.updatedAt?.lt && !(row.updatedAt < c.updatedAt.lt)) return false;
        return true;
      });
    }
    return true;
  };
  const prisma: any = {
    agentJob: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `job_gh_${jobs.length + 1}`, status: 'QUEUED', result: null, error: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        jobs.push(row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: any) => jobs.find((j) => matches(j, where)) || null),
      findMany: vi.fn(async ({ where }: any) => jobs.filter((j) => matches(j, where))),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const rows = jobs.filter((j) => matches(j, where));
        for (const row of rows) Object.assign(row, data, { updatedAt: data.updatedAt || new Date() });
        return { count: rows.length };
      }),
      update: vi.fn(),
    },
  };
  return { jobs, prisma, generateStep: vi.fn(), open: vi.fn(), waits: [] as Promise<any>[] };
});

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/lib/waitUntil', () => ({ safeWaitUntil: (p: Promise<any>) => m.waits.push(p) }));
vi.mock('../server/services/githubApp.service', () => ({
  githubAppService: { generateIntegrationFilesStep: m.generateStep, openIntegrationPullRequest: m.open },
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
    m.jobs.length = 0;
    m.waits.length = 0;
    m.generateStep.mockReset();
    m.open.mockReset();
  });

  it('queues plan generation and records the result through the durable worker', async () => {
    m.generateStep.mockResolvedValue({ done: true, result: { prTitle: 'feat: integrate MIDAS', files: [{ path: 'MidasSignup.tsx' }] } });
    const r = res();
    await startGithubPlanPr(req({ repoFullName: 'acme/site', preset: 'newsletter_modal' }), r);

    expect(r.statusCode).toBe(202);
    expect(r.body).toEqual({ jobId: 'job_gh_1', status: 'QUEUED' });
    expect(m.jobs[0].input).toMatchObject({ kind: 'github_plan_pr', repoFullName: 'acme/site' });

    await Promise.all(m.waits);
    expect(m.generateStep).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', repoFullName: 'acme/site' }),
      null,
      expect.objectContaining({ deadlineAt: expect.any(Number), onCheckpoint: expect.any(Function) })
    );
    expect(m.jobs[0].status).toBe('DONE');
    expect(m.jobs[0].result).toEqual({ prTitle: 'feat: integrate MIDAS', files: [{ path: 'MidasSignup.tsx' }] });
  });

  it('records a failure with the upstream status so the client can react', async () => {
    const err: any = new Error('Chief plan limit reached');
    err.status = 403;
    m.generateStep.mockRejectedValue(err);
    await startGithubPlanPr(req({ repoFullName: 'acme/site' }), res());
    await Promise.all(m.waits);

    expect(m.jobs[0].status).toBe('FAILED');
    expect(m.jobs[0].error).toBe('Chief plan limit reached');
    expect(m.jobs[0].result).toEqual({ errorStatus: 403 });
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
    expect(m.jobs).toHaveLength(0);
  });

  it('serves GitHub job status only for the owning user and GitHub job kinds', async () => {
    m.jobs.push({
      id: 'job_gh_1',
      userId: 'u1',
      status: 'DONE',
      input: { kind: 'github_plan_pr', repoFullName: 'acme/site' },
      result: { files: [] },
      error: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const ok = res();
    await getGithubJob({ params: { id: 'job_gh_1' }, user: { id: 'u1' } } as any, ok, vi.fn());
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toMatchObject({ id: 'job_gh_1', status: 'DONE' });
    expect(m.prisma.agentJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'job_gh_1', userId: 'u1' } }));

    m.jobs.push({
      id: 'job_other',
      userId: 'u1',
      status: 'DONE',
      input: { kind: 'agent_chat' },
      result: { secret: true },
      error: null,
      createdAt: new Date(),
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
    expect(m.jobs).toHaveLength(0);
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
    expect(m.jobs).toHaveLength(0);
  });

  it('rejects malformed repository names before calling GitHub', async () => {
    for (const repoFullName of ['acme', 'acme/site/contents', 'acme/..', 'acme/site?x=1', '../acme/site']) {
      const r = res();
      await startGithubPlanPr(req({ repoFullName }), r);
      expect(r.statusCode).toBe(400);
      expect(r.body.error).toMatch(/owner\/repo/);
    }
    expect(m.jobs).toHaveLength(0);
  });
});
