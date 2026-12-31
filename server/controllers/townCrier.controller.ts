import { Response, NextFunction } from 'express';
import multer from 'multer';
import Papa from 'papaparse';
import crypto from 'crypto';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { isEmailBlocked } from '../lib/blocklist';
import { sanitizeCsvCell } from '../lib/csv';
import { generatePublishableKey } from '../lib/apiKeys';
import { AuthRequest } from '../middleware/auth.middleware';
import { newsletterQueueService } from '../services/newsletterQueue.service';
import { planGuardService } from '../services/billing/planGuard.service';
import { emailService } from '../services/email.service';
import { personalisationService } from '../services/personalisation.service';
import { senderService } from '../services/sender.service';
import { artifactService } from '../services/artifact.service';
import { sandboxService } from '../services/sandbox.service';
import { skillsService } from '../services/skills.service';
import { withCronLock } from '../lib/cronLock';
import { logger } from '../config/logger';
import { sequenceService } from '../services/sequence.service';
import { consentService } from '../services/consent.service';
import { webhookDispatchService } from '../services/webhookDispatch.service';
import { cleanPublicIssueBody, resolveBaseUrl } from '../lib/hostedGong';
import { renderMarkdownToHtml } from '../lib/adaptiveTemplates';

const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });
const VALID_TEMPLATE_STYLES = ['card', 'editorial', 'minimal', 'plain'] as const;

const GongInputSchema = z.object({
  name: z.string().trim().min(1, 'Gong channel name is required').max(120),
  slug: z.string().trim().max(100).optional(),
  description: z.string().max(1000).optional().nullable(),
  cadence: z.enum(['daily', 'weekly', 'biweekly', 'monthly']).optional(),
  templateStyle: z.enum(['card', 'editorial', 'minimal', 'plain']).optional(),
  dedicatedSenderId: z.string().optional().nullable(),
  knowledgeBaseId: z.string().optional().nullable(),
  allowedOrigins: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  showMidasBranding: z.boolean().optional(),
  archiveEnabled: z.boolean().optional(),
  doubleOptInEnabled: z.boolean().optional(),
  isPaidOnly: z.boolean().optional(),
  dodoProductId: z.string().max(120).optional().nullable(),
  priceUsdMonthly: z.number().int().min(1).max(10000).optional().nullable(),
  welcomeEmailEnabled: z.boolean().optional(),
  welcomeSubject: z.string().max(300).optional().nullable(),
  welcomeBody: z.string().max(25000).optional().nullable(),
  cartRecoveryEnabled: z.boolean().optional(),
  cartRecoveryMode: z.enum(['default', 'custom']).optional(),
  cartRecoveryDelayMinutes: z.number().int().min(1).max(10080).optional(),
  cartRecoverySubject: z.string().max(300).optional().nullable(),
  cartRecoveryBody: z.string().max(25000).optional().nullable(),
  embedTheme: z.string().max(40).optional(),
  themeMode: z.enum(['custom', 'match-host']).optional(),
  accentColor: z.string().max(40).optional(),
  bgColor: z.string().max(40).optional(),
  textColor: z.string().max(40).optional(),
  buttonTextColor: z.string().max(40).optional().nullable(),
  headline: z.string().max(240).optional(),
  subheadline: z.string().max(400).optional(),
  buttonText: z.string().max(80).optional(),
  successMessage: z.string().max(400).optional(),
  consentText: z.string().max(4000).optional().nullable(),
});

const BroadcastInputSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  slug: z.string().max(100).optional().nullable(),
  excerpt: z.string().max(600).optional().nullable(),
  seoDescription: z.string().max(240).optional().nullable(),
  coverImageUrl: z.string().max(1000).optional().nullable(),
  body: z.string().trim().min(1, 'Body is required').max(100000),
  tagFilter: z.string().max(100).optional().nullable(),
  gongId: z.string().optional().nullable(),
  templateStyle: z.enum(['card', 'editorial', 'minimal', 'plain']).optional(),
  deliveryMode: z.enum(['EMAIL_AND_WEB', 'WEB_ONLY']).optional(),
  scheduledFor: z.string().optional().nullable(),
  knowledgeBaseId: z.string().optional().nullable(),
  isPublicArchive: z.boolean().optional(),
});

