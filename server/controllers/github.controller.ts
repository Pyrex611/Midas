import { Response, NextFunction } from 'express';
import { safeWaitUntil } from '../lib/waitUntil';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { githubAppService } from '../services/githubApp.service';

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

export const startGithubPlanPr = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { repoFullName, preset = 'newsletter_modal', goal, gongSlug } = req.body || {};
    if (!repoFullName) return res.status(400).json({ error: 'repoFullName (owner/repo) is required' });
    const input = {
      repoFullName: String(repoFullName).trim(),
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
    const { repoFullName, baseBranch, branchName, prTitle, prBody, files } = req.body || {};
    if (!repoFullName || !Array.isArray(files)) {
      return res.status(400).json({ error: 'repoFullName and files[] are required' });
    }
    const input = {
      repoFullName: String(repoFullName).trim(),
      baseBranch,
      branchName,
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
