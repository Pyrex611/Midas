import crypto from 'crypto';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { isEmailBlocked } from '../lib/blocklist';
import { generatePublishableKey } from '../lib/apiKeys';
import { planGuardService } from './billing/planGuard.service';
import { sandboxService } from './sandbox.service';
import { artifactService } from './artifact.service';
import { eventTriggerService } from './eventTrigger.service';

export interface McpActor {
  userId: string;
  userEmail: string;
  scopes?: string[];
  baseUrl: string;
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
  annotations: McpToolAnnotations;
  inputSchema: object;
  outputSchema: object;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'midas_create_gong_channel',
    title: 'Create Town Crier Gong Newsletter Channel',
    description:
      'Create a dedicated Town Crier Gong newsletter or lead-magnet channel with an auto-provisioned write-only publishable key (midas_pk_) and optional sub-60s welcome autoresponder.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: "Human-readable channel title (e.g. 'Weekly Alpha Dispatch')" },
        slug: { type: 'string', description: "URL-safe lowercase slug (e.g. 'weekly-alpha'). Auto-derived from name if omitted." },
        cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'], description: "Default delivery frequency ('daily', 'weekly', 'biweekly', or 'monthly')." },
        welcomeEmailEnabled: { type: 'boolean', description: 'Set true to auto-send a welcome email immediately when a user subscribes (e.g. true).' },
        welcomeSubject: { type: 'string', description: "Subject line for welcome autoresponder (e.g. 'Welcome! Here is your starter guide')." },
        welcomeBody: { type: 'string', description: "Plaintext/template welcome email body supporting {{firstName|there}} and {{artifact:slug}} (e.g. 'Hi {{firstName|there}}, ...')." },
      },
      required: ['name'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        gong: { type: 'object', additionalProperties: true },
      },
      required: ['success', 'gong'],
    },
  },
  {
    name: 'midas_get_embed_snippet',
    title: 'Generate Shadow-DOM & React Embed Snippets',
    description:
      'Generate copy-paste HTML Shadow-DOM modal, Next.js App Router proxy, and React component snippets pre-filled with the Gong write-only publishable key (midas_pk_).',
    requiredScope: 'town_crier:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        gongSlug: { type: 'string', description: "Target Gong channel slug or CUID (e.g. 'weekly-alpha')." },
        headline: { type: 'string', description: "Modal headline override (e.g. 'Join 15,000+ Technical Founders')." },
        themeMode: { type: 'string', enum: ['custom', 'match-host'], description: "Color strategy: 'match-host' samples host site CSS, 'custom' uses Gong hex palette." },
      },
      required: ['gongSlug'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        gongSlug: { type: 'string' },
        publishableKey: { type: 'string' },
        htmlModalSnippet: { type: 'string' },
        nextjsProxyHandler: { type: 'string' },
        reactSnippet: { type: 'string' },
      },
      required: ['gongSlug', 'publishableKey', 'htmlModalSnippet'],
    },
  },
  {
    name: 'midas_subscribe_contact',
    title: 'Subscribe Contact to Gong Channel',
    description:
      'Subscribe or update a contact onto a Town Crier newsletter channel, triggering any enabled welcome email and automatically pausing overlapping cold outreach.',
    requiredScope: 'town_crier:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', description: "Subscriber RFC 5322 email address (e.g. 'sarah@acme.com')." },
        name: { type: 'string', description: "Subscriber full name (e.g. 'Sarah Chen')." },
        gongSlug: { type: 'string', description: "Target Gong channel slug or ID (e.g. 'weekly-alpha')." },
        cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'], description: "Preferred digest frequency ('weekly' default)." },
        tags: { type: 'array', items: { type: 'string' }, description: "Audience segmentation tags (e.g. ['mcp', 'founder'])." },
      },
      required: ['email'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        subscriber: { type: 'object', additionalProperties: true },
      },
      required: ['success', 'subscriber'],
    },
  },
  {
    name: 'midas_track_event',
    title: 'Track Behavioral Product Event',
    description:
      'Emit a SaaS behavioral product event to trigger matching transactional emails, Gong subscriptions, or outbound campaign enrollment.',
    requiredScope: 'events:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', description: "User email associated with the event (e.g. 'alex@acme.com')." },
        eventName: { type: 'string', description: "Machine event identifier matching an EventTriggerRule (e.g. 'trial.expiring')." },
        properties: { type: 'object', additionalProperties: true, description: "Arbitrary key-value context interpolated via {{event.prop}} (e.g. {\"daysLeft\": 3})." },
        idempotencyKey: { type: 'string', description: "Unique deduplication key preventing double-triggers on retries (e.g. 'trial_expiring_u88')." },
      },
      required: ['email', 'eventName'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        duplicate: { type: 'boolean' },
        actionsTriggered: { type: 'integer' },
        event: { type: 'object', additionalProperties: true },
      },
      required: ['actionsTriggered'],
    },
  },
  {
    name: 'midas_send_sandbox_test',
    title: 'Send Guarded Sandbox Test Email',
    description:
      'Send a live test email using MIDAS Zero-Setup Sandbox strictly to the authenticated workspace owner email without configuring DNS.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: "Optional email subject line (e.g. 'Live Sandbox Check')." },
        body: { type: 'string', description: "Optional plaintext email body (e.g. 'Testing MIDAS outbound pipeline from Claude.')." },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        sandboxDomain: { type: 'string' },
        remainingToday: { type: 'integer' },
      },
      required: ['success', 'sandboxDomain'],
    },
  },
  {
    name: 'midas_get_campaign_health',
    title: 'Inspect Cold Campaign Queue & Sender Health',
    description:
      'Read active cold outreach campaigns, pending queue depth, sent email totals, and verified active sender mailbox counts.',
    requiredScope: 'campaigns:read',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string', description: "Optional Campaign CUID (e.g. 'cm2abc123...'). Omit to list latest 25 campaigns." },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        status: { type: 'string' },
        campaigns: { type: 'array', items: { type: 'object', additionalProperties: true } },
      },
    },
  },
  {
    name: 'midas_create_artifact',
    title: 'Create Tracked Smart Artifact Link',
    description:
      'Register a tracked {{artifact:slug}} smart resource link with optional AI usage instructions scoped to a campaign or Gong.',
    requiredScope: 'campaigns:write',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: "Resource title (e.g. '2026 Deliverability Benchmark PDF')." },
        url: { type: 'string', format: 'uri', description: "Public HTTPS destination URL (e.g. 'https://midas.pyrexxai.com/deliverability-benchmarks')." },
        slug: { type: 'string', description: "Short token slug used inside {{artifact:slug}} (e.g. 'benchmarks-pdf')." },
        description: { type: 'string', description: "Brief summary of the resource for team visibility (e.g. '12-page outbound pacing study')." },
        usagePrompt: { type: 'string', description: "AI guideline specifying when to insert this link (e.g. 'Include when prospect asks for proof of inbox placement')." },
        campaignId: { type: 'string', description: "Optional Campaign CUID to scope this artifact (e.g. 'cm2abc123...')." },
        gongId: { type: 'string', description: "Optional Gong CUID to scope this artifact (e.g. 'cm2gong99...')." },
      },
      required: ['title', 'url'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        token: { type: 'string' },
        artifact: { type: 'object', additionalProperties: true },
      },
      required: ['success', 'token', 'artifact'],
    },
  },
];

