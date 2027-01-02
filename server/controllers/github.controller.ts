import { Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { AGENT_JOB_STALE_MS, isDurableGithubJob, kickAgentJob } from '../lib/agentJobWorker';
import { AuthRequest } from '../middleware/auth.middleware';
import { githubAppService } from '../services/githubApp.service';
import { isIntegrationPreset } from '../services/billing/plans';
import { normalizeRepoFullName } from '../lib/githubRepo';

type GithubJobKind = 'github_plan_pr' | 'github_open_pr';

async function enqueueJob(
  req: AuthRequest,
  res: Response,
  kind: GithubJobKind,
  input: Record<string, unknown>
) {
  const job = await prisma.agentJob.create({
    data: { userId: req.user!.id, input: { kind, ...input } as any },
  });
  kickAgentJob(job.id);
  res.status(202).json({ jobId: job.id, status: 'QUEUED' });
}

export const getGithubJob = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const job = await prisma.agentJob.findFirst({
      where: { id: String(req.params.id || ''), userId: req.user!.id },
      select: { id: true, status: true, input: true, result: true, error: true, updatedAt: true, createdAt: true },
    });
    if (!job) return res.status(404).json({ error: 'GitHub job not found' });
    const input = job.input && typeof job.input === 'object' ? (job.input as Record<string, unknown>) : {};
    if (!String(input.kind || '').startsWith('github_')) {
      return res.status(404).json({ error: 'GitHub job not found' });
    }
    const durable = isDurableGithubJob(input);
    const waiting = job.status === 'RUNNING' || job.status === 'QUEUED';
    if (durable && (job.status === 'QUEUED' || (job.status === 'RUNNING' && Date.now() - job.updatedAt.getTime() > AGENT_JOB_STALE_MS))) {
      kickAgentJob(job.id);
    }
    if (!durable && waiting && Date.now() - job.updatedAt.getTime() > 330_000) {
      return res.json({ id: job.id, status: 'FAILED', error: 'This took too long and was stopped. Nothing further will run; please re-run the plan.' });
    }
    if (durable && waiting && Date.now() - job.createdAt.getTime() > 45 * 60_000) {
      return res.json({ id: job.id, status: 'FAILED', error: 'This job could not finish after 45 minutes and was stopped. Please re-run the plan.' });
    }
    const result = job.status === 'DONE' ? job.result : { progress: (job.result as any)?.progress || null };
    res.json({ id: job.id, status: job.status, result, error: job.error, updatedAt: job.updatedAt });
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
    await enqueueJob(req, res, 'github_plan_pr', input);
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
    await enqueueJob(req, res, 'github_open_pr', input);
  } catch (err) {
    next(err);
  }
};
