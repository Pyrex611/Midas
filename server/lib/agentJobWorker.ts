import prisma from './prisma';
import { logger } from '../config/logger';
import { githubAppService } from '../services/githubApp.service';
import { safeWaitUntil } from './waitUntil';

// Vercel functions are capped at 300s (vercel.json); a lease slightly longer than that lets the next worker safely reclaim crashed jobs.
export const AGENT_JOB_STALE_MS = 300_000;
export const AGENT_JOB_TICK_BUDGET_MS = 210_000;
const HEARTBEAT_MS = 15_000;
const DURABLE_GITHUB_KINDS = new Set(['github_plan_pr', 'github_open_pr']);

export function isDurableGithubJob(input: any): boolean {
  return DURABLE_GITHUB_KINDS.has(String(input?.kind || ''));
}

async function claimJob(jobId: string): Promise<any | null> {
  const existing = await prisma.agentJob.findFirst({ where: { id: jobId }, select: { id: true, input: true } });
  if (!existing || !isDurableGithubJob(existing.input)) return null;
  const now = new Date();
  const staleBefore = new Date(now.getTime() - AGENT_JOB_STALE_MS);
  const claimed = await prisma.agentJob.updateMany({
    where: {
      id: jobId,
      OR: [{ status: 'QUEUED' }, { status: 'RUNNING', updatedAt: { lt: staleBefore } }],
    },
    data: { status: 'RUNNING', updatedAt: now },
  });
  if (claimed.count === 0) return null;
  return prisma.agentJob.findFirst({ where: { id: jobId } });
}

/** Claims and advances one durable job tick. Returns false when another worker holds it or it is not durable. */
export async function runAgentJobTick(jobId: string, budgetMs = AGENT_JOB_TICK_BUDGET_MS): Promise<boolean> {
  const job = await claimJob(jobId);
  if (!job) return false;
  const kind = String((job.input as any)?.kind || '');
  const heartbeat = setInterval(() => {
    void prisma.agentJob
      .updateMany({ where: { id: job.id, status: 'RUNNING' }, data: { updatedAt: new Date() } })
      .catch(() => {});
  }, HEARTBEAT_MS);
  if (typeof (heartbeat as any)?.unref === 'function') (heartbeat as any).unref();
  try {
    if (kind === 'github_plan_pr') {
      const input = (job.input || {}) as any;
      const existingCheckpoint = (job.result as any)?.checkpoint || null;
      const outcome = await githubAppService.generateIntegrationFilesStep(
        {
          userId: job.userId,
          repoFullName: input.repoFullName,
          preset: input.preset,
          goal: input.goal,
          gongSlug: input.gongSlug,
        },
        existingCheckpoint,
        {
          deadlineAt: Date.now() + Math.max(30_000, budgetMs),
          onCheckpoint: async (checkpoint, progress) => {
            await prisma.agentJob
              .updateMany({
                where: { id: job.id, status: 'RUNNING' },
                data: { result: { progress, checkpoint } as any, updatedAt: new Date() },
              })
              .catch(() => {});
          },
        }
      );
      if (outcome.done) {
        await prisma.agentJob.updateMany({
          where: { id: job.id, status: 'RUNNING' },
          data: { status: 'DONE', result: outcome.result as any, updatedAt: new Date() },
        });
      } else {
        await prisma.agentJob.updateMany({
          where: { id: job.id, status: 'RUNNING' },
          data: {
            status: 'QUEUED',
            result: { progress: outcome.progress, checkpoint: outcome.checkpoint } as any,
            updatedAt: new Date(),
          },
        });
      }
    } else if (kind === 'github_open_pr') {
      const input = (job.input || {}) as any;
      const { kind: _kind, ...rest } = input;
      const result = await githubAppService.openIntegrationPullRequest({ userId: job.userId, ...rest });
      await prisma.agentJob.updateMany({
        where: { id: job.id, status: 'RUNNING' },
        data: { status: 'DONE', result: result as any, updatedAt: new Date() },
      });
    }
    return true;
  } catch (err: any) {
    const status = Number(err?.status || err?.statusCode) || 500;
    await prisma.agentJob
      .updateMany({
        where: { id: job.id, status: 'RUNNING' },
        data: {
          status: 'FAILED',
          error: String(err?.message || 'GitHub job failed').slice(0, 500),
          result: { errorStatus: status } as any,
          updatedAt: new Date(),
        },
      })
      .catch(() => {});
    logger.warn({ err: err?.message, jobId: job.id }, '[JOB-WORKER] Job failed');
    return true;
  } finally {
    clearInterval(heartbeat);
  }
}

/** Starts a durable tick without blocking the HTTP response (first chunk runs in waitUntil). */
export function kickAgentJob(jobId: string): void {
  safeWaitUntil(runAgentJobTick(jobId));
}

/** Cron/GitHub Actions entry point: advances the oldest due durable job within the request budget. */
export async function processDueAgentJobs(budgetMs = AGENT_JOB_TICK_BUDGET_MS): Promise<{ processed: number; jobId?: string }> {
  const staleBefore = new Date(Date.now() - AGENT_JOB_STALE_MS);
  const candidates = await prisma.agentJob.findMany({
    where: {
      OR: [{ status: 'QUEUED' }, { status: 'RUNNING', updatedAt: { lt: staleBefore } }],
    },
    orderBy: { createdAt: 'asc' },
    take: 25,
    select: { id: true, input: true },
  });
  const candidate = candidates.find((c: any) => isDurableGithubJob(c.input));
  if (!candidate) return { processed: 0 };
  const ran = await runAgentJobTick(candidate.id, budgetMs);
  return { processed: ran ? 1 : 0, jobId: candidate.id };
}
