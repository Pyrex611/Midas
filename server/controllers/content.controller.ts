import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.middleware';
import { contentStudioService } from '../services/contentStudio.service';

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

export const generateContentPortfolio = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = BriefSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid content brief' });
    }
    const result = await contentStudioService.generatePortfolio({ userId: req.user!.id, ...parsed.data });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not generate drafts' });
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
    const result = await contentStudioService.consolidateDrafts({ userId: req.user!.id, ...parsed.data });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not consolidate drafts' });
  }
};
