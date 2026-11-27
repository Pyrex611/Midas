import { Response, NextFunction } from 'express';
import multer from 'multer';
import Papa from 'papaparse';
import crypto from 'crypto';
import prisma from '../lib/prisma';
import { isEmailBlocked } from '../lib/blocklist';
import { generatePublishableKey } from '../lib/apiKeys';
import { AuthRequest } from '../middleware/auth.middleware';
import { newsletterQueueService } from '../services/newsletterQueue.service';
import { planGuardService } from '../services/billing/planGuard.service';
import { emailService } from '../services/email.service';
import { personalisationService } from '../services/personalisation.service';
import { senderService } from '../services/sender.service';
import { artifactService } from '../services/artifact.service';
import { sandboxService } from '../services/sandbox.service';
import { logger } from '../config/logger';

const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });
const VALID_TEMPLATE_STYLES = ['card', 'editorial', 'minimal', 'plain'] as const;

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
    ] = await Promise.all([
      prisma.newsletterRecipient.count({ where: { userId, status: 'SUBSCRIBED' } }),
      prisma.newsletterRecipient.count({ where: { userId, status: 'UNSUBSCRIBED' } }),
      prisma.newsletterRecipient.count({ where: { userId, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.newsletterBroadcast.count({ where: { userId } }),
      prisma.newsletterQueueItem.count({ where: { userId, status: 'SENT' } }),
      prisma.captureSession.count({ where: { userId } }),
      prisma.captureSession.count({ where: { userId, recoverySentAt: { not: null } } }),
      prisma.captureSession.count({ where: { userId, status: 'RECOVERED' } }),
    ]);

    const churnRate = totalSubscribers > 0
      ? Number(((unsubscribedCount / (totalSubscribers + unsubscribedCount)) * 100).toFixed(1))
      : 0;

    const recoveryRate = recoveriesSent > 0
      ? Number(((recoveredSubscribers / recoveriesSent) * 100).toFixed(1))
      : 0;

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
      const rows = recipients.map(r => {
        const cleanTags = (r.tags || []).join(';');
        const safeName = (r.name || '').replace(/"/g, '""');
        return `"${r.id}","${r.email}","${safeName}","${r.status}","${r.source}","${cleanTags}","${r.createdAt.toISOString()}"`;
      }).join('\n');

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="subscribers-export.csv"');
      return res.send(header + rows);
    }

    res.json(recipients);
  } catch (error) { next(error); }
};

export const listRecipients = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const page = parseInt(req.query.page as string || '1', 10);
    const pageSize = parseInt(req.query.pageSize as string || '20', 10);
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

export const addRecipient = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { email, name, tags, gongId } = req.body;

    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required' });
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
        where: {
          userId,
          OR: [{ id: gongId.trim() }, { slug: gongId.trim().toLowerCase() }],
        },
        select: { id: true },
      });
      if (gong) resolvedGongId = gong.id;
    }

    const unsubToken = crypto.randomBytes(16).toString('hex');
    const cleanTags = Array.isArray(tags) ? tags.map(t => String(t).trim()).filter(Boolean) : [];

    const recipient = await prisma.newsletterRecipient.upsert({
      where: {
        userId_email: { userId, email: cleanEmail },
      },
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
        create: {
          gongId: resolvedGongId,
          recipientId: recipient.id,
          cadence: recipient.cadence,
          status: 'SUBSCRIBED',
        },
      });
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
        email: string;
        name: string | null;
        userId: string;
        source: string;
        status: string;
        tags: string[];
        unsubscribeToken: string;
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
        if (isEmailBlocked(email, blocklist)) continue;

        validRecipients.push({
          email,
          name: name || null,
          userId,
          source: 'import',
          status: 'SUBSCRIBED',
          tags: rowTags,
          unsubscribeToken: crypto.randomBytes(16).toString('hex'),
        });
      }

      const uniqueEmails: string[] = Array.from(new Set<string>(validRecipients.map((r) => r.email)));
      const existingRows = uniqueEmails.length > 0
        ? await prisma.newsletterRecipient.findMany({
            where: { userId, email: { in: uniqueEmails } },
            select: { email: true },
          })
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
      const CHUNK = 500;
      for (let i = 0; i < validRecipients.length; i += CHUNK) {
        const batch = validRecipients.slice(i, i + CHUNK);
        const r = await prisma.newsletterRecipient.createMany({
          data: batch,
          skipDuplicates: true,
        });
        insertedCount += r.count;
      }

      res.status(201).json({ success: true, totalRows: rows.length, importedCount: insertedCount });
    } catch (error) { next(error); }
  },
];