export const getTownCrierAnalytics = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [
      totalSubscribers,
      unsubscribedCount,
      netGrowth30d,
      broadcastsCount,
      totalSent,
      partialCaptures,
      recoveriesSent,
      recoveredSubscribers,
      dailyMetrics,
      recentSubscribersMeta,
    ] = await Promise.all([
      prisma.newsletterRecipient.count({ where: { userId, status: 'SUBSCRIBED' } }),
      prisma.newsletterRecipient.count({ where: { userId, status: 'UNSUBSCRIBED' } }),
      prisma.newsletterRecipient.count({ where: { userId, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.newsletterBroadcast.count({ where: { userId } }),
      prisma.newsletterQueueItem.count({ where: { userId, status: 'SENT' } }),
      prisma.captureSession.count({ where: { userId } }),
      prisma.captureSession.count({ where: { userId, recoverySentAt: { not: null } } }),
      prisma.captureSession.count({ where: { userId, status: 'RECOVERED' } }),
      prisma.gongMetricDaily.findMany({ where: { gong: { userId } }, orderBy: { metricDate: 'desc' }, take: 90 }),
      prisma.newsletterRecipient.findMany({ where: { userId }, select: { source: true, metadata: true }, take: 500 }),
    ]);

    const churnRate = totalSubscribers > 0
      ? Number(((unsubscribedCount / (totalSubscribers + unsubscribedCount)) * 100).toFixed(1))
      : 0;

    const recoveryRate = recoveriesSent > 0
      ? Number(((recoveredSubscribers / recoveriesSent) * 100).toFixed(1))
      : 0;

    const impressions = dailyMetrics.reduce((a, m) => a + m.impressions, 0);
    const modalOpens = dailyMetrics.reduce((a, m) => a + m.modalOpens, 0);
    const step1Starts = dailyMetrics.reduce((a, m) => a + m.step1Starts, 0);
    const completions = dailyMetrics.reduce((a, m) => a + m.completions, 0);
    const viewsDenominator = Math.max(impressions + modalOpens, completions);
    const ecrPct = viewsDenominator > 0 ? Number(((completions / viewsDenominator) * 100).toFixed(1)) : 0;

    const sourceCounts = new Map<string, number>();
    for (const r of recentSubscribersMeta) {
      const m = r.metadata && typeof r.metadata === 'object' ? (r.metadata as Record<string, any>) : {};
      const key = String(m.utm_source || m.referrer || r.source || 'direct').slice(0, 60);
      sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
    }
    const topSources = Array.from(sourceCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([source, count]) => ({ source, count }));

    res.json({
      totalSubscribers,
      unsubscribedCount,
      netGrowth30d,
      broadcastsCount,
      totalSent,
      churnRate,
      captureRecovery: {
        partialCaptures,
        recoveriesSent,
        recoveredSubscribers,
        recoveryRate,
      },
      embedFunnel: { impressions, modalOpens, step1Starts, completions, ecrPct },
      topSources,
    });
  } catch (error) { next(error); }
};

export const exportRecipients = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const format = (req.query.format as string || 'json').toLowerCase();
    const status = req.query.status as string;

    const where: any = { userId };
    if (status && status !== 'all') where.status = status;

    const recipients = await prisma.newsletterRecipient.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        status: true,
        source: true,
        tags: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (format === 'csv') {
      const header = 'id,email,name,status,source,tags,created_at\n';
      const rows = recipients
        .map((r) =>
          [
            sanitizeCsvCell(r.id),
            sanitizeCsvCell(r.email),
            sanitizeCsvCell(r.name || ''),
            sanitizeCsvCell(r.status),
            sanitizeCsvCell(r.source),
            sanitizeCsvCell((r.tags || []).join(';')),
            sanitizeCsvCell(r.createdAt.toISOString()),
          ].join(',')
        )
        .join('\n');

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="subscribers-export.csv"');
      return res.send(header + rows);
    }

    res.json(recipients);
  } catch (error) { next(error); }
};

export const listCaptureSessions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sessions = await prisma.captureSession.findMany({
      where: { userId: req.user!.id },
      include: { gong: { select: { id: true, name: true, slug: true } } },
      orderBy: { lastTouchedAt: 'desc' },
      take: 50,
    });
    res.json(sessions);
  } catch (error) { next(error); }
};

