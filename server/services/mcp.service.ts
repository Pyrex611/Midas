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

interface McpToolDef {
  name: string;
  description: string;
  requiredScope: string;
  inputSchema: object;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'midas_create_gong_channel',
    description:
      'Create a Town Crier Gong newsletter or lead-magnet channel with an auto-provisioned write-only midas_pk_ publishable key, isolated mailbox option, and sub-60s welcome autoresponder.',
    requiredScope: 'town_crier:write',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Human-readable channel title' },
        slug: { type: 'string', description: 'URL-safe slug (e.g. weekly-alpha)' },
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
    description:
      'Generate ready-to-paste zero-CSS-conflict Shadow DOM Web Component HTML modal, Next.js 1-line proxy (@midas-aem/client/next), and React <MidasModal /> snippets pre-filled with the Gong midas_pk_ key.',
    requiredScope: 'town_crier:read',
    inputSchema: {
      type: 'object',
      properties: {
        gongSlug: { type: 'string', description: 'Slug or ID of the target Gong channel' },
        headline: { type: 'string' },
        themeMode: { type: 'string', enum: ['custom', 'match-host'] },
      },
      required: ['gongSlug'],
    },
  },
  {
    name: 'midas_subscribe_contact',
    description:
      'Subscribe or update a contact on a Town Crier Gong newsletter channel, triggering any preset welcome lead-magnet email and cross-engine cold-outreach pause protection.',
    requiredScope: 'town_crier:write',
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string' },
        name: { type: 'string' },
        gongSlug: { type: 'string' },
        cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'] },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['email'],
    },
  },
  {
    name: 'midas_track_event',
    description:
      'Emit a SaaS behavioral product event (with idempotencyKey) to trigger matching transactional emails, Gong newsletter subscriptions, or cold outbound sequence enrollments.',
    requiredScope: 'events:write',
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string' },
        eventName: { type: 'string', description: 'Event name such as trial.expiring or user.upgraded' },
        properties: { type: 'object' },
      },
      required: ['email', 'eventName'],
    },
  },
  {
    name: 'midas_send_sandbox_test',
    description:
      'Send a guarded Zero-Setup Sandbox test email strictly to the authenticated workspace owner inbox—no custom DNS configuration required.',
    requiredScope: 'campaigns:write',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        body: { type: 'string' },
      },
    },
  },
  {
    name: 'midas_get_campaign_health',
    description:
      'Inspect cold B2B email outreach campaigns, bounded queue depth, multi-sender rotation assignments, and deliverability health diagnostics.',
    requiredScope: 'campaigns:read',
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string', description: 'Optional campaign CUID; omit to list recent campaigns' },
      },
    },
  },
  {
    name: 'midas_create_artifact',
    description:
      'Register a tracked {{artifact:slug}} smart link resource scoped to a campaign or Gong channel for automatic AI insertion and click telemetry.',
    requiredScope: 'campaigns:write',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        url: { type: 'string' },
        slug: { type: 'string' },
        description: { type: 'string' },
        usagePrompt: { type: 'string' },
        campaignId: { type: 'string' },
        gongId: { type: 'string' },
      },
      required: ['title', 'url'],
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
    return MCP_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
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

      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    } catch (err: any) {
      return { isError: true, content: [{ type: 'text', text: err?.message || 'Tool execution failed' }] };
    }
  }
}

export const mcpService = new McpService();