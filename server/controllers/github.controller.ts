import { Response, NextFunction } from 'express';
import { safeWaitUntil } from '../lib/waitUntil';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { githubAppService } from '../services/githubApp.service';
import { isIntegrationPreset } from '../services/billing/plans';
import { normalizeRepoFullName } from '../lib/githubRepo';

type GithubJobKind = 'github_plan_pr' | 'github_open_pr';

async function enqueueJob(
  req: AuthRequest,
  res: Response,
  kind: GithubJobKind,
  input: Record<string, unknown>,
  run: () => Promise<unknown>
) {
  const job = await prisma.agentJob.create({
    data: { userId: req.user!.id, input: { kind, ...input } as any },
  });
  safeWaitUntil((async () => {
    await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'RUNNING' } });
    try {
      const result = await run();
      await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'DONE', result: result as any } });
    } catch (err: any) {
      const status = Number(err?.status || err?.statusCode) || 500;
      await prisma.agentJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          error: String(err?.message || 'GitHub job failed').slice(0, 500),
          result: { errorStatus: status } as any,
        },
      });
    }
  })());
  res.status(202).json({ jobId: job.id, status: 'QUEUED' });
}

export const getGithubJob = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const job = await prisma.agentJob.findFirst({
      where: { id: String(req.params.id || ''), userId: req.user!.id },
      select: { id: true, status: true, input: true, result: true, error: true, updatedAt: true },
    });
    if (!job) return res.status(404).json({ error: 'GitHub job not found' });
    const input = job.input && typeof job.input === 'object' ? (job.input as Record<string, unknown>) : {};
    if (!String(input.kind || '').startsWith('github_')) {
      return res.status(404).json({ error: 'GitHub job not found' });
    }
    if ((job.status === 'RUNNING' || job.status === 'QUEUED') && Date.now() - job.updatedAt.getTime() > 330_000) {
      return res.json({ id: job.id, status: 'FAILED', error: 'This took too long and was stopped. Nothing further will run; please re-run the plan.' });
    }
    res.json({ id: job.id, status: job.status, result: job.result, error: job.error, updatedAt: job.updatedAt });
  } catch (err) {
    next(err);
  }
};

export const startGithubPlanPr = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { repoFullName, preset = 'newsletter_modal', goal, gongSlug } = req.body || {};
    const normalizedRepo = normalizeRepoFullName(repoFullName);
    if (!repoFullName) return res.status(400).json({ error: 'repoFullName (owner/repo) is required' });
    if (!normalizedRepo) return res.status(400).json({ error: 'repoFullName must be in owner/repo format' });
    if (!isIntegrationPreset(preset)) return res.status(400).json({ error: 'Invalid integration preset' });
    if (goal !== undefined && (typeof goal !== 'string' || goal.length > 4000)) {
      return res.status(400).json({ error: 'goal must be a string up to 4000 characters' });
    }
    if (gongSlug !== undefined && (typeof gongSlug !== 'string' || gongSlug.length > 100)) {
      return res.status(400).json({ error: 'gongSlug must be a string up to 100 characters' });
    }
    const input = {
      repoFullName: normalizedRepo,
      preset,
      goal: typeof goal === 'string' ? goal.trim() : undefined,
      gongSlug: typeof gongSlug === 'string' ? gongSlug.trim() : undefined,
    };
    await enqueueJob(req, res, 'github_plan_pr', input, () =>
      githubAppService.generateIntegrationFiles({ userId: req.user!.id, ...input })
    );
  } catch (err) {
    next(err);
  }
};

export const startGithubOpenPr = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { repoFullName, baseBranch, prTitle, prBody, files, preset = 'newsletter_modal', planToken } = req.body || {};
    if (!repoFullName || !Array.isArray(files)) {
      return res.status(400).json({ error: 'repoFullName and files[] are required' });
    }
    const normalizedRepo = normalizeRepoFullName(repoFullName);
    if (!normalizedRepo) return res.status(400).json({ error: 'repoFullName must be in owner/repo format' });
    if (!isIntegrationPreset(preset)) return res.status(400).json({ error: 'Invalid integration preset' });
    if (typeof planToken !== 'string' || !planToken.trim()) {
      return res.status(400).json({ error: 'A signed integration plan token is required. Re-run the plan before opening a pull request.' });
    }
    const input = {
      repoFullName: normalizedRepo,
      baseBranch,
      preset,
      planToken: planToken.trim(),
      prTitle: String(prTitle || 'feat: integrate MIDAS'),
      prBody: String(prBody || ''),
      files,
    };
    await enqueueJob(req, res, 'github_open_pr', input, () =>
      githubAppService.openIntegrationPullRequest({ userId: req.user!.id, ...input })
    );
  } catch (err) {
    next(err);
  }
};