export const listRecipients = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const page = Math.max(1, parseInt(req.query.page as string || '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string || '20', 10) || 20));
    const status = req.query.status as string;
    const tag = req.query.tag as string;
    const gongId = req.query.gongId as string;

    const where: any = { userId };
    if (status && status !== 'all') where.status = status;
    if (tag && tag.trim()) where.tags = { has: tag.trim() };
    if (gongId && gongId !== 'all') where.gongId = gongId;

    const [recipients, total] = await Promise.all([
      prisma.newsletterRecipient.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.newsletterRecipient.count({ where }),
    ]);

    res.json({
      data: recipients,
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  } catch (error) { next(error); }
};

export const listConsentRecords = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
    const offset = typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined;
    const email = typeof req.query.email === 'string' ? req.query.email : undefined;
    const gongId = typeof req.query.gongId === 'string' ? req.query.gongId : undefined;
    const result = await consentService.listConsentRecords(req.user!.id, { email, gongId, limit, offset });
    res.json({ success: true, ...result });
  } catch (error) { next(error); }
};

export const addRecipient = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { email, name, tags, gongId } = req.body;

    const cleanEmail = (typeof email === 'string' ? email : '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    const blocklist = await prisma.blocklist.findMany({ where: { userId } });
    if (isEmailBlocked(cleanEmail, blocklist, 'newsletter')) {
      return res.status(400).json({ error: 'This email is suppressed for newsletter delivery.' });
    }

    const existing = await prisma.newsletterRecipient.findUnique({
      where: { userId_email: { userId, email: cleanEmail } },
      select: { id: true },
    });
    if (!existing) {
      try {
        await planGuardService.assertSubscriberCapacity(userId, 1);
      } catch (guardErr: any) {
        return res.status(403).json({ error: guardErr.message });
      }
    }

    let resolvedGongId: string | undefined;
    if (gongId && typeof gongId === 'string' && gongId.trim()) {
      const gong = await prisma.gong.findFirst({
        where: { userId, OR: [{ id: gongId.trim() }, { slug: gongId.trim().toLowerCase() }] },
        select: { id: true },
      });
      if (gong) resolvedGongId = gong.id;
    }

    const unsubToken = crypto.randomBytes(16).toString('hex');
    const cleanTags = Array.isArray(tags) ? tags.map(t => String(t).trim()).filter(Boolean) : [];

    const recipient = await prisma.newsletterRecipient.upsert({
      where: { userId_email: { userId, email: cleanEmail } },
      update: {
        name: name ? String(name).trim() : undefined,
        status: 'SUBSCRIBED',
        tags: cleanTags.length > 0 ? cleanTags : undefined,
        ...(resolvedGongId ? { gongId: resolvedGongId } : {}),
      },
      create: {
        userId,
        email: cleanEmail,
        name: name ? String(name).trim() : null,
        source: 'ui',
        status: 'SUBSCRIBED',
        tags: cleanTags,
        gongId: resolvedGongId || null,
        unsubscribeToken: unsubToken,
      },
    });

    if (resolvedGongId) {
      await prisma.gongSubscription.upsert({
        where: { gongId_recipientId: { gongId: resolvedGongId, recipientId: recipient.id } },
        update: { status: 'SUBSCRIBED', cadence: recipient.cadence },
        create: { gongId: resolvedGongId, recipientId: recipient.id, cadence: recipient.cadence, status: 'SUBSCRIBED' },
      });
      await sequenceService
        .enrolForGongRecipient(userId, resolvedGongId, recipient.id)
        .catch((err) => logger.warn({ err: err?.message, gongId: resolvedGongId, recipientId: recipient.id }, '[SEQUENCES] Enrolment on manual add failed'));
    }

    res.status(201).json(recipient);
  } catch (error) { next(error); }
};

