import crypto from 'crypto';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { isEmailBlocked, normalizeSuppressionScope } from '../lib/blocklist';
import { getInfraOrigin } from '../lib/urls';
import { generatePublishableKey } from '../lib/apiKeys';
import { planGuardService } from './billing/planGuard.service';
import { sandboxService } from './sandbox.service';
import { artifactService } from './artifact.service';
import { eventTriggerService } from './eventTrigger.service';
import { signalService } from './signal.service';
import { skillsService } from './skills.service';
import { complianceService } from './compliance.service';
import { personalisationService } from './personalisation.service';
import { newsletterQueueService } from './newsletterQueue.service';
import { emailQueueService } from './emailQueue.service';
import { withCronLock } from '../lib/cronLock';
import { reconcileCampaignQueue } from './queueReconciliation.service';
import { claimSenderDailySlot } from '../lib/senderQuota';
import { dispatchOutboundEmail } from '../lib/outboundDispatch';
import { senderService } from './sender.service';
import { approvalService } from './approval.service';
import { articleService } from './article.service';
import { imageGenerationService } from './imageGeneration.service';
import { sequenceService } from './sequence.service';
import { githubAppService } from './githubApp.service';
import { transactionalService } from './transactional.service';
import { recordWorkspaceAudit } from '../lib/workspaceAudit';
import { isIntegrationPreset } from './billing/plans';
import { normalizeRepoFullName } from '../lib/githubRepo';
import { logger } from '../config/logger';
import { MCP_TOOLS, McpToolDef } from '../registry';

export interface McpActor {
  userId: string;
  userEmail: string;
  scopes?: string[];
  baseUrl: string;
  /** True only when a person confirmed in the dashboard. Outside agents never set this. */
  humanConfirmed?: boolean;
}

async function auditMcpDraft(actorId: string, campaignId: string, action: string, draftId: string, metadata: Record<string, any> = {}) {
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { userId: true } });
    const workspace = await prisma.workspace.findUnique({ where: { ownerId: campaign?.userId || actorId }, select: { id: true } });
    if (workspace?.id) {
      await recordWorkspaceAudit({ workspaceId: workspace.id, actorId, action, targetType: 'draft', targetId: draftId, metadata: { campaignId, ...metadata } });
    }
  } catch {}
}

export class McpService {
  private hasScope(scopes: string[] | undefined, tool: McpToolDef): boolean {
    if (!scopes) return true;
    if (scopes.includes('*')) return true;
    const candidates = [tool.requiredScope, ...(tool.fallbackScopes || [])];
    return candidates.some((reqScope) => {
      if (scopes.includes(reqScope)) return true;
      const [domain] = reqScope.split(':');
      return scopes.includes(`${domain}:*`);
    });
  }

  public hasToolPermission(toolName: string, scopes?: string[]): boolean {
    const tool = MCP_TOOLS.find((t) => t.name === toolName);
    if (!tool) return true;
    return this.hasScope(scopes, tool);
  }

  public listTools() {
    return MCP_TOOLS.map(({ name, title, description, annotations, inputSchema, outputSchema }) => ({
      name,
      title,
      description,
      annotations,
      inputSchema,
      ...(outputSchema ? { outputSchema } : {}),
    }));
  }

  private async resolveGong(userId: string, idOrSlug?: string) {
    if (!idOrSlug) return null;
    const clean = String(idOrSlug).trim();
    return prisma.gong.findFirst({
      where: { userId, OR: [{ id: clean }, { slug: clean.toLowerCase() }] },
    });
  }

  private async loadIntegrationPlanJob(userId: string, planId: unknown) {
    const id = typeof planId === 'string' ? planId.trim() : '';
    if (!id) return null;
    const job = await prisma.agentJob.findFirst({ where: { id, userId } });
    if (!job || job.status !== 'DONE' || !job.result) return null;
    const input = job.input && typeof job.input === 'object' ? (job.input as Record<string, any>) : {};
    if (input.kind !== 'github_plan_pr') return null;
    const plan = job.result as any;
    if (
      !plan ||
      typeof plan !== 'object' ||
      typeof plan.planToken !== 'string' ||
      !Array.isArray(plan.files) ||
      plan.files.length === 0
    ) {
      return null;
    }
    const repoFullName = normalizeRepoFullName(input.repoFullName);
    if (!repoFullName) return null;
    return { job, input: { ...input, repoFullName }, plan };
  }

