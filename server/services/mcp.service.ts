import crypto from 'crypto';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { isEmailBlocked } from '../lib/blocklist';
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
import { reconcileCampaignQueue } from './queueReconciliation.service';
import { emailService } from './email.service';
import { senderService } from './sender.service';
import { approvalService } from './approval.service';
import { articleService } from './article.service';

export interface McpActor {
  userId: string;
  userEmail: string;
  scopes?: string[];
  baseUrl: string;
  /** True only when a person confirmed in the dashboard. Outside agents never set this. */
  humanConfirmed?: boolean;
}

interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

interface McpToolDef {
  name: string;
  title: string;
  description: string;
  requiredScope: string;
  fallbackScopes?: string[];
  annotations: McpToolAnnotations;
  inputSchema: object;
  outputSchema?: object;
}

const MCP_TOOLS: McpToolDef[] = [
  // --- 1. DISCOVERY TOOLS (9) ---
  {
    name: 'midas_list_gongs',
    title: 'List Town Crier Gong Channels',
    description: 'List all newsletter/publication Gong channels, slugs, publishable keys, and subscriber counts.',
    requiredScope: 'town_crier:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'midas_list_broadcasts',
    title: 'List Newsletter Broadcasts & Essays',
    description: 'List draft, scheduled, queued, and published newsletter issues or web essays across Gongs.',
    requiredScope: 'town_crier:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        gongId: { type: 'string', description: 'Optional Gong CUID or slug filter.' },
        status: { type: 'string', description: 'Optional status filter (DRAFT, SCHEDULED, QUEUED, COMPLETED).' },
      },
    },
  },
  {
    name: 'midas_list_subscribers',
    title: 'List Newsletter Subscribers',
    description: 'List Town Crier subscribers filtered by status, Gong channel, or tag.',
    requiredScope: 'town_crier:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['SUBSCRIBED', 'UNSUBSCRIBED', 'BOUNCED'] },
        gongId: { type: 'string' },
        tag: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'midas_list_campaigns',
    title: 'List Cold Outbound Campaigns',
    description: 'List all cold outbound sequences with lead counts, draft counts, and statuses.',
    requiredScope: 'campaigns:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'midas_list_leads',
    title: 'List Prospects & Enriched Leads',
    description: 'Query leads in the workspace filtered by campaignId or status, including enrichment and signal hooks.',
    requiredScope: 'leads:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        status: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'midas_list_domains_senders',
    title: 'List Authenticated Domains & Sending Mailboxes',
    description: 'Inspect connected Mailgun/Resend/SMTP domains, bounce health, and active Sender mailboxes with daily quota usage.',
    requiredScope: 'domains:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'midas_list_knowledge_bases',
    title: 'List Workspace Knowledge Bases',
    description: 'List Knowledge Bases and their indexed URL/PDF/text resources used for AI grounding.',
    requiredScope: 'knowledge:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'midas_list_artifacts',
    title: 'List Tracked Smart Artifacts',
    description: 'List registered {{artifact:slug}} smart links and attachments scoped to campaigns or Gongs.',
    requiredScope: 'campaigns:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        gongId: { type: 'string' },
      },
    },
  },
  {
    name: 'midas_list_inbox_threads',
    title: 'List Unified Inbox Threads',
    description: 'Fetch recent prospect conversations, AI reply intent classifications, and OOO freeze statuses.',
    requiredScope: 'inbox:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
    },
  },

  // --- 2. TOWN CRIER PERSONAL NEWSLETTERS, CHANNELS & EMBEDS (6) ---
  {
    name: 'midas_create_gong_channel',
    title: 'Create Town Crier Gong Newsletter Channel',
    description: 'Create a dedicated Gong newsletter or personal essay channel with auto-provisioned midas_pk_ key and optional welcome autoresponder.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'] },
        welcomeEmailEnabled: { type: 'boolean' },
        welcomeSubject: { type: 'string' },
        welcomeBody: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'midas_get_embed_snippet',
    title: 'Generate Shadow-DOM & React Embed Snippets',
    description: 'Generate copy-paste HTML Shadow-DOM modal, Next.js App Router proxy, and React component snippets pre-filled with midas_pk_.',
    requiredScope: 'town_crier:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        gongSlug: { type: 'string' },
        headline: { type: 'string' },
        themeMode: { type: 'string', enum: ['custom', 'match-host'] },
      },
      required: ['gongSlug'],
    },
  },
  {
    name: 'midas_subscribe_contact',
    title: 'Subscribe Contact to Gong Channel',
    description: 'Subscribe or update a single contact onto a Gong channel, triggering welcome autoresponder and cross-engine cold protection.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        name: { type: 'string' },
        gongSlug: { type: 'string' },
        cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'] },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['email'],
    },
  },
  {
    name: 'midas_draft_newsletter_issue',
    title: 'Draft Personal Newsletter / Essay Issue',
    description: 'Create a newsletter or web essay draft (using Anti-Slop PersonalNewsletterSkill if topic is given, or explicit subject/body).',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        gongIdOrSlug: { type: 'string', description: 'Target Gong ID or slug.' },
        topic: { type: 'string', description: 'Optional topic prompt to synthesize Anti-Slop AI draft from Knowledge Base & Voice Persona.' },
        subject: { type: 'string' },
        body: { type: 'string' },
        slug: { type: 'string' },
        excerpt: { type: 'string' },
        seoDescription: { type: 'string' },
        coverImageUrl: { type: 'string' },
        deliveryMode: { type: 'string', enum: ['EMAIL_AND_WEB', 'WEB_ONLY'] },
        templateStyle: { type: 'string', enum: ['card', 'editorial', 'minimal', 'plain'] },
      },
    },
  },
  {
    name: 'midas_draft_article',
    title: 'Write an SEO Article / Blog Post',
    description: 'Researches nothing from the web; plans an outline, writes each section grounded only in the Knowledge Base, adds an FAQ and meta data, and saves a WEB_ONLY draft. Flags numbers and claims a human must verify. Takes a few minutes.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      required: ['topic'],
      properties: {
        topic: { type: 'string', description: 'What the article is about and who it is for.' },
        keywords: { type: 'array', items: { type: 'string' }, description: 'Target search keywords.' },
        audience: { type: 'string' },
        gongIdOrSlug: { type: 'string', description: 'Publication (Gong) to save the draft under.' },
        targetWords: { type: 'number', description: '600 to 2500. Default 1200.' },
      },
    },
  },
  {
    name: 'midas_update_newsletter_issue',
    title: 'Update Newsletter Broadcast / Essay Draft',
    description: 'Edit subject, body, slug, excerpt, coverImageUrl, or deliveryMode of an existing DRAFT broadcast.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        broadcastId: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string' },
        slug: { type: 'string' },
        excerpt: { type: 'string' },
        seoDescription: { type: 'string' },
        coverImageUrl: { type: 'string' },
        deliveryMode: { type: 'string', enum: ['EMAIL_AND_WEB', 'WEB_ONLY'] },
        isFavorite: { type: 'boolean' },
      },
      required: ['broadcastId'],
    },
  },
  {
    name: 'midas_publish_newsletter_issue',
    title: 'Publish Newsletter Issue or Web Essay (Safety Gated)',
    description:
      'Publish a broadcast as WEB_ONLY (immediate archive + RSS) or EMAIL_AND_WEB. EMAIL_AND_WEB requires confirmSend: true after reviewing preview & recipient count.',
    requiredScope: 'town_crier:send',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        broadcastId: { type: 'string' },
        deliveryMode: { type: 'string', enum: ['EMAIL_AND_WEB', 'WEB_ONLY'] },
        scheduledFor: { type: 'string', description: 'Optional ISO timestamp for scheduled EMAIL_AND_WEB dispatch.' },
        confirmSend: { type: 'boolean', description: 'MUST be explicitly true to queue/send emails to subscribers.' },
      },
      required: ['broadcastId'],
    },
  },

  // --- 3. PREVIEW, COLD CAMPAIGNS, FOLLOW-UPS & INBOX (8) ---
  {
    name: 'midas_preview_email',
    title: 'Preview Rendered Email & Audit Deliverability',
    description: 'Render copy against a sample/real lead, return Deliverability Score + Anti-Slop warnings, and optionally send a preview to the owner email.',
    requiredScope: 'campaigns:read',
    fallbackScopes: ['town_crier:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        body: { type: 'string' },
        leadId: { type: 'string' },
        sendPreviewToOwner: { type: 'boolean', description: 'Optional: dispatch live preview solely to the owner inbox via Sandbox.' },
      },
      required: ['subject', 'body'],
    },
  },
  {
    name: 'midas_create_campaign',
    title: 'Create Cold Outbound Campaign',
    description: 'Create a new cold outbound sequence and synthesize initial Adaptive Outbound Draft Portfolio.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        objective: { type: 'string' },
        context: { type: 'string' },
        reference: { type: 'string' },
        senderName: { type: 'string' },
        targetTool: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'midas_update_campaign',
    title: 'Update Cold Campaign Strategy & Schedule',
    description: 'Update name, context, objective, senderName, active hours, or recipient local timezone optimization.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        name: { type: 'string' },
        context: { type: 'string' },
        objective: { type: 'string' },
        senderName: { type: 'string' },
        useRecipientTimezone: { type: 'boolean' },
        pauseOnNewsletterSignup: { type: 'boolean' },
      },
      required: ['campaignId'],
    },
  },
  {
    name: 'midas_upsert_followup_steps',
    title: 'Set Follow-Up Cadence Steps',
    description: 'Configure cumulative follow-up delay stages (e.g. step 1 day 3, step 2 day 7) for a campaign.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stepNumber: { type: 'integer', minimum: 1 },
              delayDays: { type: 'integer', minimum: 1 },
            },
            required: ['stepNumber', 'delayDays'],
          },
        },
      },
      required: ['campaignId', 'steps'],
    },
  },
  {
    name: 'midas_generate_campaign_draft',
    title: 'Generate Adaptive Campaign Draft Portfolio',
    description: 'Generate intelligent multi-tier drafts (ULTRA + STANDARD + MINIMAL based on cohort variable coverage) with Anti-Slop filtering.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        tone: { type: 'string' },
      },
      required: ['campaignId'],
    },
  },
  {
    name: 'midas_enroll_leads',
    title: 'Enroll Leads into Cold Campaign',
    description: 'Upsert/attach prospect leads onto a cold campaign and reconcile the dispatch queue.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        leadIds: { type: 'array', items: { type: 'string' } },
        leads: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              email: { type: 'string', format: 'email' },
              name: { type: 'string' },
              company: { type: 'string' },
              position: { type: 'string' },
            },
            required: ['email'],
          },
        },
      },
      required: ['campaignId'],
    },
  },
  {
    name: 'midas_control_campaign',
    title: 'Pause, Resume or Dispatch Campaign (Safety Gated)',
    description: 'Pause or resume a campaign immediately, or trigger a <=5-email dispatch_now sweep (requires confirmSend: true).',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        action: { type: 'string', enum: ['pause', 'resume', 'dispatch_now'] },
        confirmSend: { type: 'boolean', description: 'Required true when action is dispatch_now.' },
      },
      required: ['campaignId', 'action'],
    },
  },
  {
    name: 'midas_reply_inbox_thread',
    title: 'Reply to Prospect in Unified Inbox (Safety Gated)',
    description: 'Send a direct threaded email reply to a prospect. Requires confirmSend: true after user approval.',
    requiredScope: 'inbox:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        leadId: { type: 'string' },
        body: { type: 'string' },
        confirmSend: { type: 'boolean' },
      },
      required: ['leadId', 'body'],
    },
  },

  // --- 4. AUDIENCE, SUPPRESSION, SIGNALS, EVENTS, ARTIFACTS & ANALYTICS (9) ---
  {
    name: 'midas_bulk_import_subscribers',
    title: 'Bulk Import Subscribers to Gong',
    description: 'Import multiple newsletter subscribers cleanly with blocklist filtering and Gong tag assignment.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        gongIdOrSlug: { type: 'string' },
        subscribers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              email: { type: 'string', format: 'email' },
              name: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['email'],
          },
        },
      },
      required: ['subscribers'],
    },
  },
  {
    name: 'midas_manage_suppression',
    title: 'Manage Workspace Blocklist / Suppression Rules',
    description: 'List, add, or remove email/domain suppression rules enforced across all CSV imports and public signups.',
    requiredScope: 'leads:write',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove'] },
        pattern: { type: 'string', description: 'Domain or email pattern (e.g. competitor.com).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'midas_track_event',
    title: 'Track Behavioral Product Event',
    description: 'Emit a SaaS behavioral product event to trigger matching transactional emails, Gong subscriptions, or campaigns.',
    requiredScope: 'events:write',
    fallbackScopes: ['campaigns:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        eventName: { type: 'string' },
        properties: { type: 'object', additionalProperties: true },
        idempotencyKey: { type: 'string' },
      },
      required: ['email', 'eventName'],
    },
  },
  {
    name: 'midas_ingest_signal',
    title: 'Ingest 3rd-Party Buying Signal onto Lead',
    description: 'Push Clay, Stripe, GitHub, or hiring signals onto a Lead for {{signals.summary}} personalization and rule triggers.',
    requiredScope: 'events:write',
    fallbackScopes: ['leads:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        source: { type: 'string' },
        eventName: { type: 'string' },
        summary: { type: 'string' },
        properties: { type: 'object', additionalProperties: true },
        campaignId: { type: 'string' },
      },
      required: ['email', 'eventName'],
    },
  },
  {
    name: 'midas_send_sandbox_test',
    title: 'Send Guarded Sandbox Test Email',
    description: 'Send a live test email via MIDAS Zero-Setup Sandbox strictly to the authenticated workspace owner email.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        body: { type: 'string' },
      },
    },
  },
  {
    name: 'midas_create_artifact',
    title: 'Create Tracked Smart Artifact Link',
    description: 'Register a tracked {{artifact:slug}} smart resource link with optional AI usage instructions.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        url: { type: 'string', format: 'uri' },
        slug: { type: 'string' },
        description: { type: 'string' },
        usagePrompt: { type: 'string' },
        campaignId: { type: 'string' },
        gongId: { type: 'string' },
      },
      required: ['title', 'url'],
    },
  },
  {
    name: 'midas_get_campaign_health',
    title: 'Inspect Cold Campaign Queue & Sender Health',
    description: 'Read cold outreach campaigns, pending queue depth, sent totals, and active sender counts.',
    requiredScope: 'campaigns:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: { campaignId: { type: 'string' } },
    },
  },
  {
    name: 'midas_get_campaign_analytics',
    title: 'Get Detailed Cold Campaign Analytics',
    description: 'Read Positive Reply %, OOO count, open/click/bounce/unsub rates, step attribution, and per-ISP health.',
    requiredScope: 'analytics:read',
    fallbackScopes: ['campaigns:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: { campaignId: { type: 'string' } },
      required: ['campaignId'],
    },
  },
  {
    name: 'midas_get_town_crier_analytics',
    title: 'Get Town Crier Audience & Embed ECR Analytics',
    description: 'Read subscriber totals, 30-day net growth, churn, Cart Recovery conversion rate, Embed ECR %, and top UTM sources.',
    requiredScope: 'analytics:read',
    fallbackScopes: ['town_crier:read'],
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: { type: 'object', properties: {} },
  },
];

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

  public async callTool(name: string, args: Record<string, any> = {}, actor: McpActor) {
    const tool = MCP_TOOLS.find((t) => t.name === name);
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown MCP tool "${name}"` }] };
    if (!this.hasScope(actor.scopes, tool)) {
      return { isError: true, content: [{ type: 'text', text: `Forbidden: credentials lack required scope "${tool.requiredScope}".` }] };
    }

    // Outside agents cannot approve their own sends: a person must approve in the dashboard first.
    const needsApproval = args.confirmSend === true && !actor.humanConfirmed
      && ((name === 'midas_control_campaign' && args.action === 'dispatch_now') || name === 'midas_publish_newsletter_issue' || name === 'midas_reply_inbox_thread');
    if (needsApproval) {
      const check = await approvalService.check(actor.userId, name, args, `${name.replace('midas_', '').replace(/_/g, ' ')} ${JSON.stringify({ ...args, confirmSend: undefined, approvalId: undefined }).slice(0, 160)}`);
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
            nextjsProxyHandler: `// app/api/midas/subscribe/route.ts\nexport { GET, POST } from '@midas-aem/client/next';`,
            reactSnippet: `import { MidasModal } from '@midas-aem/client/react';\n\n<MidasModal endpoint="/api/midas/subscribe" gongId="${resolvedSlug}" themeMode="${themeMode}" headline="${headline}">Subscribe</MidasModal>`,
          };
          break;
        }

        case 'midas_subscribe_contact': {
          const email = String(args.email || '').trim().toLowerCase();
          if (!email || !email.includes('@')) throw new Error('Valid email is required');
          const blocklist = await prisma.blocklist.findMany({ where: { userId: actor.userId } });
          if (isEmailBlocked(email, blocklist)) throw new Error('Recipient email matches workspace blocklist');

          const existing = await prisma.newsletterRecipient.findUnique({
            where: { userId_email: { userId: actor.userId, email } },
            select: { id: true },
          });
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
            data: { userId: actor.userId, gongId: gong?.id || null, subject: article.subject, slug: taken ? `${article.slug}-${Date.now().toString(36)}` : article.slug, excerpt: article.excerpt, seoDescription: article.seoDescription, body: article.body, status: 'DRAFT', deliveryMode: 'WEB_ONLY', templateStyle: gong?.templateStyle || 'editorial', isPublicArchive: true },
          });
          const images = await articleService.suggestImages(article.imageQueries);
          result = { success: true, broadcast: { id: broadcast.id, subject: broadcast.subject, slug: broadcast.slug }, claimsToVerify: article.claimsToVerify, internalLinkSuggestions: article.internalLinkSuggestions, imageSuggestions: images, imageQueries: article.imageQueries, note: 'Saved as a draft. Review the flagged claims before publishing.' };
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
            const sweep = await emailQueueService.processQueue();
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

          const sendRes = await emailService.sendEmailNow(
            { ...domain, senderLocalPart: activeSender.localPart },
            lead.email,
            subject,
            body.replace(/\n/g, '<br>'),
            body,
            outbound.id,
            activeSender.displayName || lead.campaign?.senderName || null,
            latest.messageId
          );
          if (!sendRes.success) throw new Error(sendRes.error || 'Failed to send reply');

          await prisma.outboundEmail.update({ where: { id: outbound.id }, data: { status: 'SENT', messageId: sendRes.messageId } });
          await planGuardService.recordEmailSent(actor.userId, 1);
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
            .filter((r) => r.email.includes('@') && !isEmailBlocked(r.email, blocklist));

          await planGuardService.assertSubscriberCapacity(actor.userId, cleanRows.length);
          const inserted = await prisma.newsletterRecipient.createMany({ data: cleanRows, skipDuplicates: true });
          result = { success: true, submitted: subs.length, inserted: inserted.count };
          break;
        }

        case 'midas_manage_suppression': {
          if (args.action === 'list') {
            const entries = await prisma.blocklist.findMany({ where: { userId: actor.userId } });
            result = { blocklist: entries };
            break;
          }
          const pattern = String(args.pattern || '').trim().toLowerCase();
          if (!pattern) throw new Error('pattern is required');
          if (args.action === 'add') {
            const entry = await prisma.blocklist.upsert({
              where: { userId_pattern: { userId: actor.userId, pattern } },
              update: {},
              create: { userId: actor.userId, pattern },
            });
            result = { success: true, added: entry };
            break;
          }
          if (args.action === 'remove') {
            await prisma.blocklist.deleteMany({ where: { userId: actor.userId, pattern } });
            result = { success: true, removed: pattern };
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
            campaignId: args.campaignId ? String(args.campaignId) : null,
            gongId: args.gongId ? String(args.gongId) : null,
          });
          result = { success: true, token: `{{artifact:${artifact.slug}}}`, artifact };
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