import { Response, NextFunction } from 'express';
import { safeWaitUntil } from '../lib/waitUntil';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { githubAppService } from '../services/githubApp.service';
import { isIntegrationPreset } from '../services/billing/plans';

type GithubJobKind = 'github_plan_pr' | 'github_open_pr';

const REPO_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function normalizeRepoFullName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 200 || !REPO_FULL_NAME.test(trimmed)) return null;
  if (trimmed.split('/').some((part) => part === '.' || part === '..')) return null;
  return trimmed;
}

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

export const startGithubPlanPr = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { repoFullName, preset = 'newsletter_modal', goal, gongSlug } = req.body || {};
    const normalizedRepo = normalizeRepoFullName(repoFullName);
    if (!repoFullName) return res.status(400).json({ error: 'repoFullName (owner/repo) is required' });
    if (!normalizedRepo) return res.status(400).json({ error: 'repoFullName must be in owner/repo format' });
    if (!isIntegrationPreset(preset)) return res.status(400).json({ error: 'Invalid integration preset' });
    const input = {
      repoFullName: normalizedRepo,
      preset,
      goal,
      gongSlug,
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
    const { repoFullName, baseBranch, branchName, prTitle, prBody, files, preset = 'newsletter_modal', planToken } = req.body || {};
    if (!repoFullName || !Array.isArray(files)) {
      return res.status(400).json({ error: 'repoFullName and files[] are required' });
    }
    const normalizedRepo = normalizeRepoFullName(repoFullName);
    if (!normalizedRepo) return res.status(400).json({ error: 'repoFullName must be in owner/repo format' });
    if (!isIntegrationPreset(preset)) return res.status(400).json({ error: 'Invalid integration preset' });
    const input = {
      repoFullName: normalizedRepo,
      baseBranch,
      branchName,
      preset,
      planToken: typeof planToken === 'string' ? planToken : undefined,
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