export const importRecipients = [
  upload.single('file'),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No CSV file uploaded' });
      const userId = req.user!.id;
      const csvText = req.file.buffer.toString('utf8');

      const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
      const rows = parsed.data as any[];

      const blocklist = await prisma.blocklist.findMany({ where: { userId } });
      const defaultTag = typeof req.body.tag === 'string' && req.body.tag.trim() ? [req.body.tag.trim()] : [];

      const validRecipients: Array<{
        email: string; name: string | null; userId: string; source: string; status: string; tags: string[]; unsubscribeToken: string;
      }> = [];

      for (const row of rows) {
        const keys = Object.keys(row);
        const emailKey = keys.find(k => /email/i.test(k));
        const nameKey = keys.find(k => /^(full ?name|name)$/i.test(k));
        const tagsKey = keys.find(k => /tags?/i.test(k));

        const email = emailKey ? String(row[emailKey] || '').trim().toLowerCase() : '';
        const name = nameKey ? String(row[nameKey] || '').trim() : null;
        const rowTags = tagsKey && row[tagsKey] ? String(row[tagsKey]).split(/[,;]/).map(t => t.trim()).filter(Boolean) : defaultTag;

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        if (isEmailBlocked(email, blocklist, 'newsletter')) continue;

        validRecipients.push({
          email, name: name || null, userId, source: 'import', status: 'SUBSCRIBED',
          tags: rowTags, unsubscribeToken: crypto.randomBytes(16).toString('hex'),
        });
      }

      const uniqueEmails: string[] = Array.from(new Set<string>(validRecipients.map((r) => r.email)));
      const existingRows = uniqueEmails.length > 0
        ? await prisma.newsletterRecipient.findMany({ where: { userId, email: { in: uniqueEmails } }, select: { email: true } })
        : [];
      const existingSet = new Set<string>(existingRows.map(e => e.email));
      const netNewCount = uniqueEmails.filter((e: string) => !existingSet.has(e)).length;

      if (netNewCount > 0) {
        try {
          await planGuardService.assertSubscriberCapacity(userId, netNewCount);
        } catch (guardErr: any) {
          return res.status(403).json({ error: guardErr.message });
        }
      }

      let insertedCount = 0;
      for (let i = 0; i < validRecipients.length; i += 500) {
        const r = await prisma.newsletterRecipient.createMany({ data: validRecipients.slice(i, i + 500), skipDuplicates: true });
        insertedCount += r.count;
      }

      res.status(201).json({
        success: true,
        totalRows: rows.length,
        importedCount: insertedCount,
        // Kept for clients built against the original API-key route response shape.
        processedRows: rows.length,
        insertedCount,
      });
    } catch (error) { next(error); }
  },
];

export const deleteRecipient = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.newsletterRecipient.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const listBroadcasts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const broadcasts = await prisma.newsletterBroadcast.findMany({
      where: { userId },
      include: {
        gong: { select: { id: true, name: true, slug: true } },
        _count: { select: { queueItems: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { publicHandle: true } });

    const ids = broadcasts.map((b) => b.id);
    const grouped = ids.length
      ? await prisma.newsletterQueueItem.groupBy({
          by: ['broadcastId', 'status'],
          where: { broadcastId: { in: ids } },
          _count: { _all: true },
        })
      : [];
    const metricsByBroadcast = new Map<string, { sent: number; failed: number; pending: number }>();
    for (const row of grouped as Array<{ broadcastId: string; status: string; _count?: { _all?: number } }>) {
      const entry = metricsByBroadcast.get(row.broadcastId) || { sent: 0, failed: 0, pending: 0 };
      const count = row._count?._all ?? 0;
      if (row.status === 'SENT') entry.sent += count;
      else if (row.status === 'FAILED') entry.failed += count;
      else if (row.status === 'PENDING' || row.status === 'PROCESSING') entry.pending += count;
      metricsByBroadcast.set(row.broadcastId, entry);
    }

    const enriched = broadcasts.map((b) => {
      const metrics = metricsByBroadcast.get(b.id) || { sent: 0, failed: 0, pending: 0 };
      const publicPath =
        b.status === 'COMPLETED' && b.isPublicArchive && b.gong
          ? settings?.publicHandle
            ? `/g/${settings.publicHandle}/${b.gong.slug}/issues/${b.slug || b.id}`
            : `/g/${b.gong.id}/issues/${b.slug || b.id}`
          : null;

      return { ...b, publicPath, metrics: { ...metrics, total: b._count.queueItems } };
    });

    res.json(enriched);
  } catch (error) { next(error); }
};

export const createBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const parsed = BroadcastInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid broadcast payload' });
    }

    const {
      subject, slug, excerpt, seoDescription, coverImageUrl, body, tagFilter,
      gongId, templateStyle, deliveryMode, scheduledFor, knowledgeBaseId, isPublicArchive,
    } = parsed.data;

    let resolvedGongId: string | null = null;
    let defaultTemplateStyle: string = 'card';

    if (gongId && gongId.trim()) {
      const gong = await prisma.gong.findFirst({
        where: { userId, OR: [{ id: gongId.trim() }, { slug: gongId.trim().toLowerCase() }] },
        select: { id: true, templateStyle: true },
      });
      if (!gong) return res.status(404).json({ error: 'Selected Gong channel not found' });
      resolvedGongId = gong.id;
      defaultTemplateStyle = gong.templateStyle || 'card';
    }

    let validKbId: string | null = null;
    if (knowledgeBaseId && knowledgeBaseId.trim()) {
      const kb = await prisma.knowledgeBase.findFirst({ where: { id: knowledgeBaseId.trim(), userId }, select: { id: true } });
      if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
      validKbId = kb.id;
    }

    const chosenStyle = templateStyle && VALID_TEMPLATE_STYLES.includes(templateStyle) ? templateStyle : defaultTemplateStyle;

    const effectiveDeliveryMode = deliveryMode === 'WEB_ONLY' ? 'WEB_ONLY' : 'EMAIL_AND_WEB';
    const parsedSchedule = scheduledFor ? new Date(scheduledFor) : null;
    const isValidSchedule = Boolean(parsedSchedule && !isNaN(parsedSchedule.getTime()) && parsedSchedule > new Date());
    // Web-only essays always start as drafts: an explicit Publish to Web action makes them public.
    const initialStatus =
      effectiveDeliveryMode === 'WEB_ONLY' ? 'DRAFT' : isValidSchedule ? 'SCHEDULED' : 'DRAFT';
    const cleanIssueSlug = slug?.trim()
      ? slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-')
      : subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || `issue-${Date.now()}`;

    const broadcast = await prisma.newsletterBroadcast.create({
      data: {
        userId,
        gongId: resolvedGongId,
        knowledgeBaseId: validKbId,
        subject,
        slug: cleanIssueSlug,
        excerpt: excerpt?.trim() || null,
        seoDescription: seoDescription?.trim() || null,
        coverImageUrl: coverImageUrl?.trim() || null,
        body,
        status: initialStatus,
        deliveryMode: effectiveDeliveryMode,
        scheduledFor: isValidSchedule ? parsedSchedule : null,
        templateStyle: chosenStyle,
        isPublicArchive: effectiveDeliveryMode === 'WEB_ONLY' ? true : (isPublicArchive === undefined ? true : Boolean(isPublicArchive)),
        tagFilter: tagFilter?.trim() || null,
      },
      include: { gong: { select: { id: true, name: true, slug: true } } },
    });

    res.status(201).json(broadcast);
  } catch (error) { next(error); }
};

