import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { safeWaitUntil } from '../lib/waitUntil';
import { AuthRequest } from '../middleware/auth.middleware';
import { contentStudioService, type ContentJobProgress } from '../services/contentStudio.service';

const BriefSchema = z.object({
  gongId: z.string().max(100).optional().nullable(),
  topic: z.string().trim().min(3, 'Topic is required').max(400),
  audience: z.string().trim().max(200).optional(),
  tone: z.string().trim().max(200).optional(),
  keywords: z.array(z.string().trim().max(50)).max(8).optional(),
  targetWords: z.number().int().min(600).max(2500).optional(),
  notes: z.string().trim().max(2000).optional(),
});

const RefineSchema = z.object({
  gongId: z.string().max(100).optional().nullable(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(100000),
  instruction: z.string().trim().min(2, 'Instruction is required').max(300),
});

const ConsolidateSchema = z.object({
  gongId: z.string().max(100).optional().nullable(),
  note: z.string().trim().max(1000).optional(),
  drafts: z
    .array(
      z.object({
        subject: z.string().trim().min(1).max(300),
        body: z.string().trim().min(1).max(100000),
      })
    )
    .min(1, 'Select at least one draft to consolidate')
    .max(5),
});

type ContentJobKind = 'content_portfolio' | 'content_consolidate';

/** Runs a long AI generation as a persisted AgentJob so the browser can show stages, cancel, and retry. */
async function enqueueContentJob(
  req: AuthRequest,
  res: Response,
  kind: ContentJobKind,
  input: Record<string, unknown>,
  run: (onProgress: (progress: ContentJobProgress) => void) => Promise<unknown>
) {
  const job = await prisma.agentJob.create({
    data: { userId: req.user!.id, input: { kind, ...input } as any },
  });
  safeWaitUntil((async () => {
    const claimed = await prisma.agentJob.updateMany({
      where: { id: job.id, status: 'QUEUED' },
      data: { status: 'RUNNING' },
    });
    if (claimed.count === 0) return;
    const onProgress = (progress: ContentJobProgress) => {
      void prisma.agentJob
        .updateMany({ where: { id: job.id, status: 'RUNNING' }, data: { result: { progress } as any } })
        .catch(() => {});
    };
    try {
      const result = await run(onProgress);
      await prisma.agentJob.updateMany({
        where: { id: job.id, status: { in: ['QUEUED', 'RUNNING'] } },
        data: { status: 'DONE', result: result as any },
      });
    } catch (err: any) {
      await prisma.agentJob.updateMany({
        where: { id: job.id, status: { in: ['QUEUED', 'RUNNING'] } },
        data: { status: 'FAILED', error: String(err?.message || 'Content job failed').slice(0, 500) },
      });
    }
  })());
  res.status(202).json({ jobId: job.id, status: 'QUEUED' });
}

export const generateContentPortfolio = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = BriefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid content brief' });
    }
    await enqueueContentJob(req, res, 'content_portfolio', parsed.data, (onProgress) =>
      contentStudioService.generatePortfolio({ userId: req.user!.id, ...parsed.data, onProgress })
    );
  } catch (err: any) {
    next(err);
  }
};

export const refineContentDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = RefineSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid refine request' });
    }
    const result = await contentStudioService.refineDraft({ userId: req.user!.id, ...parsed.data });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not refine draft' });
  }
};

export const consolidateContentDrafts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = ConsolidateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid consolidate request' });
    }
    await enqueueContentJob(req, res, 'content_consolidate', parsed.data, (onProgress) =>
      contentStudioService.consolidateDrafts({ userId: req.user!.id, ...parsed.data, onProgress })
    );
  } catch (err: any) {
    next(err);
  }
};

export const getContentJob = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const job = await prisma.agentJob.findFirst({
      where: { id: String(req.params.id || ''), userId: req.user!.id },
      select: { id: true, status: true, result: true, error: true, updatedAt: true, input: true },
    });
    if (!job) return res.status(404).json({ error: 'Job not found' });
    if (!String((job.input as Record<string, unknown> | null)?.kind || '').startsWith('content_')) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json({ id: job.id, status: job.status, result: job.result, error: job.error, updatedAt: job.updatedAt });
  } catch (err: any) {
    next(err);
  }
};

export const cancelContentJob = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const job = await prisma.agentJob.findFirst({
      where: { id: String(req.params.id || ''), userId: req.user!.id },
      select: { id: true, status: true, input: true },
    });
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const kind = String((job.input as Record<string, unknown> | null)?.kind || '');
    if (!kind.startsWith('content_')) return res.status(404).json({ error: 'Job not found' });
    if (job.status === 'DONE' || job.status === 'FAILED') {
      return res.status(409).json({ error: 'This job has already finished.' });
    }
    await prisma.agentJob.updateMany({
      where: { id: job.id, status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'CANCELLED' },
    });
    res.json({ success: true, status: 'CANCELLED' });
  } catch (err: any) {
    next(err);
  }
};
