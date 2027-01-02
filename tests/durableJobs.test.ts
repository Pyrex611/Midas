import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
  const jobs: any[] = [];
  let seq = 0;
  const matches = (row: any, where: any = {}) => {
    if (where.id && row.id !== where.id) return false;
    if (where.status && typeof where.status === 'string' && row.status !== where.status) return false;
    if (where.OR) {
      const ok = where.OR.some((cond: any) => {
        if (cond.status && row.status !== cond.status) return false;
        if (cond.updatedAt?.lt && !(row.updatedAt < cond.updatedAt.lt)) return false;
        return true;
      });
      if (!ok) return false;
    }
    return true;
  };
  const prisma: any = {
    agentJob: {
      create: async ({ data }: any) => {
        const row = { id: `job_${++seq}`, status: 'QUEUED', result: null, error: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        jobs.push(row);
        return row;
      },
      findFirst: async ({ where }: any) => jobs.find((j) => matches(j, where)) || null,
      findMany: async ({ where }: any) => jobs.filter((j) => matches(j, where)),
      updateMany: async ({ where, data }: any) => {
        const rows = jobs.filter((j) => matches(j, where));
        for (const row of rows) Object.assign(row, data, { updatedAt: data.updatedAt || new Date() });
        return { count: rows.length };
      },
    },
  };
  return { jobs, prisma, step: vi.fn(), openPr: vi.fn() };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/githubApp.service', () => ({
  githubAppService: { generateIntegrationFilesStep: mocks.step, openIntegrationPullRequest: mocks.openPr },
}));

import { processDueAgentJobs, runAgentJobTick, isDurableGithubJob } from '../server/lib/agentJobWorker';

beforeEach(() => {
  mocks.jobs.length = 0;
  mocks.step.mockReset();
  mocks.openPr.mockReset();
});

describe('durable agent job worker', () => {
  it('checkpoints a plan job, requeues it, and resumes from the checkpoint on the next tick', async () => {
    const job = await mocks.prisma.agentJob.create({
      data: { userId: 'u1', input: { kind: 'github_plan_pr', repoFullName: 'acme/site', preset: 'blog' } },
    });
    const checkpoint = { manifest: { framework: 'nextjs-app', prTitle: 'x', prBody: 'y', files: [] }, completed: [], pending: [] };
    mocks.step
      .mockResolvedValueOnce({ done: false, checkpoint, progress: { stage: 'Generated 1 of 3 files', completed: 1, total: 3 } })
      .mockResolvedValueOnce({ done: true, result: { framework: 'nextjs-app', files: [] } });

    expect(await runAgentJobTick(job.id)).toBe(true);
    expect(job.status).toBe('QUEUED');
    expect(job.result.progress).toMatchObject({ completed: 1, total: 3 });
    expect(job.result.checkpoint).toEqual(checkpoint);
    expect(mocks.step).toHaveBeenCalledTimes(1);
    expect(mocks.step.mock.calls[0][1]).toBeNull();

    expect(await runAgentJobTick(job.id)).toBe(true);
    expect(job.status).toBe('DONE');
    expect(job.result).toEqual({ framework: 'nextjs-app', files: [] });
    expect(mocks.step.mock.calls[1][1]).toEqual(checkpoint);
  });

  it('does not claim a job already leased by another worker', async () => {
    const job = await mocks.prisma.agentJob.create({
      data: { userId: 'u1', input: { kind: 'github_plan_pr', repoFullName: 'acme/site', preset: 'blog' } },
    });
    mocks.step.mockImplementation(async (_o: any, _cp: any, control: any) => {
      await control.onCheckpoint?.({ manifest: { files: [] }, completed: [], pending: [] }, { stage: 'Writing 1 file', completed: 0, total: 1 });
      return { done: false, checkpoint: { manifest: { files: [] }, completed: [], pending: [] }, progress: { stage: 'x', completed: 0, total: 1 } };
    });
    await runAgentJobTick(job.id);
    // Immediately re-claim: QUEUED is claimable, so test fresh RUNNING lease instead.
    job.status = 'RUNNING';
    job.updatedAt = new Date();
    const second = await runAgentJobTick(job.id);
    expect(second).toBe(false);
    expect(mocks.step).toHaveBeenCalledTimes(1);
  });

  it('cron advances only durable GitHub jobs and ignores other agent jobs', async () => {
    await mocks.prisma.agentJob.create({ data: { userId: 'u1', input: { kind: 'content_portfolio', topic: 'x' } } });
    const gh = await mocks.prisma.agentJob.create({
      data: { userId: 'u1', input: { kind: 'github_plan_pr', repoFullName: 'acme/site', preset: 'blog' } },
    });
    mocks.step.mockResolvedValue({ done: true, result: { framework: 'nextjs-app', files: [], prTitle: 'x', prBody: 'y', planToken: 't', validation: { checks: [] } } });

    const result = await processDueAgentJobs(60_000);
    expect(result.processed).toBe(1);
    expect(result.jobId).toBe(gh.id);
    expect(gh.status).toBe('DONE');
    expect(isDurableGithubJob({ kind: 'github_open_pr' })).toBe(true);
    expect(isDurableGithubJob({ kind: 'content_portfolio' })).toBe(false);
  });
});