export const queueBroadcast = async (req: AuthRequest, res: Response) => {
  try {
    const result = await newsletterQueueService.queueBroadcast(req.params.id, req.user!.id);
    res.json({
      success: true,
      message: result.alreadyQueued
        ? 'Broadcast was already queued or sent; nothing new was queued.'
        : `Broadcast queued successfully with ${result.queuedCount} recipient(s). Sends will dispatch via bounded queue sweeps.`,
      queuedCount: result.queuedCount,
    });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to queue newsletter broadcast');
    res.status(400).json({ error: error.message || 'Failed to queue broadcast' });
  }
};

export const publishWebBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const broadcast = await prisma.newsletterBroadcast.findFirst({
      where: { id: req.params.id, userId },
      include: { gong: { select: { id: true, slug: true, name: true } } },
    });
    if (!broadcast) return res.status(404).json({ error: 'Broadcast not found' });
    if (broadcast.deliveryMode !== 'WEB_ONLY') {
      return res.status(400).json({ error: 'Only web-only essays can be published to the web archive. Queue email broadcasts instead.' });
    }
    if (broadcast.status !== 'DRAFT' && broadcast.status !== 'COMPLETED') {
      return res.status(400).json({ error: 'This issue cannot be published in its current state.' });
    }

    const wasDraft = broadcast.status !== 'COMPLETED';
    const published = !wasDraft
      ? broadcast
      : await prisma.newsletterBroadcast.update({
          where: { id: broadcast.id },
          data: { status: 'COMPLETED', isPublicArchive: true },
        });
    const settings = await prisma.userSettings.findUnique({
      where: { userId },
      select: { publicHandle: true, companyName: true },
    });
    const publicPath = broadcast.gong
      ? settings?.publicHandle
        ? `/g/${settings.publicHandle}/${broadcast.gong.slug}/issues/${published.slug || published.id}`
        : `/g/${broadcast.gong.id}/issues/${published.slug || published.id}`
      : null;

    if (wasDraft) {
      void Promise.resolve()
        .then(() =>
          prisma.productEvent.create({
            data: {
              userId,
              event: 'article_published',
              source: 'web_archive',
              properties: { broadcastId: published.id, slug: published.slug || null, gongId: broadcast.gong?.id || null } as any,
            },
          })
        )
        .catch(() => {});
      const baseUrl = typeof (req as any).get === 'function' ? resolveBaseUrl(req) : 'https://midas.pyrexxai.com';
      const cleanBody = cleanPublicIssueBody(broadcast.body, settings?.companyName || 'The Team');
      await webhookDispatchService.dispatch({
        userId,
        event: 'article.published',
        payload: {
          issueId: published.id,
          slug: published.slug || broadcast.slug || published.id,
          title: broadcast.subject,
          excerpt: broadcast.excerpt || '',
          seoDescription: broadcast.seoDescription || '',
          path: publicPath,
          url: publicPath ? `${baseUrl}${publicPath}` : null,
          contentHtml: renderMarkdownToHtml(cleanBody),
          publishedAt: new Date().toISOString(),
          gong: broadcast.gong ? { id: broadcast.gong.id, slug: broadcast.gong.slug, name: broadcast.gong.name } : null,
        },
      });
    }

    res.json({ success: true, broadcast: published, publicPath });
  } catch (error) { next(error); }
};

