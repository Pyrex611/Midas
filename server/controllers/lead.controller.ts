import { Response, NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { blobService } from '../services/blob.service';
import { leadQueueService } from '../services/leadQueue.service';
import { enrichmentService } from '../services/enrichment.service';
import { LeadUpdateSchema } from '../types/lead.types';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { logger } from '../config/logger';
import { normalizeSuppressionScope } from '../lib/blocklist';

const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });

const LeadUpdateWithEmailSchema = LeadUpdateSchema.extend({
  email: z.string().email().max(255).optional(),
}).strict();

export const uploadLeads = [
  upload.single('file'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

      const userId = req.user!.id;
      const fileExt = req.file.originalname.split('.').pop() || 'csv';
      const safeName = `uploads/${userId}-${Date.now()}.${fileExt}`;

      const blobUrl = await blobService.uploadFile(safeName, req.file.buffer);
      const verifyEmails = req.body.verifyEmails === 'true' || req.body.verifyEmails === true;
      const columnMapping = typeof req.body.columnMapping === 'string' ? req.body.columnMapping : null;
      const campaignId = typeof req.body.campaignId === 'string' && req.body.campaignId.trim() ? req.body.campaignId.trim() : null;

      if (campaignId) {
        const campaign = await prisma.campaign.findFirst({
          where: { id: campaignId, userId },
          select: { id: true },
        });
        if (!campaign) return res.status(404).json({ error: 'Target campaign not found on your account' });
      }

      const job = await prisma.uploadJob.create({
        data: {
          userId,
          filename: req.file.originalname,
          blobUrl,
          status: 'PENDING',
          verifyEmails,
          columnMapping,
          campaignId,
        },
      });

      leadQueueService.processPendingUploads().catch(err => {
        logger.error({ err }, 'Background lead upload worker error');
      });

      res.status(202).json({ success: true, jobId: job.id, status: 'PENDING' });
    } catch (error) {
      next(error);
    }
  },
];

export const getUploadJobs = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const jobs = await prisma.uploadJob.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    res.json(jobs);
  } catch (error) {
    next(error);
  }
};

export const getBlocklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const list = await prisma.blocklist.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
    });
    res.json(list.map((row) => ({ ...row, scope: normalizeSuppressionScope(row.scope) })));
  } catch (error) { next(error); }
};

export const addBlocklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { pattern, scope, reason } = req.body || {};
    if (!pattern || typeof pattern !== 'string' || !pattern.trim()) {
      return res.status(400).json({ error: 'Pattern is required' });
    }
    const cleanPattern = pattern.toLowerCase().trim().replace(/^\*@?/, '').replace(/^@/, '');
    if (!cleanPattern) return res.status(400).json({ error: 'Pattern is required' });
    const cleanScope = normalizeSuppressionScope(scope);
    const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : null;
    const block = await prisma.blocklist.upsert({
      where: { userId_pattern_scope: { userId: req.user!.id, pattern: cleanPattern, scope: cleanScope } },
      update: { reason: cleanReason },
      create: { userId: req.user!.id, pattern: cleanPattern, scope: cleanScope, reason: cleanReason },
    });
    res.status(201).json(block);
  } catch (error) { next(error); }
};

export const bulkAddBlocklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const body = req.body || {};
    const rawEntries: Array<{ pattern?: unknown; scope?: unknown; reason?: unknown }> = [];
    if (Array.isArray(body.entries)) rawEntries.push(...body.entries);
    if (Array.isArray(body.patterns)) {
      for (const pattern of body.patterns) rawEntries.push({ pattern, scope: body.scope, reason: body.reason });
    }
    if (rawEntries.length === 0) {
      return res.status(400).json({ error: 'Provide entries: [{ pattern, scope?, reason? }] or patterns: string[]' });
    }
    if (rawEntries.length > 2000) {
      return res.status(400).json({ error: 'Bulk suppression accepts at most 2000 entries per request' });
    }
    const deduped = new Map<string, { pattern: string; scope: string; reason: string | null }>();
    let skipped = 0;
    for (const entry of rawEntries) {
      const rawPattern = typeof entry?.pattern === 'string' ? entry.pattern : '';
      const cleanPattern = rawPattern.toLowerCase().trim().replace(/^\*@?/, '').replace(/^@/, '');
      if (!cleanPattern || cleanPattern.length > 254 || /[\r\n]/.test(cleanPattern)) {
        skipped++;
        continue;
      }
      const scope = normalizeSuppressionScope(entry?.scope);
      const reason = typeof entry?.reason === 'string' && entry.reason.trim() ? entry.reason.trim().slice(0, 300) : null;
      deduped.set(`${scope}|${cleanPattern}`, { pattern: cleanPattern, scope, reason });
    }
    const entries = Array.from(deduped.values());
    const userId = req.user!.id;
    let upserted = 0;
    for (let i = 0; i < entries.length; i += 50) {
      const chunk = entries.slice(i, i + 50);
      const results = await Promise.all(
        chunk.map((entry) =>
          prisma.blocklist.upsert({
            where: { userId_pattern_scope: { userId, pattern: entry.pattern, scope: entry.scope } },
            update: { reason: entry.reason },
            create: { userId, pattern: entry.pattern, scope: entry.scope, reason: entry.reason },
          })
        )
      );
      upserted += results.length;
    }
    res.status(201).json({ success: true, upserted, skipped });
  } catch (error) {
    next(error);
  }
};