export const deleteRecipient = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    await prisma.newsletterRecipient.deleteMany({ where: { id, userId } });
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

    const enriched = await Promise.all(
      broadcasts.map(async (b) => {
        const [sent, failed, pending] = await Promise.all([
          prisma.newsletterQueueItem.count({ where: { broadcastId: b.id, status: 'SENT' } }),
          prisma.newsletterQueueItem.count({ where: { broadcastId: b.id, status: 'FAILED' } }),
          prisma.newsletterQueueItem.count({ where: { broadcastId: b.id, status: { in: ['PENDING', 'PROCESSING'] } } }),
        ]);

        return {
          ...b,
          metrics: { sent, failed, pending, total: b._count.queueItems },
        };
      })
    );

    res.json(enriched);
  } catch (error) { next(error); }
};

export const createBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { subject, body, tagFilter, gongId, templateStyle, knowledgeBaseId, isPublicArchive } = req.body;

    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Subject and body are required' });
    }

    let resolvedGongId: string | null = null;
    let defaultTemplateStyle: string = 'card';

    if (gongId && typeof gongId === 'string' && gongId.trim()) {
      const gong = await prisma.gong.findFirst({
        where: {
          userId,
          OR: [{ id: gongId.trim() }, { slug: gongId.trim().toLowerCase() }],
        },
        select: { id: true, templateStyle: true },
      });
      if (!gong) return res.status(404).json({ error: 'Selected Gong channel not found' });
      resolvedGongId = gong.id;
      defaultTemplateStyle = gong.templateStyle || 'card';
    }

    let validKbId: string | null = null;
    if (knowledgeBaseId && typeof knowledgeBaseId === 'string' && knowledgeBaseId.trim()) {
      const kb = await prisma.knowledgeBase.findFirst({
        where: { id: knowledgeBaseId.trim(), userId },
        select: { id: true },
      });
      if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
      validKbId = kb.id;
    }

    const chosenStyle = VALID_TEMPLATE_STYLES.includes(templateStyle) ? templateStyle : defaultTemplateStyle;

    const broadcast = await prisma.newsletterBroadcast.create({
      data: {
        userId,
        gongId: resolvedGongId,
        knowledgeBaseId: validKbId,
        subject: subject.trim(),
        body: body.trim(),
        status: 'DRAFT',
        templateStyle: chosenStyle,
        isPublicArchive: isPublicArchive === undefined ? true : Boolean(isPublicArchive),
        tagFilter: tagFilter?.trim() || null,
      },
      include: {
        gong: { select: { id: true, name: true, slug: true } },
      },
    });

    res.status(201).json(broadcast);
  } catch (error) { next(error); }
};

export const queueBroadcast = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const result = await newsletterQueueService.queueBroadcast(id, userId);
    res.json({
      success: true,
      message: `Broadcast queued successfully with ${result.queuedCount} recipient(s). Sends will dispatch via bounded queue sweeps.`,
      queuedCount: result.queuedCount,
    });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to queue newsletter broadcast');
    res.status(400).json({ error: error.message || 'Failed to queue broadcast' });
  }
};

export const deleteBroadcast = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.newsletterBroadcast.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    res.json({ success: true });
  } catch (error) { next(error); }
};