export const deleteBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.newsletterBroadcast.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const generateBroadcastVariants = async (req: AuthRequest, res: Response) => {
  try {
    const { gongId, topic, goal, contentType, sampleDraft, count } = req.body || {};
    if (!topic || typeof topic !== 'string' || !topic.trim()) {
      return res.status(400).json({ error: 'topic is required' });
    }
    const result = await skillsService.generatePersonalNewsletterVariants({
      userId: req.user!.id,
      gongId: gongId || null,
      topic: topic.trim(),
      goal: typeof goal === 'string' ? goal : undefined,
      contentType,
      sampleDraft: typeof sampleDraft === 'string' ? sampleDraft : undefined,
      count: Number(count) || 3,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not generate broadcast variants' });
  }
};

export const toggleFavoriteBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.newsletterBroadcast.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
      select: { id: true, isFavorite: true },
    });
    if (!existing) return res.status(404).json({ error: 'Broadcast not found' });
    const updated = await prisma.newsletterBroadcast.update({
      where: { id: existing.id },
      data: { isFavorite: !existing.isFavorite },
    });
    res.json(updated);
  } catch (err) { next(err); }
};

export const triggerNewsletterSweep = async (_req: AuthRequest, res: Response) => {
  try {
    const summary = await withCronLock('newsletter', () => newsletterQueueService.processNewsletterQueue());
    res.json({ success: true, summary });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
};

export const sendPreviewToSelf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const userEmail = req.user!.email;
    const { subject, body, templateStyle = 'card', gongId, gongName } = req.body || {};

    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Subject and body are required to send a preview' });
    }

    const [userSettings, artifacts, gong] = await Promise.all([
      prisma.userSettings.findUnique({
        where: { userId },
        include: { dedicatedNewsletterSender: { include: { domain: true } } },
      }),
      artifactService.getArtifactMapForUser(userId),
      gongId
        ? prisma.gong.findFirst({ where: { userId, id: String(gongId) }, include: { dedicatedSender: { include: { domain: true } } } })
        : Promise.resolve(null),
    ]);

    const appBaseUrl = process.env.APP_URL || 'https://midas-aem.vercel.app';
    const previewLead = { name: userEmail.split('@')[0], email: userEmail, company: userSettings?.companyName || 'Acme Corp', position: 'Founder' };

    const rawSubj = String(subject).replace(/\{\{gongName\}\}/gi, gongName || gong?.name || 'Weekly Dispatch');
    const rawBody = String(body)
      .replace(/\{\{gongName\}\}/gi, gongName || gong?.name || 'Weekly Dispatch')
      .replace(/\{\{complete_url\}\}/gi, `${appBaseUrl}/g/${gong?.slug || 'preview'}`)
      .replace(/\{\{resume_url\}\}/gi, `${appBaseUrl}/g/${gong?.slug || 'preview'}`);

    const { subject: pSubject, body: pBody } = personalisationService.personalise(
      previewLead,
      rawSubj,
      rawBody,
      null,
      gong?.dedicatedSender?.displayName || userSettings?.companyName || 'MIDAS Preview',
      undefined,
      { companyName: userSettings?.companyName, physicalAddress: userSettings?.physicalAddress, customOptOutText: userSettings?.customOptOutText, artifacts }
    );

    let activeSender: any = null;
    if (gong?.dedicatedSender?.status === 'active' && gong.dedicatedSender.domain?.status === 'active') {
      activeSender = await senderService.ensureSenderDailyReset(gong.dedicatedSender.id);
    } else if (userSettings?.dedicatedNewsletterSender?.status === 'active' && userSettings.dedicatedNewsletterSender.domain?.status === 'active') {
      activeSender = await senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
    } else {
      const candidate = await prisma.sender.findFirst({ where: { userId, status: 'active', domain: { status: 'active' } }, include: { domain: true } });
      if (candidate) activeSender = await senderService.ensureSenderDailyReset(candidate.id);
    }

    if (activeSender) {
      const sendRes = await emailService.sendEmailNow(
        { ...activeSender.domain, senderLocalPart: activeSender.localPart },
        userEmail,
        `[PREVIEW] ${pSubject}`,
        pBody.replace(/\n/g, '<br>'),
        pBody,
        `tc_preview_${Date.now()}`,
        activeSender.displayName || userSettings?.companyName || null,
        undefined,
        undefined,
        undefined,
        {
          brandName: userSettings?.companyName,
          brandInitials: userSettings?.brandInitials,
          brandColorHex: userSettings?.brandColorHex,
          logoUrl: userSettings?.logoUrl,
          brandingEnabled: userSettings?.brandingEnabled ?? true,
          templateStyle,
        }
      );

      if (!sendRes.success) throw new Error(sendRes.error || 'Preview dispatch rejected by ESP');
      return res.json({ success: true, via: `${activeSender.localPart}@${activeSender.domain.domainName}`, to: userEmail });
    }

    const sbRes = await sandboxService.sendSandboxTest({ userId, userEmail, toEmail: userEmail, subject: `[PREVIEW] ${pSubject}`, body: pBody });
    res.json({ success: true, via: `sandbox@${sbRes.sandboxDomain}`, to: userEmail });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not send preview email' });
  }
};