export const deleteBlocklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const result = await prisma.blocklist.deleteMany({ where: { id, userId: req.user!.id } });
    if (result.count === 0) return res.status(404).json({ error: 'Blocklist entry not found' });
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const getLeads = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const pageStr = (req.query.page as string) || '1';
    const pageSizeStr = (req.query.pageSize as string) || '20';
    const statusStr = req.query.status as string | undefined;
    const campaignIdStr = req.query.campaignId as string | undefined;

    const p = Math.max(1, parseInt(pageStr, 10) || 1);
    const s = Math.min(100, Math.max(1, parseInt(pageSizeStr, 10) || 20));

    let where: any = { userId };

    if (campaignIdStr && campaignIdStr !== 'all') {
      const campaign = await prisma.campaign.findUnique({
        where: { id: campaignIdStr },
        include: { members: { where: { userId }, select: { role: true } } },
      });
      const hasAccess = !!campaign && (campaign.userId === userId || campaign.members.length > 0);
      if (!hasAccess) return res.status(403).json({ error: 'Forbidden: no access to this campaign' });

      where = { campaignId: campaignIdStr };
    }

    if (statusStr && statusStr !== 'all') {
      where.status = statusStr;
    }

    const q = String(req.query.q || '').trim().slice(0, 100);
    if (q) {
      where.AND = [{ OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { company: { contains: q, mode: 'insensitive' } },
      ] }];
    }

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({
        where,
        skip: (p - 1) * s,
        take: s,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.lead.count({ where }),
    ]);

    res.json({
      data: leads,
      pagination: {
        page: p,
        pageSize: s,
        total,
        totalPages: Math.ceil(total / s),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getLead = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const lead = await prisma.lead.findFirst({ where: { id, userId: req.user!.id } });
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    res.json(lead);
  } catch (error) {
    next(error);
  }
};

export const getLeadActivity = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const lead = await prisma.lead.findFirst({
      where: { id: req.params.id as string, userId: req.user!.id },
      select: { id: true },
    });
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const take = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const events = await prisma.leadActivityEvent.findMany({
      where: { leadId: lead.id },
      orderBy: { createdAt: 'desc' },
      take,
    });
    res.json(events);
  } catch (error) {
    next(error);
  }
};

export const enrichLead = async (req: AuthRequest, res: Response) => {
  try {
    const updated = await enrichmentService.enrichLead(req.user!.id, req.params.id);
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Lead enrichment failed' });
  }
};

export const updateLead = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const parsed = LeadUpdateWithEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid lead update fields',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const data: Record<string, any> = { ...parsed.data };
    if (data.email) data.email = data.email.toLowerCase().trim();

    const result = await prisma.lead.updateMany({
      where: { id, userId: req.user!.id },
      data,
    });
    if (result.count === 0) return res.status(404).json({ error: 'Lead not found' });

    const lead = await prisma.lead.findUnique({ where: { id } });
    res.json(lead);
  } catch (error) {
    next(error);
  }
};

export const deleteLead = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const result = await prisma.lead.deleteMany({ where: { id, userId: req.user!.id } });
    if (result.count === 0) return res.status(404).json({ error: 'Lead not found' });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
function parseIntakeMapping(raw: any) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return null;
}

function buildIntakeInput(req: AuthRequest) {
  const body = req.body || {};
  const file = (req as any).file as { buffer: Buffer; originalname?: string } | undefined;
  return {
    buffer: file?.buffer,
    filename: file?.originalname || body.filename,
    csvText: typeof body.csvText === 'string' ? body.csvText : undefined,
    rows: Array.isArray(body.rows) ? body.rows : undefined,
    mapping: parseIntakeMapping(body.mapping),
    campaignId: body.campaignId || null,
    roleAddressMode: (body.roleAddressMode === 'skip' ? 'skip' : 'allow') as 'skip' | 'allow',
  };
}

export const previewLeadIntake = [
  upload.single('file'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const input = buildIntakeInput(req);
      if (!input.buffer && !input.csvText && !input.rows) {
        return res.status(400).json({ error: 'Provide a file, pasted list, or rows to review.' });
      }
      const { leadIntakeService } = await import('../services/leadIntake.service');
      const preview = await leadIntakeService.preview(req.user!.id, input);
      res.json(preview);
    } catch (error: any) {
      if (error?.message && !error?.status) return res.status(400).json({ error: error.message });
      next(error);
    }
  },
];

export const importLeadIntake = [
  upload.single('file'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const input = buildIntakeInput(req);
      if (!input.buffer && !input.csvText && !input.rows) {
        return res.status(400).json({ error: 'Provide a file, pasted list, or rows to import.' });
      }
      const { leadIntakeService } = await import('../services/leadIntake.service');
      const result = await leadIntakeService.import(req.user!.id, input);
      res.status(201).json(result);
    } catch (error: any) {
      if (error?.message && !error?.status) return res.status(400).json({ error: error.message });
      next(error);
    }
  },
];