export const triggerNewsletterSweep = async (_req: AuthRequest, res: Response) => {
  try {
    const summary = await newsletterQueueService.processNewsletterQueue();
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
        ? prisma.gong.findFirst({
            where: { userId, id: String(gongId) },
            include: { dedicatedSender: { include: { domain: true } } },
          })
        : Promise.resolve(null),
    ]);

    const appBaseUrl = process.env.APP_URL || 'https://midas-aem.vercel.app';
    const previewLead = {
      name: userEmail.split('@')[0],
      email: userEmail,
      company: userSettings?.companyName || 'Acme Corp',
      position: 'Founder',
    };

    const rawSubj = String(subject)
      .replace(/\{\{gongName\}\}/gi, gongName || gong?.name || 'Weekly Dispatch');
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
      {
        companyName: userSettings?.companyName,
        physicalAddress: userSettings?.physicalAddress,
        customOptOutText: userSettings?.customOptOutText,
        artifacts,
      }
    );

    let activeSender: any = null;
    if (gong?.dedicatedSender?.status === 'active' && gong.dedicatedSender.domain?.status === 'active') {
      activeSender = await senderService.ensureSenderDailyReset(gong.dedicatedSender.id);
    } else if (
      userSettings?.dedicatedNewsletterSender?.status === 'active' &&
      userSettings.dedicatedNewsletterSender.domain?.status === 'active'
    ) {
      activeSender = await senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
    } else {
      const candidate = await prisma.sender.findFirst({
        where: { userId, status: 'active', domain: { status: 'active' } },
        include: { domain: true },
      });
      if (candidate) {
        activeSender = await senderService.ensureSenderDailyReset(candidate.id);
      }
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

      if (!sendRes.success) {
        throw new Error(sendRes.error || 'Preview dispatch rejected by ESP');
      }

      return res.json({
        success: true,
        via: `${activeSender.localPart}@${activeSender.domain.domainName}`,
        to: userEmail,
      });
    }

    // Fallback to Zero-Setup Sandbox if user has no domain connected yet
    const sbRes = await sandboxService.sendSandboxTest({
      userId,
      userEmail,
      toEmail: userEmail,
      subject: `[PREVIEW] ${pSubject}`,
      body: pBody,
    });

    res.json({
      success: true,
      via: `sandbox@${sbRes.sandboxDomain}`,
      to: userEmail,
    });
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
        dedicatedSender: {
          select: {
            id: true,
            localPart: true,
            displayName: true,
            domain: { select: { domainName: true } },
          },
        },
        _count: { select: { recipients: true, broadcasts: true, captureSessions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Self-heal publishableKey for legacy Gongs created prior to migration
    const gongs = await Promise.all(
      rawGongs.map(async (g) => {
        if (!g.publishableKey) {
          const pk = generatePublishableKey();
          return prisma.gong.update({
            where: { id: g.id },
            data: { publishableKey: pk },
            include: {
              dedicatedSender: {
                select: {
                  id: true,
                  localPart: true,
                  displayName: true,
                  domain: { select: { domainName: true } },
                },
              },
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
    const userId = req.user!.id;
    const { id } = req.params;

    const existing = await prisma.gong.findFirst({ where: { id, userId }, select: { id: true } });
    if (!existing) return res.status(404).json({ error: 'Gong channel not found' });

    const updated = await prisma.gong.update({
      where: { id },
      data: { publishableKey: generatePublishableKey() },
    });

    res.json({ success: true, publishableKey: updated.publishableKey });
  } catch (error) { next(error); }
};

const GONG_WRITABLE_FIELDS = [
  'description',
  'cadence',
  'templateStyle',
  'archiveEnabled',
  'welcomeEmailEnabled',
  'welcomeSubject',
  'welcomeBody',
  'cartRecoveryEnabled',
  'cartRecoveryMode',
  'cartRecoveryDelayMinutes',
  'cartRecoverySubject',
  'cartRecoveryBody',
  'embedTheme',
  'themeMode',
  'accentColor',
  'bgColor',
  'textColor',
  'buttonTextColor',
  'headline',
  'subheadline',
  'buttonText',
  'successMessage',
] as const;

function cleanSlug(raw: string): string {
  return raw.toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');
}

export const createGong = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { name, slug, dedicatedSenderId, knowledgeBaseId, allowedOrigins, tags, showMidasBranding } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Gong channel name is required' });

    let planTier = 'SCOUT';
    try {
      const cfg = await planGuardService.assertGongCapacity(userId);
      planTier = cfg.tier;
    } catch (guardErr: any) {
      return res.status(403).json({ error: guardErr.message });
    }

    let validSenderId: string | null = null;
    if (dedicatedSenderId && typeof dedicatedSenderId === 'string' && dedicatedSenderId.trim()) {
      const sender = await prisma.sender.findFirst({
        where: { id: dedicatedSenderId.trim(), userId },
        select: { id: true },
      });
      if (!sender) return res.status(404).json({ error: 'Selected dedicated mailbox sender was not found on your account' });
      validSenderId = sender.id;
    }

    let validKbId: string | null = null;
    if (knowledgeBaseId && typeof knowledgeBaseId === 'string' && knowledgeBaseId.trim()) {
      const kb = await prisma.knowledgeBase.findFirst({
        where: { id: knowledgeBaseId.trim(), userId },
        select: { id: true },
      });
      if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
      validKbId = kb.id;
    }

    const data: any = {
      userId,
      name: name.trim(),
      slug: cleanSlug(slug || name),
      publishableKey: generatePublishableKey(),
      dedicatedSenderId: validSenderId,
      knowledgeBaseId: validKbId,
      allowedOrigins: Array.isArray(allowedOrigins)
        ? allowedOrigins.map((o: any) => String(o).trim()).filter(Boolean)
        : [],
      tags: Array.isArray(tags) ? tags.map((t: any) => String(t).trim()).filter(Boolean) : [],
      // White-label hide toggle only permitted on paid plans or admin
      showMidasBranding:
        showMidasBranding === false && (planTier !== 'SCOUT' || req.user?.isAdmin) ? false : true,
    };
    for (const field of GONG_WRITABLE_FIELDS) {
      if (req.body[field] !== undefined) data[field] = req.body[field];
    }

    const gong = await prisma.gong.create({
      data,
      include: {
        dedicatedSender: {
          select: {
            id: true,
            localPart: true,
            displayName: true,
            domain: { select: { domainName: true } },
          },
        },
      },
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
    const data: Record<string, any> = {};

    if (req.body.name?.trim()) data.name = req.body.name.trim();
    if (req.body.slug) data.slug = cleanSlug(req.body.slug);

    if (Array.isArray(req.body.allowedOrigins)) {
      data.allowedOrigins = req.body.allowedOrigins.map((o: any) => String(o).trim()).filter(Boolean);
    }
    if (Array.isArray(req.body.tags)) {
      data.tags = req.body.tags.map((t: any) => String(t).trim()).filter(Boolean);
    }
    if (req.body.showMidasBranding !== undefined) {
      if (req.body.showMidasBranding === false && !req.user?.isAdmin) {
        const sub = await planGuardService.getOrInitSubscription(userId);
        if (sub.config.tier === 'SCOUT' && !sub.isAdmin) {
          return res.status(403).json({
            error: 'Removing the "Powered by MIDAS" badge requires Chief ($35/mo) or Syndicate ($99/mo).',
          });
        }
      }
      data.showMidasBranding = Boolean(req.body.showMidasBranding);
    }

    if (req.body.dedicatedSenderId !== undefined) {
      if (!req.body.dedicatedSenderId) {
        data.dedicatedSenderId = null;
      } else {
        const sender = await prisma.sender.findFirst({
          where: { id: String(req.body.dedicatedSenderId).trim(), userId },
          select: { id: true },
        });
        if (!sender) return res.status(404).json({ error: 'Selected dedicated mailbox sender was not found on your account' });
        data.dedicatedSenderId = sender.id;
      }
    }

    if (req.body.knowledgeBaseId !== undefined) {
      if (!req.body.knowledgeBaseId) {
        data.knowledgeBaseId = null;
      } else {
        const kb = await prisma.knowledgeBase.findFirst({
          where: { id: String(req.body.knowledgeBaseId).trim(), userId },
          select: { id: true },
        });
        if (!kb) return res.status(404).json({ error: 'Selected Knowledge Base not found' });
        data.knowledgeBaseId = kb.id;
      }
    }

    for (const field of GONG_WRITABLE_FIELDS) {
      if (req.body[field] !== undefined) data[field] = req.body[field];
    }

    const result = await prisma.gong.updateMany({ where: { id, userId }, data });
    if (result.count === 0) return res.status(404).json({ error: 'Gong channel not found' });

    const gong = await prisma.gong.findUnique({
      where: { id },
      include: {
        dedicatedSender: {
          select: {
            id: true,
            localPart: true,
            displayName: true,
            domain: { select: { domainName: true } },
          },
        },
      },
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