export const listGongs = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const rawGongs = await prisma.gong.findMany({
      where: { userId },
      include: {
        dedicatedSender: { select: { id: true, localPart: true, displayName: true, domain: { select: { domainName: true } } } },
        _count: { select: { recipients: true, broadcasts: true, captureSessions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const gongs = await Promise.all(
      rawGongs.map(async (g) => {
        if (!g.publishableKey) {
          return prisma.gong.update({
            where: { id: g.id },
            data: { publishableKey: generatePublishableKey() },
            include: {
              dedicatedSender: { select: { id: true, localPart: true, displayName: true, domain: { select: { domainName: true } } } },
              _count: { select: { recipients: true, broadcasts: true, captureSessions: true } },
            },
          });
        }
        return g;
      })
    );

    res.json({ gongs });
  } catch (error) { next(error); }
};

export const rotateGongPublishableKey = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.gong.findFirst({ where: { id: req.params.id, userId: req.user!.id }, select: { id: true } });
    if (!existing) return res.status(404).json({ error: 'Gong channel not found' });

    const updated = await prisma.gong.update({
      where: { id: req.params.id },
      data: { publishableKey: generatePublishableKey() },
    });
    res.json({ success: true, publishableKey: updated.publishableKey });
  } catch (error) { next(error); }
};

const GONG_WRITABLE_FIELDS = [
  'description', 'cadence', 'templateStyle', 'archiveEnabled', 'doubleOptInEnabled',
  'isPaidOnly', 'dodoProductId', 'priceUsdMonthly',
  'welcomeEmailEnabled', 'welcomeSubject', 'welcomeBody',
  'cartRecoveryEnabled', 'cartRecoveryMode', 'cartRecoveryDelayMinutes', 'cartRecoverySubject', 'cartRecoveryBody',
  'embedTheme', 'themeMode', 'accentColor', 'bgColor', 'textColor', 'buttonTextColor',
  'headline', 'subheadline', 'buttonText', 'successMessage', 'consentText',
] as const;

function cleanSlug(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');
}

export const createGong = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const parsed = GongInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Gong channel payload' });
    }

    const { name, slug, dedicatedSenderId, knowledgeBaseId, allowedOrigins, tags, showMidasBranding } = parsed.data;

    let planTier = 'SCOUT';
    try {
      const cfg = await planGuardService.assertGongCapacity(userId);
      planTier = cfg.tier;
    } catch (guardErr: any) {
      return res.status(403).json({ error: guardErr.message });
    }

    let validSenderId: string | null = null;
    if (dedicatedSenderId && dedicatedSenderId.trim()) {
      const sender = await prisma.sender.findFirst({ where: { id: dedicatedSenderId.trim(), userId }, select: { id: true } });
      if (!sender) return res.status(404).json({ error: 'Selected dedicated mailbox sender was not found on your account' });
      validSenderId = sender.id;
    }

    let validKbId: string | null = null;
    if (knowledgeBaseId && knowledgeBaseId.trim()) {
      const kb = await prisma.knowledgeBase.findFirst({ where: { id: knowledgeBaseId.trim(), userId }, select: { id: true } });
      if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
      validKbId = kb.id;
    }

    const data: any = {
      userId,
      name,
      slug: cleanSlug(slug || name),
      publishableKey: generatePublishableKey(),
      dedicatedSenderId: validSenderId,
      knowledgeBaseId: validKbId,
      allowedOrigins: Array.isArray(allowedOrigins) ? allowedOrigins.map((o) => o.trim()).filter(Boolean) : [],
      tags: Array.isArray(tags) ? tags.map((t) => t.trim()).filter(Boolean) : [],
      showMidasBranding: showMidasBranding === false && (planTier !== 'SCOUT' || req.user?.isAdmin) ? false : true,
    };
    for (const field of GONG_WRITABLE_FIELDS) {
      if ((parsed.data as any)[field] !== undefined) data[field] = (parsed.data as any)[field];
    }

    const gong = await prisma.gong.create({
      data,
      include: { dedicatedSender: { select: { id: true, localPart: true, displayName: true, domain: { select: { domainName: true } } } } },
    });
    res.status(201).json({ success: true, gong });
  } catch (error: any) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'A Gong with this slug already exists' });
    next(error);
  }
};