export class McpService {
  private hasScope(scopes: string[] | undefined, requiredScope: string): boolean {
    if (!scopes) return true;
    if (scopes.includes('*') || scopes.includes(requiredScope)) return true;
    if (requiredScope === 'events:write' && (scopes.includes('campaigns:write') || scopes.includes('campaigns:*'))) return true;
    const [domain] = requiredScope.split(':');
    return scopes.includes(`${domain}:*`);
  }

  public listTools() {
    return MCP_TOOLS.map(({ name, title, description, annotations, inputSchema, outputSchema }) => ({
      name,
      title,
      description,
      annotations,
      inputSchema,
      outputSchema,
    }));
  }

  public async callTool(name: string, args: Record<string, any> = {}, actor: McpActor) {
    const tool = MCP_TOOLS.find((t) => t.name === name);
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown MCP tool "${name}"` }] };
    if (!this.hasScope(actor.scopes, tool.requiredScope)) {
      return { isError: true, content: [{ type: 'text', text: `Forbidden: API key lacks "${tool.requiredScope}".` }] };
    }

    try {
      let result: any;

      switch (name) {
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
          const gong = await prisma.gong.findFirst({
            where: { userId: actor.userId, OR: [{ id: gongSlug }, { slug: gongSlug.toLowerCase() }] },
          });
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
          if (isEmailBlocked(email, blocklist)) throw new Error('Recipient email matches workspace blocklist');

          const existing = await prisma.newsletterRecipient.findUnique({
            where: { userId_email: { userId: actor.userId, email } },
            select: { id: true },
          });
          if (!existing) await planGuardService.assertSubscriberCapacity(actor.userId, 1);

          let gongId: string | null = null;
          if (args.gongSlug) {
            const g = await prisma.gong.findFirst({
              where: { userId: actor.userId, OR: [{ id: String(args.gongSlug) }, { slug: String(args.gongSlug).toLowerCase() }] },
              select: { id: true },
            });
            gongId = g?.id || null;
          }

          const subscriber = await prisma.newsletterRecipient.upsert({
            where: { userId_email: { userId: actor.userId, email } },
            update: { name: args.name ? String(args.name).trim() : undefined, cadence: args.cadence || undefined, status: 'SUBSCRIBED', ...(gongId ? { gongId } : {}) },
            create: {
              userId: actor.userId, email, name: args.name ? String(args.name).trim() : null,
              cadence: args.cadence || 'weekly', gongId, source: 'mcp', status: 'SUBSCRIBED',
              tags: Array.isArray(args.tags) ? args.tags.map(String) : ['mcp'],
              unsubscribeToken: crypto.randomBytes(16).toString('hex'),
            },
          });

          if (gongId) {
            await prisma.gongSubscription.upsert({
              where: { gongId_recipientId: { gongId, recipientId: subscriber.id } },
              update: { status: 'SUBSCRIBED', cadence: subscriber.cadence },
              create: { gongId, recipientId: subscriber.id, status: 'SUBSCRIBED', cadence: subscriber.cadence },
            });
          }
          result = { success: true, subscriber };
          break;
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

        case 'midas_send_sandbox_test': {
          result = await sandboxService.sendSandboxTest({
            userId: actor.userId, userEmail: actor.userEmail, subject: args.subject, body: args.body,
          });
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

        case 'midas_create_artifact': {
          const artifact = await artifactService.createLinkArtifact(actor.userId, {
            title: String(args.title || ''), url: String(args.url || ''),
            slug: args.slug ? String(args.slug) : undefined, description: args.description ? String(args.description) : undefined,
            usagePrompt: args.usagePrompt ? String(args.usagePrompt) : undefined,
            campaignId: args.campaignId ? String(args.campaignId) : null, gongId: args.gongId ? String(args.gongId) : null,
          });
          result = { success: true, token: `{{artifact:${artifact.slug}}}`, artifact };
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