  public async callTool(name: string, args: Record<string, any> = {}, actor: McpActor) {
    const tool = MCP_TOOLS.find((t) => t.name === name);
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown MCP tool "${name}"` }] };
    if (!this.hasScope(actor.scopes, tool)) {
      return { isError: true, content: [{ type: 'text', text: `Forbidden: credentials lack required scope "${tool.requiredScope}".` }] };
    }

    // Outside agents cannot approve their own sends or repository changes: a person must approve in the dashboard first.
    const needsApproval = args.confirmSend === true && !actor.humanConfirmed
      && ((name === 'midas_control_campaign' && args.action === 'dispatch_now') || name === 'midas_publish_newsletter_issue' || name === 'midas_reply_inbox_thread' || name === 'midas_open_website_integration_pr' || name === 'midas_enroll_leads' || name === 'midas_send_transactional_email');
    let preloadedGithubPlan: { job: any; input: any; plan: any } | null = null;
    if (needsApproval) {
      let summary = `${name.replace('midas_', '').replace(/_/g, ' ')} ${JSON.stringify({ ...args, confirmSend: undefined, approvalId: undefined }).slice(0, 160)}`;
      if (name === 'midas_open_website_integration_pr') {
        preloadedGithubPlan = await this.loadIntegrationPlanJob(actor.userId, args.planId);
        if (!preloadedGithubPlan) {
          return { isError: true, content: [{ type: 'text', text: 'Integration plan not found, not ready, or not owned by this workspace. Run midas_plan_website_integration first.' }] };
        }
        const planPreset = preloadedGithubPlan.plan.preset || preloadedGithubPlan.input.preset || 'integration';
        summary = `open a GitHub pull request for ${preloadedGithubPlan.input.repoFullName} (${planPreset}, ${preloadedGithubPlan.plan.files.length} file(s), plan ${String(args.planId).slice(0, 32)})`;
      }
      const check = await approvalService.check(actor.userId, name, args, summary);
      if (check.ok === false) {
        return { isError: false, content: [{ type: 'text', text: check.message }], structuredContent: { requiresApproval: true, approvalId: check.approvalId } };
      }
    }

    try {
      let result: any;

      switch (name) {
        case 'midas_list_gongs': {
          const gongs = await prisma.gong.findMany({
            where: { userId: actor.userId },
            include: { _count: { select: { recipients: true, broadcasts: true } } },
            orderBy: { createdAt: 'desc' },
          });
          result = { gongs };
          break;
        }

        case 'midas_list_broadcasts': {
          let gongIdFilter: string | undefined;
          if (args.gongId) {
            const g = await this.resolveGong(actor.userId, args.gongId);
            gongIdFilter = g?.id || String(args.gongId);
          }
          const broadcasts = await prisma.newsletterBroadcast.findMany({
            where: {
              userId: actor.userId,
              ...(gongIdFilter ? { gongId: gongIdFilter } : {}),
              ...(args.status ? { status: String(args.status) } : {}),
            },
            include: { gong: { select: { id: true, name: true, slug: true } } },
            orderBy: { createdAt: 'desc' },
            take: 40,
          });
          result = { broadcasts };
          break;
        }

        case 'midas_list_subscribers': {
          const gong = args.gongId ? await this.resolveGong(actor.userId, args.gongId) : null;
          const subscribers = await prisma.newsletterRecipient.findMany({
            where: {
              userId: actor.userId,
              ...(args.status ? { status: String(args.status) } : {}),
              ...(gong ? { gongId: gong.id } : {}),
              ...(args.tag ? { tags: { has: String(args.tag) } } : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: Math.min(100, Number(args.limit) || 30),
          });
          result = { subscribers };
          break;
        }

        case 'midas_list_campaigns': {
          const campaigns = await prisma.campaign.findMany({
            where: { userId: actor.userId },
            include: { _count: { select: { leads: true, drafts: true, pendingEmails: true, emails: true } } },
            orderBy: { createdAt: 'desc' },
            take: 30,
          });
          result = { campaigns };
          break;
        }

        case 'midas_list_leads': {
          const leads = await prisma.lead.findMany({
            where: {
              userId: actor.userId,
              ...(args.campaignId ? { campaignId: String(args.campaignId) } : {}),
              ...(args.status ? { status: String(args.status) } : {}),
            },
            orderBy: { createdAt: 'desc' },
            take: Math.min(100, Number(args.limit) || 30),
          });
          result = { leads };
          break;
        }

        case 'midas_list_domains_senders': {
          const domains = await prisma.domain.findMany({
            where: { userId: actor.userId },
            select: {
              id: true,
              domainName: true,
              status: true,
              espProvider: true,
              bounceRate: true,
              complaintRate: true,
              sendTestPassedAt: true,
              senders: {
                select: { id: true, localPart: true, displayName: true, status: true, dailyLimit: true, sentCountToday: true, warmupDay: true },
              },
            },
            orderBy: { createdAt: 'desc' },
          });
          result = { domains };
          break;
        }

        case 'midas_list_knowledge_bases': {
          const knowledgeBases = await prisma.knowledgeBase.findMany({
            where: { userId: actor.userId },
            include: { resources: { select: { id: true, title: true, sourceType: true, isActive: true } } },
            orderBy: { createdAt: 'desc' },
          });
          result = { knowledgeBases };
          break;
        }

        case 'midas_list_artifacts': {
          const artifacts = await artifactService.listArtifacts(actor.userId, {
            campaignId: args.campaignId ? String(args.campaignId) : undefined,
            gongId: args.gongId ? String(args.gongId) : undefined,
            broadcastId: args.broadcastId ? String(args.broadcastId) : undefined,
          });
          result = { artifacts };
          break;
        }

        case 'midas_list_inbox_threads': {
          const threads = await prisma.lead.findMany({
            where: {
              userId: actor.userId,
              OR: [
                { status: 'REPLIED' },
                { status: 'CONTACTED' },
                { status: 'FOLLOW_UP', outreachStatus: 'OOO_FROZEN' },
              ],
              sentEmails: { some: {} },
            },
            include: {
              campaign: { select: { id: true, name: true } },
              sentEmails: {
                orderBy: { sentAt: 'desc' },
                take: 3,
                select: { id: true, subject: true, body: true, isIncoming: true, intent: true, sentiment: true, sentAt: true },
              },
            },
            orderBy: { updatedAt: 'desc' },
            take: Math.min(50, Number(args.limit) || 20),
          });
          result = { threads };
          break;
        }

        case 'midas_create_gong_channel': {
          const rawName = String(args.name || '').trim();
          if (!rawName) throw new Error('name is required');
          await planGuardService.assertGongCapacity(actor.userId);
          const slug = String(args.slug || rawName).toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');
          const gong = await prisma.gong.create({
            data: {
              userId: actor.userId,
              name: rawName,
              slug,
              description: args.description ? String(args.description).trim() : null,
              publishableKey: generatePublishableKey(),
              cadence: ['daily', 'weekly', 'biweekly', 'monthly'].includes(args.cadence) ? args.cadence : 'weekly',
              welcomeEmailEnabled: Boolean(args.welcomeEmailEnabled),
              welcomeSubject: args.welcomeSubject ? String(args.welcomeSubject).trim() : null,
              welcomeBody: args.welcomeBody ? String(args.welcomeBody).trim() : null,
            },
          });
          result = { success: true, gong };
          break;
        }

        case 'midas_get_embed_snippet': {
          const gongSlug = String(args.gongSlug || '').trim();
          if (!gongSlug) throw new Error('gongSlug is required');
          const gong = await this.resolveGong(actor.userId, gongSlug);
          const resolvedSlug = gong?.slug || gongSlug;
          const pubKey = gong?.publishableKey || 'midas_pk_YOUR_GONG_KEY';
          const headline = String(args.headline || gong?.headline || 'Join our newsletter');
          const themeMode = String(args.themeMode || gong?.themeMode || 'match-host');
          const origin = env.PUBLIC_APP_URL || actor.baseUrl || env.APP_URL || 'https://midas.pyrexxai.com';

          result = {
            gongSlug: resolvedSlug,
            publishableKey: pubKey,
            htmlModalSnippet: `<script src="${origin}/api/public/town-crier/widget.js" async></script>\n<button data-town-crier-modal data-key="${pubKey}" data-gong="${resolvedSlug}" data-theme-mode="${themeMode}" data-headline="${headline}">Subscribe</button>`,
            nextjsProxyHandler: `// app/api/midas/subscribe/route.ts\nexport { POST } from '@midas-aem/client/next';`,
            reactSnippet: `import { MidasModal } from '@midas-aem/client/react';\n\n<MidasModal endpoint="/api/midas/subscribe" gongId="${resolvedSlug}" themeMode="${themeMode}" headline="${headline}">Subscribe</MidasModal>`,
          };
          break;
        }

        case 'midas_subscribe_contact': {
          const email = String(args.email || '').trim().toLowerCase();
          if (!email || !email.includes('@')) throw new Error('Valid email is required');
          const blocklist = await prisma.blocklist.findMany({ where: { userId: actor.userId } });
          if (isEmailBlocked(email, blocklist, 'newsletter')) throw new Error('Recipient email matches workspace blocklist');

          const existing = await prisma.newsletterRecipient.findUnique({
            where: { userId_email: { userId: actor.userId, email } },
            select: { id: true, status: true },
          });
          // Opted-out or bounced addresses are never revived by a fresh subscribe call.
          if (existing?.status === 'UNSUBSCRIBED' || existing?.status === 'BOUNCED') {
            throw new Error('Recipient has unsubscribed or bounced and cannot be resubscribed');
          }
          if (!existing) await planGuardService.assertSubscriberCapacity(actor.userId, 1);

          const gong = args.gongSlug ? await this.resolveGong(actor.userId, args.gongSlug) : null;

          const subscriber = await prisma.newsletterRecipient.upsert({
            where: { userId_email: { userId: actor.userId, email } },
            update: { name: args.name ? String(args.name).trim() : undefined, cadence: args.cadence || undefined, status: 'SUBSCRIBED', ...(gong ? { gongId: gong.id } : {}) },
            create: {
              userId: actor.userId, email, name: args.name ? String(args.name).trim() : null,
              cadence: args.cadence || 'weekly', gongId: gong?.id || null, source: 'mcp', status: 'SUBSCRIBED',
              tags: Array.isArray(args.tags) ? args.tags.map(String) : ['mcp'],
              unsubscribeToken: crypto.randomBytes(16).toString('hex'),
            },
          });

          if (gong) {
            await prisma.gongSubscription.upsert({
              where: { gongId_recipientId: { gongId: gong.id, recipientId: subscriber.id } },
              update: { status: 'SUBSCRIBED', cadence: subscriber.cadence },
              create: { gongId: gong.id, recipientId: subscriber.id, status: 'SUBSCRIBED', cadence: subscriber.cadence },
            });
            await sequenceService
              .enrolForGongRecipient(actor.userId, gong.id, subscriber.id)
              .catch((err) => logger.warn({ err: err?.message, gongId: gong.id, recipientId: subscriber.id }, '[SEQUENCES] Enrolment from MCP failed'));
          }
          result = { success: true, subscriber };
          break;
        }

        case 'midas_draft_newsletter_issue': {
          const gong = args.gongIdOrSlug ? await this.resolveGong(actor.userId, args.gongIdOrSlug) : null;
          let subject = args.subject ? String(args.subject).trim() : '';
          let body = args.body ? String(args.body).trim() : '';
          let slug = args.slug ? String(args.slug).toLowerCase().trim() : '';
          let excerpt = args.excerpt ? String(args.excerpt).trim() : '';
          let seoDescription = args.seoDescription ? String(args.seoDescription).trim() : '';

          if (args.topic && (!subject || !body)) {
            const gen = await skillsService.generatePersonalNewsletterVariants({
              userId: actor.userId,
              gongId: gong?.id || null,
              topic: String(args.topic),
              contentType: args.deliveryMode === 'WEB_ONLY' ? 'editorial_essay' : 'personal_newsletter',
              count: 1,
            });
            const v = gen.variants[0];
            if (v) {
              subject = subject || v.subject;
              body = body || v.body;
              slug = slug || v.slug;
              excerpt = excerpt || v.excerpt;
              seoDescription = seoDescription || v.seoDescription;
            }
          }

          if (!subject || !body) throw new Error('Provide either topic or both subject and body');
          if (!slug) {
            slug = subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || `issue-${Date.now()}`;
          }

          const broadcast = await prisma.newsletterBroadcast.create({
            data: {
              userId: actor.userId,
              gongId: gong?.id || null,
              subject,
              slug,
              excerpt: excerpt || body.slice(0, 160),
              seoDescription: seoDescription || body.slice(0, 155),
              coverImageUrl: args.coverImageUrl ? String(args.coverImageUrl).trim() : null,
              body,
              status: 'DRAFT',
              deliveryMode: args.deliveryMode === 'WEB_ONLY' ? 'WEB_ONLY' : 'EMAIL_AND_WEB',
              templateStyle: args.templateStyle || gong?.templateStyle || 'card',
              isPublicArchive: true,
            },
          });

          result = { success: true, broadcast };
          break;
        }

        case 'midas_draft_article': {
          const gong = args.gongIdOrSlug ? await this.resolveGong(actor.userId, args.gongIdOrSlug) : null;
          const article = await articleService.write({ userId: actor.userId, topic: String(args.topic), keywords: Array.isArray(args.keywords) ? args.keywords.map(String).slice(0, 8) : [], audience: args.audience ? String(args.audience) : undefined, gongId: gong?.id || null, targetWords: Number(args.targetWords) || undefined });
          const taken = await prisma.newsletterBroadcast.findFirst({ where: { userId: actor.userId, slug: article.slug }, select: { id: true } });
          const broadcast = await prisma.newsletterBroadcast.create({
            data: { userId: actor.userId, gongId: gong?.id || null, knowledgeBaseId: gong?.knowledgeBaseId || null, subject: article.subject, slug: taken ? `${article.slug}-${Date.now().toString(36)}` : article.slug, excerpt: article.excerpt, seoDescription: article.seoDescription, body: article.body, status: 'DRAFT', deliveryMode: 'WEB_ONLY', templateStyle: gong?.templateStyle || 'editorial', isPublicArchive: true },
          });
          const images = await articleService.suggestImages(article.imageQueries, {
            userId: actor.userId,
            generateImage: args.generateImage === true,
            context: {
              title: article.subject,
              summary: article.excerpt,
              audience: args.audience ? String(args.audience) : undefined,
              keywords: Array.isArray(args.keywords) ? args.keywords.map(String).slice(0, 8) : undefined,
            },
          });
          const imageCreditsUsed = images.reduce((sum, img) => sum + (img.creditsUsed || 0), 0);
          result = { success: true, broadcast: { id: broadcast.id, subject: broadcast.subject, slug: broadcast.slug }, claimsToVerify: article.claimsToVerify, internalLinkSuggestions: article.internalLinkSuggestions, imageSuggestions: images, imageCreditsUsed, imageQueries: article.imageQueries, note: 'Saved as a draft. Review the flagged claims before publishing.' };
          break;
        }

        case 'midas_update_newsletter_issue': {
          const existing = await prisma.newsletterBroadcast.findFirst({
            where: { id: String(args.broadcastId), userId: actor.userId },
          });
          if (!existing) throw new Error('Broadcast not found');

          const updated = await prisma.newsletterBroadcast.update({
            where: { id: existing.id },
            data: {
              ...(args.subject !== undefined ? { subject: String(args.subject).trim() } : {}),
              ...(args.body !== undefined ? { body: String(args.body).trim() } : {}),
              ...(args.slug !== undefined ? { slug: String(args.slug).toLowerCase().trim() } : {}),
              ...(args.excerpt !== undefined ? { excerpt: String(args.excerpt).trim() } : {}),
              ...(args.seoDescription !== undefined ? { seoDescription: String(args.seoDescription).trim() } : {}),
              ...(args.coverImageUrl !== undefined ? { coverImageUrl: args.coverImageUrl ? String(args.coverImageUrl).trim() : null } : {}),
              ...(args.deliveryMode !== undefined ? { deliveryMode: args.deliveryMode === 'WEB_ONLY' ? 'WEB_ONLY' : 'EMAIL_AND_WEB' } : {}),
              ...(args.isFavorite !== undefined ? { isFavorite: Boolean(args.isFavorite) } : {}),
            },
          });
          result = { success: true, broadcast: updated };
          break;
        }

        case 'midas_publish_newsletter_issue': {
          const broadcast = await prisma.newsletterBroadcast.findFirst({
            where: { id: String(args.broadcastId), userId: actor.userId },
            include: { gong: true },
          });
          if (!broadcast) throw new Error('Broadcast not found');

          const effectiveMode = args.deliveryMode || broadcast.deliveryMode || 'EMAIL_AND_WEB';
          const settings = await prisma.userSettings.findUnique({ where: { userId: actor.userId } });
          const handle = settings?.publicHandle;
          const archivePath = broadcast.gong
            ? handle
              ? `/g/${handle}/${broadcast.gong.slug}/issues/${broadcast.slug || broadcast.id}`
              : `/g/${broadcast.gong.id}/issues/${broadcast.slug || broadcast.id}`
            : null;

          if (effectiveMode === 'WEB_ONLY') {
            const published = await prisma.newsletterBroadcast.update({
              where: { id: broadcast.id },
              data: { status: 'COMPLETED', deliveryMode: 'WEB_ONLY', isPublicArchive: true },
            });
            result = {
              success: true,
              deliveryMode: 'WEB_ONLY',
              publishedUrl: archivePath ? `${actor.baseUrl}${archivePath}` : null,
              broadcast: published,
            };
            break;
          }

          // EMAIL_AND_WEB safety confirmation gate
          if (args.confirmSend !== true) {
            const recipientCount = await prisma.newsletterRecipient.count({
              where: {
                userId: actor.userId,
                status: 'SUBSCRIBED',
                ...(broadcast.gongId
                  ? { OR: [{ gongId: broadcast.gongId }, { gongSubscriptions: { some: { gongId: broadcast.gongId, status: 'SUBSCRIBED' } } }] }
                  : {}),
              },
            });
            const grade = await complianceService.gradeEmail(actor.userId, broadcast.subject, broadcast.body);
            result = {
              requiresConfirmation: true,
              message: `CONFIRMATION REQUIRED: Publishing "${broadcast.subject}" will queue live emails to ${recipientCount} subscriber(s). Ask the user to confirm before calling again with confirmSend: true.`,
              recipientCount,
              deliverabilityScore: grade.score,
              warnings: grade.metrics.warnings,
              previewSubject: broadcast.subject,
              previewSnippet: broadcast.body.slice(0, 280),
            };
            break;
          }

          if (args.scheduledFor) {
            const schedDate = new Date(args.scheduledFor);
            if (isNaN(schedDate.getTime())) throw new Error('Invalid scheduledFor ISO date');
            const updated = await prisma.newsletterBroadcast.update({
              where: { id: broadcast.id },
              data: { status: 'SCHEDULED', deliveryMode: 'EMAIL_AND_WEB', scheduledFor: schedDate },
            });
            result = { success: true, scheduledFor: schedDate.toISOString(), broadcast: updated };
            break;
          }

          const queued = await newsletterQueueService.queueBroadcast(broadcast.id, actor.userId);
          result = {
            success: true,
            queuedCount: queued.queuedCount,
            publishedUrl: archivePath ? `${actor.baseUrl}${archivePath}` : null,
          };
          break;
        }

        case 'midas_preview_email': {
          const lead = args.leadId
            ? await prisma.lead.findFirst({ where: { id: String(args.leadId), userId: actor.userId } })
            : { name: 'Sarah Chen', email: 'sarah@acmerobotics.io', company: 'Acme Robotics', position: 'VP Growth' };

          const [settings, artifacts, grade] = await Promise.all([
            prisma.userSettings.findUnique({ where: { userId: actor.userId } }),
            artifactService.getArtifactMapForUser(actor.userId),
            complianceService.gradeEmail(actor.userId, String(args.subject), String(args.body)),
          ]);

          const rendered = personalisationService.personalise(
            lead,
            String(args.subject),
            String(args.body),
            null,
            settings?.defaultAuthorName || settings?.companyName || 'MIDAS Preview',
            `${getInfraOrigin()}/api/unsubscribe/preview`,
            { companyName: settings?.companyName, physicalAddress: settings?.physicalAddress, artifacts }
          );

          let previewTestResult: any = null;
          if (args.sendPreviewToOwner === true) {
            previewTestResult = await sandboxService.sendSandboxTest({
              userId: actor.userId,
              userEmail: actor.userEmail,
              subject: `[PREVIEW] ${rendered.subject}`,
              body: rendered.body,
            });
          }

          result = { rendered, deliverability: grade, previewTestResult };
          break;
        }

        case 'midas_create_campaign': {
          // Idempotency: a retried or timed-out request must not create a second campaign.
          const recent = await prisma.campaign.findFirst({
            where: { userId: actor.userId, name: { equals: String(args.name).trim(), mode: 'insensitive' }, createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) } },
            include: { drafts: { select: { id: true, subject: true, body: true } } },
          });
          if (recent) { result = { success: true, campaign: recent, reused: true }; break; }
          const campaign = await prisma.$transaction(async (tx) => {
            const camp = await tx.campaign.create({
              data: {
                userId: actor.userId,
                name: String(args.name).trim(),
                objective: args.objective ? String(args.objective) : null,
                context: args.context ? String(args.context) : null,
                reference: args.reference ? String(args.reference) : null,
                senderName: args.senderName ? String(args.senderName) : null,
                targetTool: args.targetTool ? String(args.targetTool) : null,
                status: 'DRAFT',
              },
            });
            await tx.campaignMember.create({ data: { campaignId: camp.id, userId: actor.userId, role: 'OWNER' } });
            return camp;
          });

          const portfolio = await skillsService.generateAdaptiveOutboundPortfolio({
            campaignId: campaign.id,
            userId: actor.userId,
            saveToDb: true,
          });

          void import('../lib/track').then(({ trackEvent }) => trackEvent({ userId: actor.userId, event: 'campaign_created', source: 'agent_chat', properties: { campaignId: campaign.id } })).catch(() => {});
          result = { success: true, campaign, portfolio, draftsCreated: portfolio?.drafts?.length ?? 0 };
          break;
        }

        case 'midas_update_campaign': {
          const existing = await prisma.campaign.findFirst({ where: { id: String(args.campaignId), userId: actor.userId } });
          if (!existing) throw new Error('Campaign not found');
          const updated = await prisma.campaign.update({
            where: { id: existing.id },
            data: {
              ...(args.name !== undefined ? { name: String(args.name).trim() } : {}),
              ...(args.context !== undefined ? { context: String(args.context) } : {}),
              ...(args.objective !== undefined ? { objective: String(args.objective) } : {}),
              ...(args.senderName !== undefined ? { senderName: String(args.senderName) } : {}),
              ...(args.useRecipientTimezone !== undefined ? { useRecipientTimezone: Boolean(args.useRecipientTimezone) } : {}),
              ...(args.pauseOnNewsletterSignup !== undefined ? { pauseOnNewsletterSignup: Boolean(args.pauseOnNewsletterSignup) } : {}),
            },
          });
          result = { success: true, campaign: updated };
          break;
        }

        case 'midas_upsert_followup_steps': {
          const existing = await prisma.campaign.findFirst({ where: { id: String(args.campaignId), userId: actor.userId } });
          if (!existing) throw new Error('Campaign not found');
          const rawSteps = Array.isArray(args.steps) ? args.steps : [];
          const sorted = [...rawSteps].sort((a, b) => Number(a.stepNumber) - Number(b.stepNumber));
          for (let i = 1; i < sorted.length; i++) {
            if (Number(sorted[i].delayDays) <= Number(sorted[i - 1].delayDays)) {
              throw new Error('Follow-up delayDays are cumulative and must increase with each step');
            }
          }
          await prisma.followUpStep.deleteMany({ where: { campaignId: existing.id } });
          const created = await Promise.all(
            sorted.map((s) =>
              prisma.followUpStep.create({
                data: { campaignId: existing.id, stepNumber: Number(s.stepNumber), delayDays: Number(s.delayDays) },
              })
            )
          );
          result = { success: true, steps: created };
          break;
        }

        case 'midas_generate_campaign_draft': {
          result = await skillsService.generateAdaptiveOutboundPortfolio({
            campaignId: String(args.campaignId),
            userId: actor.userId,
            tone: args.tone ? String(args.tone) : undefined,
            saveToDb: true,
          });
          break;
        }

        case 'midas_enroll_leads': {
          if (args.confirmSend !== true) {
            result = {
              requiresConfirmation: true,
              message: 'CONFIRMATION REQUIRED: enrolling leads activates a draft campaign and starts sending real email. Ask the user, then call again with confirmSend: true.',
              campaignId: String(args.campaignId),
              leadCount: Array.isArray(args.leads) ? args.leads.length : Array.isArray(args.leadIds) ? args.leadIds.length : 0,
            };
            break;
          }
          const camp = await prisma.campaign.findFirst({ where: { id: String(args.campaignId), userId: actor.userId } });
          if (!camp) throw new Error('Campaign not found');

          const targetLeadIds: string[] = Array.isArray(args.leadIds) ? args.leadIds.map(String) : [];
          if (Array.isArray(args.leads) && args.leads.length > 0) {
            await planGuardService.assertLeadCapacity(actor.userId, args.leads.length);
            for (const l of args.leads) {
              const cleanEmail = String(l.email || '').trim().toLowerCase();
              if (!cleanEmail || !cleanEmail.includes('@')) continue;
              const up = await prisma.lead.upsert({
                where: { userId_email: { userId: actor.userId, email: cleanEmail } },
                update: { campaignId: camp.id, outreachStatus: 'PENDING' },
                create: {
                  userId: actor.userId,
                  email: cleanEmail,
                  name: l.name ? String(l.name).trim() : cleanEmail.split('@')[0],
                  company: l.company ? String(l.company).trim() : null,
                  position: l.position ? String(l.position).trim() : null,
                  campaignId: camp.id,
                  outreachStatus: 'PENDING',
                },
              });
              targetLeadIds.push(up.id);
            }
          } else if (targetLeadIds.length > 0) {
            await prisma.lead.updateMany({
              where: { id: { in: targetLeadIds }, userId: actor.userId },
              data: { campaignId: camp.id, outreachStatus: 'PENDING' },
            });
          }

          if (camp.status === 'DRAFT' && targetLeadIds.length > 0) {
            await prisma.campaign.update({ where: { id: camp.id }, data: { status: 'ACTIVE', startedAt: new Date() } });
          }

          const rec = await reconcileCampaignQueue(camp.id, actor.userId);
          result = { success: true, enrolledCount: targetLeadIds.length, ...rec };
          break;
        }

        case 'midas_control_campaign': {
          const camp = await prisma.campaign.findFirst({ where: { id: String(args.campaignId), userId: actor.userId } });
          if (!camp) throw new Error('Campaign not found');

          if (args.action === 'pause') {
            await prisma.campaign.update({ where: { id: camp.id }, data: { status: 'PAUSED' } });
            result = { success: true, status: 'PAUSED' };
            break;
          }
          if (args.action === 'resume') {
            await prisma.campaign.update({ where: { id: camp.id }, data: { status: 'ACTIVE' } });
            const rec = await reconcileCampaignQueue(camp.id, actor.userId);
            result = { success: true, status: 'ACTIVE', ...rec };
            break;
          }

          if (args.action === 'dispatch_now') {
            if (args.confirmSend !== true) {
              const queuedCount = await prisma.pendingEmail.count({ where: { campaignId: camp.id, status: 'PENDING' } });
              result = {
                requiresConfirmation: true,
                message: `CONFIRMATION REQUIRED: dispatch_now will send up to 5 real cold emails from campaign "${camp.name}" (${queuedCount} pending). Ask the user to confirm before calling again with confirmSend: true.`,
                queuedCount,
              };
              break;
            }
            await reconcileCampaignQueue(camp.id, actor.userId);
            const sweep = await withCronLock('queue', () => emailQueueService.processQueue());
            result = { success: true, sweep };
            break;
          }
          throw new Error('Invalid campaign control action');
        }

        case 'midas_reply_inbox_thread': {
          if (args.confirmSend !== true) {
            result = {
              requiresConfirmation: true,
              message: 'CONFIRMATION REQUIRED: Sending a real email reply to an external prospect requires confirmSend: true after user approval.',
              previewBody: String(args.body || ''),
            };
            break;
          }
          const lead = await prisma.lead.findFirst({
            where: { id: String(args.leadId), userId: actor.userId },
            include: { campaign: true, sentEmails: { orderBy: { sentAt: 'desc' }, take: 3 } },
          });
          if (!lead) throw new Error('Lead not found');
          const latest = lead.sentEmails[0];
          if (!latest?.domainId) throw new Error('No previous domain/email context for this thread');

          const domain = await prisma.domain.findFirst({
            where: { id: latest.domainId, status: 'active' },
            include: { senders: { where: { status: 'active' } } },
          });
          if (!domain || domain.senders.length === 0) throw new Error('Associated domain/sender is inactive');

          const chosen = (latest.senderId ? domain.senders.find((s) => s.id === latest.senderId) : undefined) || domain.senders[0];
          const activeSender = await senderService.ensureSenderDailyReset(chosen.id);
          if (!(await claimSenderDailySlot(activeSender.id))) throw new Error('Sender mailbox has reached its daily quota limit');
          const subject = latest.subject.startsWith('Re:') ? latest.subject : `Re: ${latest.subject}`;
          const body = String(args.body).trim();

          const outbound = await prisma.outboundEmail.create({
            data: {
              userId: actor.userId,
              domainId: domain.id,
              senderId: activeSender.id,
              fromAddress: `${activeSender.localPart}@${domain.domainName}`,
              toAddress: lead.email,
              leadId: lead.id,
              campaignId: lead.campaignId,
              subject,
              body,
              isIncoming: false,
              status: 'PROCESSING',
              replyToId: latest.id,
            },
          });

          const sendRes = await dispatchOutboundEmail({
            userId: actor.userId,
            sender: activeSender,
            domain,
            to: lead.email,
            subject,
            body,
            outboundEmailId: outbound.id,
            fromName: activeSender.displayName || lead.campaign?.senderName || null,
            inReplyTo: latest.messageId,
            trackingContext: { isReply: true },
          });
          if (!sendRes.success) {
            throw new Error(sendRes.error || 'Failed to send reply');
          }

          result = { success: true, outboundEmailId: outbound.id, to: lead.email };
          break;
        }

        case 'midas_bulk_import_subscribers': {
          const subs = Array.isArray(args.subscribers) ? args.subscribers : [];
          const gong = args.gongIdOrSlug ? await this.resolveGong(actor.userId, args.gongIdOrSlug) : null;
          const blocklist = await prisma.blocklist.findMany({ where: { userId: actor.userId } });

          const cleanRows = subs
            .map((s) => ({
              userId: actor.userId,
              email: String(s.email || '').trim().toLowerCase(),
              name: s.name ? String(s.name).trim() : null,
              gongId: gong?.id || null,
              source: 'mcp_bulk',
              status: 'SUBSCRIBED',
              tags: Array.isArray(s.tags) ? s.tags.map(String) : gong ? [`gong:${gong.slug}`] : ['mcp'],
              unsubscribeToken: crypto.randomBytes(16).toString('hex'),
            }))
            .filter((r) => r.email.includes('@') && !isEmailBlocked(r.email, blocklist, 'newsletter'));

          await planGuardService.assertSubscriberCapacity(actor.userId, cleanRows.length);
          const inserted = await prisma.newsletterRecipient.createMany({ data: cleanRows, skipDuplicates: true });
          result = { success: true, submitted: subs.length, inserted: inserted.count };
          break;
        }

        case 'midas_send_transactional_email': {
          const isLive = args.dryRun !== true && args.simulate !== true;
          if (isLive && args.confirmSend !== true) {
            return {
              isError: false,
              content: [{ type: 'text', text: 'CONFIRMATION REQUIRED: set confirmSend: true to send a live transactional email, or pass dryRun: true / simulate: true to preview without sending.' }],
              structuredContent: { requiresConfirmation: true },
            };
          }
          const txUser = await prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true } }).catch(() => null);
          result = await transactionalService.send(
            actor.userId,
            {
              to: args.to,
              cc: args.cc,
              bcc: args.bcc,
              groups: args.groups,
              template: args.template,
              subject: args.subject,
              html: args.html,
              text: args.text,
              variables: args.variables,
              from: args.from,
              replyTo: args.replyTo,
              category: args.category,
              correlationId: args.correlationId,
              metadata: args.metadata,
              idempotencyKey: args.idempotencyKey,
              dryRun: args.dryRun === true,
              simulate: args.simulate === true,
              projectSlug: args.projectSlug,
              attachments: Array.isArray(args.attachments) ? args.attachments : undefined,
            },
            { userEmail: actor.userEmail }
          );
          break;
        }

        case 'midas_preview_transactional_template': {
          const ctx = await transactionalService.resolveContext(actor.userId, { projectSlug: args.projectSlug ? String(args.projectSlug) : undefined, userEmail: actor.userEmail });
          result = await transactionalService.previewTemplate(ctx, String(args.slug || args.template || ''), (args.variables && typeof args.variables === 'object') ? args.variables : {});
          break;
        }

        case 'midas_list_transactional_logs': {
          const ctx = await transactionalService.resolveContext(actor.userId, { projectSlug: args.projectSlug ? String(args.projectSlug) : undefined, userEmail: actor.userEmail });
          result = await transactionalService.listLogs(ctx, {
            status: args.status ? String(args.status) : undefined,
            to: args.to ? String(args.to) : undefined,
            template: args.template ? String(args.template) : undefined,
            correlationId: args.correlationId ? String(args.correlationId) : undefined,
            limit: args.limit ? Number(args.limit) : undefined,
            cursor: args.cursor ? String(args.cursor) : undefined,
          });
          break;
        }

        case 'midas_list_email_templates': {
          const ctx = await transactionalService.resolveContext(actor.userId, { projectSlug: args.projectSlug ? String(args.projectSlug) : undefined, userEmail: actor.userEmail });
          const templates = await transactionalService.listTemplates(ctx);
          result = { project: { slug: ctx.project.slug, name: ctx.project.name }, templates };
          break;
        }

        case 'midas_list_campaign_drafts': {
          const campaignId = String(args.campaignId || '').trim();
          const camp = await prisma.campaign.findFirst({ where: { id: campaignId, userId: actor.userId }, select: { id: true } });
          if (!camp) throw new Error('Campaign not found');
          const includeInactive = args.includeInactive === true;
          const drafts = await prisma.draft.findMany({
            where: { campaignId: camp.id, ...(includeInactive ? {} : { isActive: true }) },
            orderBy: { createdAt: 'desc' },
          });
          result = { campaignId: camp.id, drafts };
          break;
        }

        case 'midas_update_campaign_draft': {
          const campaignId = String(args.campaignId || '').trim();
          const draftId = String(args.draftId || '').trim();
          const camp = await prisma.campaign.findFirst({ where: { id: campaignId, userId: actor.userId }, select: { id: true, userId: true } });
          if (!camp) throw new Error('Campaign not found');
          const existing = await prisma.draft.findFirst({ where: { id: draftId, campaignId: camp.id } });
          if (!existing) throw new Error('Draft not found on this campaign');
          const data: Record<string, any> = {};
          const changed: string[] = [];
          if (args.subject !== undefined) {
            if (typeof args.subject !== 'string' || !args.subject.trim()) throw new Error('subject must be a non-empty string');
            data.subject = args.subject.trim();
            changed.push('subject');
          }
          if (args.body !== undefined) {
            if (typeof args.body !== 'string' || !args.body.trim()) throw new Error('body must be a non-empty string');
            data.body = args.body;
            changed.push('body');
          }
          if (args.isActive !== undefined) {
            data.isActive = Boolean(args.isActive);
            changed.push('isActive');
          }
          if (args.useCase !== undefined) {
            const useCase = String(args.useCase).trim().toLowerCase();
            if (!['initial', 'followup'].includes(useCase)) throw new Error('useCase must be "initial" or "followup"');
            data.useCase = useCase;
            changed.push('useCase');
          }
          if (args.stepNumber !== undefined) {
            if (args.stepNumber === null) data.stepNumber = null;
            else {
              const step = Number(args.stepNumber);
              if (!Number.isInteger(step) || step < 1 || step > 50) throw new Error('stepNumber must be an integer between 1 and 50');
              data.stepNumber = step;
            }
            changed.push('stepNumber');
          }
          const nextUseCase = data.useCase ?? existing.useCase;
          let nextStep = data.stepNumber !== undefined ? data.stepNumber : existing.stepNumber;
          if (nextUseCase === 'initial') nextStep = null;
          if (nextUseCase === 'followup' && (!nextStep || nextStep < 1)) throw new Error('stepNumber is required when useCase is "followup"');
          if (nextStep !== existing.stepNumber) data.stepNumber = nextStep;
          const updated = await prisma.draft.update({ where: { id: existing.id }, data });
          await auditMcpDraft(actor.userId, camp.id, 'campaign.draft.updated', existing.id, { fields: changed });
          result = updated;
          break;
        }

        case 'midas_create_campaign_draft': {
          const campaignId = String(args.campaignId || '').trim();
          const camp = await prisma.campaign.findFirst({ where: { id: campaignId, userId: actor.userId }, select: { id: true, userId: true } });
          if (!camp) throw new Error('Campaign not found');
          const subject = typeof args.subject === 'string' ? args.subject.trim() : '';
          const body = typeof args.body === 'string' ? args.body : '';
          if (!subject || !body.trim()) throw new Error('subject and body are required');
          const useCase = String(args.useCase || 'initial').trim().toLowerCase();
          if (!['initial', 'followup'].includes(useCase)) throw new Error('useCase must be "initial" or "followup"');
          let stepNumber: number | null = null;
          if (useCase === 'followup') {
            const step = Number(args.stepNumber);
            if (!Number.isInteger(step) || step < 1 || step > 50) throw new Error('stepNumber is required when useCase is "followup"');
            stepNumber = step;
          }
          const created = await prisma.draft.create({
            data: { userId: camp.userId || actor.userId, campaignId: camp.id, subject, body, tone: 'custom', useCase, stepNumber, isActive: args.isActive === undefined ? true : Boolean(args.isActive) },
          });
          await auditMcpDraft(actor.userId, camp.id, 'campaign.draft.created', created.id, { useCase, stepNumber });
          result = created;
          break;
        }

        case 'midas_delete_campaign_draft': {
          const campaignId = String(args.campaignId || '').trim();
          const draftId = String(args.draftId || '').trim();
          const camp = await prisma.campaign.findFirst({ where: { id: campaignId, userId: actor.userId }, select: { id: true } });
          if (!camp) throw new Error('Campaign not found');
          const deleted = await prisma.draft.deleteMany({ where: { id: draftId, campaignId: camp.id } });
          if (deleted.count === 0) throw new Error('Draft not found on this campaign');
          await auditMcpDraft(actor.userId, camp.id, 'campaign.draft.deleted', draftId, {});
          result = { success: true, campaignId: camp.id, draftId };
          break;
        }

        case 'midas_refresh_campaign_queue': {
          const campaignId = String(args.campaignId || '').trim();
          const camp = await prisma.campaign.findFirst({ where: { id: campaignId, userId: actor.userId } });
          if (!camp) throw new Error('Campaign not found');
          const rec = await reconcileCampaignQueue(camp.id, actor.userId);
          result = { success: true, campaignId: camp.id, ...rec };
          break;
        }

        case 'midas_list_suppression': {
          const entries = await prisma.blocklist.findMany({ where: { userId: actor.userId } });
          result = { blocklist: entries };
          break;
        }

        case 'midas_manage_suppression': {
          if (args.action === 'list') {
            const entries = await prisma.blocklist.findMany({ where: { userId: actor.userId } });
            result = { blocklist: entries };
            break;
          }
          const pattern = String(args.pattern || '').trim().toLowerCase().replace(/^\*@?/, '').replace(/^@/, '');
          if (!pattern) throw new Error('pattern is required');
          const scope = normalizeSuppressionScope(args.scope);
          const reason = args.reason ? String(args.reason).trim().slice(0, 300) : null;
          if (args.action === 'add') {
            const entry = await prisma.blocklist.upsert({
              where: { userId_pattern_scope: { userId: actor.userId, pattern, scope } },
              update: { reason },
              create: { userId: actor.userId, pattern, scope, reason },
            });
            result = { success: true, added: entry };
            break;
          }
          if (args.action === 'remove') {
            await prisma.blocklist.deleteMany({
              where: args.scope ? { userId: actor.userId, pattern, scope } : { userId: actor.userId, pattern },
            });
            result = { success: true, removed: pattern, scope: args.scope ? scope : 'all_scopes' };
            break;
          }
          throw new Error('Invalid suppression action');
        }

        case 'midas_track_event': {
          result = await eventTriggerService.trackEvent(actor.userId, {
            email: String(args.email || ''),
            eventName: String(args.eventName || ''),
            properties: args.properties || {},
            idempotencyKey: args.idempotencyKey ? String(args.idempotencyKey) : undefined,
          });
          break;
        }

        case 'midas_ingest_signal': {
          result = await signalService.ingestSignal(actor.userId, {
            email: String(args.email || ''),
            source: args.source ? String(args.source) : 'mcp',
            eventName: String(args.eventName || ''),
            summary: args.summary ? String(args.summary) : undefined,
            properties: args.properties || {},
            campaignId: args.campaignId ? String(args.campaignId) : undefined,
          });
          break;
        }

        case 'midas_send_sandbox_test': {
          result = await sandboxService.sendSandboxTest({
            userId: actor.userId,
            userEmail: actor.userEmail,
            subject: args.subject,
            body: args.body,
          });
          break;
        }

        case 'midas_create_artifact': {
          const artifact = await artifactService.createLinkArtifact(actor.userId, {
            title: String(args.title || ''),
            url: String(args.url || ''),
            slug: args.slug ? String(args.slug) : undefined,
            description: args.description ? String(args.description) : undefined,
            usagePrompt: args.usagePrompt ? String(args.usagePrompt) : undefined,
            attachmentMode: args.attachmentMode === 'MIME_ATTACHMENT' ? 'MIME_ATTACHMENT' : 'LINK',
            isOneTime: args.isOneTime === true || args.isOneTime === 'true',
            campaignId: args.campaignId ? String(args.campaignId) : null,
            gongId: args.gongId ? String(args.gongId) : null,
            broadcastId: args.broadcastId ? String(args.broadcastId) : null,
          });
          result = { success: true, token: `{{artifact:${artifact.slug}}}`, artifact };
          break;
        }

        case 'midas_generate_image': {
          const image = await imageGenerationService.generate(actor.userId, {
            title: args.title ? String(args.title) : undefined,
            summary: args.summary ? String(args.summary) : undefined,
            sectionHeading: args.sectionHeading ? String(args.sectionHeading) : undefined,
            audience: args.audience ? String(args.audience) : undefined,
            niche: args.niche ? String(args.niche) : undefined,
            keywords: Array.isArray(args.keywords) ? args.keywords.map(String).slice(0, 8) : undefined,
            brandColors: Array.isArray(args.brandColors) ? args.brandColors.map(String).slice(0, 4) : undefined,
            style: args.style,
            aspectRatio: args.aspectRatio,
            variant: Number(args.variant) || 0,
          });
          result = { success: true, image };
          break;
        }

        case 'midas_get_campaign_health': {
          if (args.campaignId) {
            const campaign = await prisma.campaign.findFirst({
              where: { id: String(args.campaignId), userId: actor.userId },
              include: { senderLinks: { include: { sender: { include: { domain: true } } } }, _count: { select: { leads: true, pendingEmails: true, emails: true } } },
            });
            if (!campaign) throw new Error('Campaign not found');
            const activeSenders = campaign.senderLinks.map((l) => l.sender).filter((s) => s.status === 'active' && s.domain.status === 'active');
            result = { id: campaign.id, name: campaign.name, status: campaign.status, leadsCount: campaign._count.leads, queuedCount: campaign._count.pendingEmails, sentEmailsCount: campaign._count.emails, activeSendersCount: activeSenders.length };
          } else {
            const campaigns = await prisma.campaign.findMany({
              where: { userId: actor.userId },
              include: { _count: { select: { leads: true, pendingEmails: true, emails: true } } },
              orderBy: { createdAt: 'desc' },
              take: 25,
            });
            result = { campaigns };
          }
          break;
        }

        case 'midas_get_campaign_analytics': {
          const campId = String(args.campaignId);
          const camp = await prisma.campaign.findFirst({ where: { id: campId, userId: actor.userId } });
          if (!camp) throw new Error('Campaign not found');

          const [sentCount, openCount, clickCount, bounceCount, oooCount, positiveCount, totalReplies] = await Promise.all([
            prisma.outboundEmail.count({ where: { campaignId: campId, isIncoming: false } }),
            prisma.outboundEmail.count({ where: { campaignId: campId, isIncoming: false, openedAt: { not: null } } }),
            prisma.outboundEmail.count({ where: { campaignId: campId, isIncoming: false, clickedAt: { not: null } } }),
            prisma.outboundEmail.count({ where: { campaignId: campId, status: 'BOUNCED' } }),
            prisma.outboundEmail.count({ where: { campaignId: campId, isIncoming: true, intent: 'OUT_OF_OFFICE' } }),
            prisma.outboundEmail.count({
              where: {
                campaignId: campId,
                isIncoming: true,
                OR: [
                  { intent: { in: ['INTERESTED_DEMO', 'INTERESTED_INFO'] } },
                  { sentiment: { contains: 'positive', mode: 'insensitive' } },
                ],
              },
            }),
            prisma.outboundEmail.count({
              where: { campaignId: campId, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
            }),
          ]);

          result = {
            campaignId: campId,
            name: camp.name,
            status: camp.status,
            sentCount,
            humanOpenRatePct: sentCount > 0 ? Math.round((openCount / sentCount) * 100) : 0,
            clickRatePct: sentCount > 0 ? Math.round((clickCount / sentCount) * 100) : 0,
            replyRatePct: sentCount > 0 ? Math.round((totalReplies / sentCount) * 100) : 0,
            positiveReplyRatePct: sentCount > 0 ? Math.round((positiveCount / sentCount) * 100) : 0,
            bounceRatePct: sentCount > 0 ? Number(((bounceCount / sentCount) * 100).toFixed(1)) : 0,
            oooFrozenCount: oooCount,
          };
          break;
        }

        case 'midas_get_town_crier_analytics': {
          const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          const [subs, unsubs, net30d, gongs, broadcasts, sent, dailyMetrics] = await Promise.all([
            prisma.newsletterRecipient.count({ where: { userId: actor.userId, status: 'SUBSCRIBED' } }),
            prisma.newsletterRecipient.count({ where: { userId: actor.userId, status: 'UNSUBSCRIBED' } }),
            prisma.newsletterRecipient.count({ where: { userId: actor.userId, createdAt: { gte: thirtyDaysAgo } } }),
            prisma.gong.findMany({ where: { userId: actor.userId }, select: { id: true } }),
            prisma.newsletterBroadcast.count({ where: { userId: actor.userId } }),
            prisma.newsletterQueueItem.count({ where: { userId: actor.userId, status: 'SENT' } }),
            prisma.gongMetricDaily.findMany({
              where: { gong: { userId: actor.userId } },
              orderBy: { metricDate: 'desc' },
              take: 90,
            }),
          ]);

          const impressions = dailyMetrics.reduce((a, m) => a + m.impressions, 0);
          const modalOpens = dailyMetrics.reduce((a, m) => a + m.modalOpens, 0);
          const completions = dailyMetrics.reduce((a, m) => a + m.completions, 0);
          const viewsBase = Math.max(impressions + modalOpens, completions);

          result = {
            totalSubscribers: subs,
            unsubscribed: unsubs,
            netGrowth30d: net30d,
            gongsCount: gongs.length,
            broadcastsCount: broadcasts,
            totalSent: sent,
            embedFunnel: {
              impressions,
              modalOpens,
              completions,
              ecrPct: viewsBase > 0 ? Number(((completions / viewsBase) * 100).toFixed(1)) : 0,
            },
          };
          break;
        }

        case 'midas_github_integration_status': {
          const status = await githubAppService.getStatus(actor.userId, args.verify !== false);
          result = { success: true, ...status };
          break;
        }

        case 'midas_plan_website_integration': {
          const repoFullName = normalizeRepoFullName(args.repoFullName);
          if (!repoFullName) throw new Error('repoFullName must be in owner/repo format (for example acme/website)');
          const preset = args.preset ?? 'newsletter_modal';
          if (!isIntegrationPreset(preset)) throw new Error('Invalid integration preset');
          if (args.goal !== undefined && (typeof args.goal !== 'string' || args.goal.length > 4000)) {
            throw new Error('goal must be a string up to 4000 characters');
          }
          if (args.gongSlug !== undefined && (typeof args.gongSlug !== 'string' || args.gongSlug.length > 100)) {
            throw new Error('gongSlug must be a string up to 100 characters');
          }
          const goal = typeof args.goal === 'string' ? args.goal.trim() : undefined;
          const gongSlug = typeof args.gongSlug === 'string' ? args.gongSlug.trim() : undefined;
          const job = await prisma.agentJob.create({
            data: { userId: actor.userId, input: { kind: 'github_plan_pr', repoFullName, preset, goal, gongSlug, source: 'mcp' } as any },
          });
          try {
            await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'RUNNING' } });
            const plan = await githubAppService.generateIntegrationFiles({
              userId: actor.userId,
              repoFullName,
              preset,
              goal,
              gongSlug,
            });
            await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'DONE', result: plan as any } });
            result = {
              success: true,
              planId: job.id,
              repoFullName,
              framework: plan.framework,
              baseBranch: plan.baseBranch,
              preset: plan.preset,
              prTitle: plan.prTitle,
              prBody: plan.prBody,
              files: plan.files.map((f) => ({
                path: f.path,
                description: f.description,
                operation: f.operation || 'create',
                bytes: f.code.length,
                ...(f.diff ? { diff: f.diff } : {}),
                preview: f.code.slice(0, 300),
              })),
              validation: plan.validation,
              repoContext: plan.repoContext,
              nextStep: 'Call midas_open_website_integration_pr with this planId and confirmSend: true. A person must approve the request in the MIDAS Approvals page before the pull request opens.',
            };
            break;
          } catch (err: any) {
            await prisma.agentJob.update({
              where: { id: job.id },
              data: { status: 'FAILED', error: String(err?.message || 'GitHub integration plan failed').slice(0, 500) },
            }).catch(() => {});
            throw err;
          }
        }

        case 'midas_open_website_integration_pr': {
          if (args.confirmSend !== true) {
            result = {
              requiresConfirmation: true,
              message: 'CONFIRMATION REQUIRED: Opening a pull request changes your GitHub repository. Ask the user to confirm, then call again with the same planId and confirmSend: true. A person must also approve the request in the MIDAS Approvals page before anything is opened.',
              planId: args.planId || null,
            };
            break;
          }
          const planContext = preloadedGithubPlan || (await this.loadIntegrationPlanJob(actor.userId, args.planId));
          if (!planContext) throw new Error('Integration plan not found or not ready. Run midas_plan_website_integration first.');
          const plan = planContext.plan;
          const planPreset = plan.preset || planContext.input.preset;
          if (!isIntegrationPreset(planPreset)) throw new Error('Integration plan has an invalid preset. Re-run the plan.');
          const opened = await githubAppService.openIntegrationPullRequest({
            userId: actor.userId,
            repoFullName: planContext.input.repoFullName,
            preset: planPreset,
            planToken: plan.planToken,
            prTitle: plan.prTitle,
            prBody: plan.prBody,
            files: plan.files,
          });
          result = { ...opened, success: true };
          break;
        }

        default:
          throw new Error(`Unsupported tool "${name}"`);
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        structuredContent: result,
      };
    } catch (err: any) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Tool execution failed' }] };
    }
  }
}

export const mcpService = new McpService();