export const updateGong = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const parsed = GongInputSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Gong update fields' });
    }

    const data: Record<string, any> = {};
    if (parsed.data.name) data.name = parsed.data.name;
    if (parsed.data.slug) data.slug = cleanSlug(parsed.data.slug);
    if (Array.isArray(parsed.data.allowedOrigins)) {
      data.allowedOrigins = parsed.data.allowedOrigins.map((o) => o.trim()).filter(Boolean);
    }
    if (Array.isArray(parsed.data.tags)) {
      data.tags = parsed.data.tags.map((t) => t.trim()).filter(Boolean);
    }
    if (parsed.data.showMidasBranding !== undefined) {
      if (parsed.data.showMidasBranding === false && !req.user?.isAdmin) {
        const sub = await planGuardService.getOrInitSubscription(userId);
        if (sub.config.tier === 'SCOUT' && !sub.isAdmin) {
          return res.status(403).json({
            error: 'Removing the "Powered by MIDAS" badge requires Chief ($35/mo) or Syndicate ($99/mo).',
          });
        }
      }
      data.showMidasBranding = Boolean(parsed.data.showMidasBranding);
    }

    if (parsed.data.dedicatedSenderId !== undefined) {
      if (!parsed.data.dedicatedSenderId) {
        data.dedicatedSenderId = null;
      } else {
        const sender = await prisma.sender.findFirst({ where: { id: parsed.data.dedicatedSenderId.trim(), userId }, select: { id: true } });
        if (!sender) return res.status(404).json({ error: 'Selected dedicated mailbox sender was not found on your account' });
        data.dedicatedSenderId = sender.id;
      }
    }

    if (parsed.data.knowledgeBaseId !== undefined) {
      if (!parsed.data.knowledgeBaseId) {
        data.knowledgeBaseId = null;
      } else {
        const kb = await prisma.knowledgeBase.findFirst({ where: { id: parsed.data.knowledgeBaseId.trim(), userId }, select: { id: true } });
        if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
        data.knowledgeBaseId = kb.id;
      }
    }

    for (const field of GONG_WRITABLE_FIELDS) {
      if ((parsed.data as any)[field] !== undefined) data[field] = (parsed.data as any)[field];
    }

    const result = await prisma.gong.updateMany({ where: { id, userId }, data });
    if (result.count === 0) return res.status(404).json({ error: 'Gong channel not found' });

    const gong = await prisma.gong.findUnique({
      where: { id },
      include: { dedicatedSender: { select: { id: true, localPart: true, displayName: true, domain: { select: { domainName: true } } } } },
    });
    res.json({ success: true, gong });
  } catch (error: any) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'A Gong with this slug already exists' });
    next(error);
  }
};

export const deleteGong = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.gong.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    res.json({ success: true });
  } catch (error) { next(error); }
};