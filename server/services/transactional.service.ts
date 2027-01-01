import crypto from 'crypto';
import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { isEmailBlocked } from '../lib/blocklist';
import { claimWebhookEvent } from '../lib/webhookEvents';
import { logger } from '../config/logger';
import { webhookDispatchService } from './webhookDispatch.service';
import { planGuardService } from './billing/planGuard.service';
import { BrevoProvider, brevoApiRequest, BrevoApiError } from './esp/brevo.provider';
import { SmtpProvider, verifySmtpTransport } from './esp/smtp.provider';
import { MailgunProvider } from './esp/mailgun.provider';
import { recordWorkspaceAudit } from '../lib/workspaceAudit';
import type { EspAttachment, EspSendResult } from './esp/types';
import {
  isValidEmail,
  normalizeEmail,
  normalizeVariableDefs,
  isSafeHttpUrl,
  renderTransactionalTemplate,
  TemplateVariableDef,
  RenderedTemplate,
} from '../lib/transactionalRender';

export type TxCategory = 'transactional' | 'operational';

export interface TxErrorBody {
  status: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

export class TxError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string>;
  constructor(status: number, code: string, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export type TxRole = 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';

export interface TxProject {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  defaultFromEmail: string | null;
  defaultFromName: string | null;
  allowedFromDomains: string[];
  attachmentsEnabled?: boolean;
}

export interface TxContext {
  userId: string;
  workspaceId: string;
  workspaceName: string;
  workspaceOwnerId: string;
  project: TxProject;
  role: TxRole;
  apiKeyId?: string;
}

export interface TxAttachmentInput {
  filename?: string;
  url?: string;
  contentType?: string;
}

interface ManagedSender {
  domainName: string;
  fromEmail: string;
  fromName: string;
  apiKey: string;
  region: 'us' | 'eu';
}

interface DeliveryConfig {
  mode: 'brevo' | 'managed';
  provider: 'brevo' | 'midas';
  fromEmail: string;
  fromName: string;
  replyTo: string | null;
  domain: any;
  apiKey: string | null;
  relay: any;
  managed: ManagedSender | null;
}

export interface SendInput {
  to?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  groups?: string[];
  template?: string;
  subject?: string;
  html?: string;
  htmlBody?: string;
  text?: string;
  textBody?: string;
  variables?: Record<string, any>;
  from?: string | { email?: string; name?: string };
  replyTo?: string;
  category?: string;
  correlationId?: string;
  metadata?: Record<string, any>;
  idempotencyKey?: string;
  dryRun?: boolean;
  simulate?: boolean;
  projectSlug?: string;
  layout?: string;
  attachments?: TxAttachmentInput[];
}

const MAX_RECIPIENTS = 20;
const MAX_BODY_BYTES = 256 * 1024;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,60}$/;
const GROUP_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,60}$/;
const ALLOWED_LAYOUTS = ['inherit', 'card', 'editorial', 'minimal', 'plain'];
const WORKSPACE_ROLES: TxRole[] = ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER'];
const BREVO_RELAY_HOST = 'smtp-relay.brevo.com';
const BREVO_RELAY_PORT = 587;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

function normalizeRole(raw: unknown): TxRole | null {
  const value = String(raw || '').trim().toUpperCase();
  return (WORKSPACE_ROLES as string[]).includes(value) ? (value as TxRole) : null;
}

function parseBrevoRelayConfig(encrypted: string | null | undefined): { host: string; port: number; secure: boolean; user: string; pass: string } | null {
  const raw = tryDecrypt(encrypted);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (String(parsed?.host || '').toLowerCase() !== BREVO_RELAY_HOST) return null;
    if (!parsed?.user || !parsed?.pass) return null;
    return {
      host: BREVO_RELAY_HOST,
      port: Number(parsed.port) || BREVO_RELAY_PORT,
      secure: Boolean(parsed.secure),
      user: String(parsed.user),
      pass: String(parsed.pass),
    };
  } catch {
    return null;
  }
}

function sanitizeAttachmentFilename(raw: unknown): string {
  const base = String(raw ?? '').trim().replace(/[\\/]+/g, '_');
  const clean = base.replace(/[\r\n\t]/g, ' ').replace(/[^A-Za-z0-9._ ()+\-]/g, '_').replace(/^\.+/, '').trim();
  if (!clean) throw new TxError(422, 'validation_failed', 'Attachment filename is required');
  if (clean.length > 200) throw new TxError(422, 'validation_failed', 'Attachment filename must be 200 characters or fewer');
  return clean;
}

function hasCrlf(value: unknown): boolean {
  return /[\r\n]/.test(String(value ?? ''));
}

function safeSlug(value: unknown, label: string): string {
  const clean = String(value ?? '').trim().toLowerCase();
  if (!SLUG_RE.test(clean)) {
    throw new TxError(422, 'validation_failed', `${label} must be 2-61 characters of lowercase letters, numbers, dashes or underscores`, { [label]: 'Invalid slug' });
  }
  return clean;
}

export const STARTER_TEMPLATES: Array<{
  slug: string;
  name: string;
  description: string;
  category: string;
  subject: string;
  htmlBody: string;
  layout: string;
  variablesJson: TemplateVariableDef[];
}> = [
  {
    slug: 'shopping-request',
    name: 'Shopping request',
    description: 'Notify managers and Jay when a shopping request is created.',
    category: 'operational',
    subject: '{{#if urgent}}[Urgent] {{/if}}Shopping request: {{item}} ({{quantity}} {{unit}})',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">Shopping request{{#if urgent}} — urgent{{/if}}</h2>' +
      '<p style="margin:0 0 8px;"><strong>Item:</strong> {{item}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Quantity:</strong> {{quantity}} {{unit}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Requested by:</strong> {{requestedBy}}</p>' +
      '{{#if note}}<p style="margin:0 0 8px;"><strong>Note:</strong> {{note}}</p>{{/if}}' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Open request</a></p>{{/if}}',
    variablesJson: [
      { key: 'urgent', type: 'boolean', required: false, sample: true },
      { key: 'item', type: 'string', required: true, sample: 'Olive oil' },
      { key: 'quantity', type: 'number', required: true, sample: 6 },
      { key: 'unit', type: 'string', required: true, sample: 'bottles' },
      { key: 'requestedBy', type: 'string', required: true, sample: 'Chef Maya' },
      { key: 'note', type: 'string', required: false, sample: 'Cold-pressed if available' },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/console/shopping/1' },
    ],
  },
  {
    slug: 'order-alert',
    name: 'Order alert',
    description: 'Notify the kitchen when a paid order arrives or a payment mismatch is detected.',
    category: 'operational',
    subject: 'Order alert: {{orderCode}} — {{customer}} ({{total}})',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">New order {{orderCode}}</h2>' +
      '<p style="margin:0 0 8px;"><strong>Customer:</strong> {{customer}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Total:</strong> {{total}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Items:</strong></p>' +
      '<ul style="margin:0 0 12px;padding-left:20px;">{{#each items}}<li>{{this}}</li>{{/each}}</ul>' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Open order</a></p>{{/if}}',
    variablesJson: [
      { key: 'orderCode', type: 'string', required: true, sample: 'JB-1042' },
      { key: 'customer', type: 'string', required: true, sample: 'Alex Mercer' },
      { key: 'total', type: 'string', required: true, sample: '$42.50' },
      { key: 'items', type: 'list', required: true, sample: ['2x Flat white', '1x Croissant'] },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/console/orders/1042' },
    ],
  },
  {
    slug: 'feedback-notice',
    name: 'Feedback notice',
    description: 'Notify a supervisor about customer feedback submitted from a staff QR code.',
    category: 'operational',
    subject: '{{kind}} feedback for {{staffName}} ({{rating}}/5)',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">Customer feedback</h2>' +
      '<p style="margin:0 0 8px;"><strong>Staff member:</strong> {{staffName}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Kind:</strong> {{kind}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Rating:</strong> {{rating}}/5</p>' +
      '<p style="margin:0 0 8px;"><strong>Message:</strong> {{message}}</p>' +
      '{{#if customerName}}<p style="margin:0 0 8px;"><strong>Customer:</strong> {{customerName}}</p>{{/if}}' +
      '{{#if customerContact}}<p style="margin:0 0 8px;"><strong>Contact:</strong> {{customerContact}}</p>{{/if}}' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Open feedback</a></p>{{/if}}',
    variablesJson: [
      { key: 'staffName', type: 'string', required: true, sample: 'Sam Rivera' },
      { key: 'kind', type: 'string', required: true, sample: 'Complaint' },
      { key: 'rating', type: 'number', required: true, sample: 4 },
      { key: 'message', type: 'string', required: true, sample: 'Waited a little long for the bill.' },
      { key: 'customerName', type: 'string', required: false, sample: 'Alex Mercer' },
      { key: 'customerContact', type: 'string', required: false, sample: 'alex@example.com' },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/console/feedback/1' },
    ],
  },
  {
    slug: 'fine-notice',
    name: 'Fine notice',
    description: 'Notify a staff member when a fine is recorded.',
    category: 'transactional',
    subject: 'Fine notice: {{amount}} — {{reason}}',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">Fine recorded</h2>' +
      '<p style="margin:0 0 8px;">Hi {{name}},</p>' +
      '<p style="margin:0 0 8px;"><strong>Amount:</strong> {{amount}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Reason:</strong> {{reason}}</p>' +
      '<p style="margin:0 0 8px;"><strong>Date:</strong> {{date}}</p>' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">View fines summary</a></p>{{/if}}',
    variablesJson: [
      { key: 'name', type: 'string', required: true, sample: 'Sam Rivera' },
      { key: 'amount', type: 'string', required: true, sample: '$25.00' },
      { key: 'reason', type: 'string', required: true, sample: 'Late shift no-show' },
      { key: 'date', type: 'string', required: true, sample: '2026-12-30' },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/console/staff/fines' },
    ],
  },
  {
    slug: 'internal-alert',
    name: 'Internal alert',
    description: 'Generic operational alert for internal teams.',
    category: 'operational',
    subject: '{{#if severity}}[{{severity}}] {{/if}}{{title}}',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">{{title}}</h2>' +
      '<p style="margin:0 0 12px;">{{message}}</p>' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Open in console</a></p>{{/if}}',
    variablesJson: [
      { key: 'severity', type: 'string', required: false, sample: 'Warning' },
      { key: 'title', type: 'string', required: true, sample: 'Payment mismatch detected' },
      { key: 'message', type: 'string', required: true, sample: 'Order JB-1042 was marked paid but the amount differs.' },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/console/orders/1042' },
    ],
  },
  {
    slug: 'account-notice',
    name: 'Account notice',
    description: 'Welcome, account status and related transactional notices.',
    category: 'transactional',
    subject: '{{headline}}',
    layout: 'card',
    htmlBody:
      '<h2 style="margin:0 0 12px;font-size:20px;">{{headline}}</h2>' +
      '<p style="margin:0 0 12px;">{{message}}</p>' +
      '{{#if link}}<p style="margin:20px 0 0;"><a href="{{link}}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Continue</a></p>{{/if}}',
    variablesJson: [
      { key: 'headline', type: 'string', required: true, sample: 'Welcome to Jay\'s Bistro' },
      { key: 'message', type: 'string', required: true, sample: 'Your account is ready to use.' },
      { key: 'link', type: 'url', required: false, sample: 'https://example.com/account' },
    ],
  },
];

function serializeTemplate(t: any) {
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    description: t.description || null,
    category: t.category,
    subject: t.subject,
    htmlBody: t.htmlBody,
    textBody: t.textBody || null,
    layout: t.layout,
    fromName: t.fromName || null,
    replyTo: t.replyTo || null,
    variables: normalizeVariableDefs(t.variablesJson),
    version: t.version,
    isActive: t.isActive,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function normalizeEmailList(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const arr = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(',')) {
      const clean = normalizeEmail(part);
      if (clean) out.push(clean);
    }
  }
  return out;
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

function statusToApi(status: string): string {
  return String(status || '').toLowerCase();
}

export class TransactionalService {
  private brevo = new BrevoProvider();

  private txErrorFromBrevo(err: any): TxError {
    if (err instanceof TxError) return err;
    const code = err?.code || 'provider_error';
    const status = code === 'auth_failed' ? 422 : code === 'rate_limited' ? 429 : code === 'timeout' ? 504 : 502;
    return new TxError(status, code, err?.message || 'Brevo request failed');
  }

  async getOrCreateWorkspace(userId: string, email?: string) {
    let workspace = await prisma.workspace.findUnique({ where: { ownerId: userId } });
    if (!workspace) {
      const membership = await prisma.workspaceMember
        ?.findFirst?.({ where: { userId }, include: { workspace: true } })
        .catch(() => null);
      if (membership?.workspace) return membership.workspace;
      const fallbackName = email ? `${email.split('@')[0]}'s workspace` : 'Personal workspace';
      try {
        workspace = await prisma.workspace.create({ data: { ownerId: userId, name: fallbackName } });
      } catch (err: any) {
        if (err?.code === 'P2002') workspace = await prisma.workspace.findUnique({ where: { ownerId: userId } });
        if (!workspace) throw err;
      }
      await prisma.workspaceMember?.create?.({ data: { workspaceId: workspace.id, userId, role: 'OWNER' } }).catch(() => {});
    }
    return workspace;
  }

  private async roleForWorkspace(workspace: { id: string; ownerId: string }, userId: string): Promise<TxRole> {
    if (workspace.ownerId === userId) return 'OWNER';
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId } },
      select: { role: true },
    });
    const role = normalizeRole(member?.role);
    if (!role) throw new TxError(403, 'workspace_access_denied', 'You do not have access to this workspace');
    return role;
  }

  private assertRole(ctx: TxContext, allowed: TxRole[], action: string) {
    if (ctx.apiKeyId) return;
    if (!allowed.includes(ctx.role)) {
      throw new TxError(403, 'insufficient_role', `Workspace role ${ctx.role} cannot ${action}`);
    }
  }

  async getOrCreateProject(workspaceId: string, slug = 'default', name = 'Default project') {
    let project = await prisma.project.findUnique({ where: { workspaceId_slug: { workspaceId, slug } } });
    if (!project) {
      try {
        project = await prisma.project.create({ data: { workspaceId, slug, name } });
      } catch (err: any) {
        if (err?.code === 'P2002') project = await prisma.project.findUnique({ where: { workspaceId_slug: { workspaceId, slug } } });
        if (!project) throw err;
      }
      await this.seedTemplates(workspaceId, project.id).catch((err) => {
        logger.warn({ err: err?.message }, '[TRANSACTIONAL] Failed to seed starter templates');
      });
    }
    return project;
  }

  async resolveContext(userId: string, opts: { projectSlug?: string; keyId?: string; userEmail?: string } = {}): Promise<TxContext> {
    const workspace = await this.getOrCreateWorkspace(userId, opts.userEmail);
    const role = await this.roleForWorkspace(workspace as any, userId);
    let projectRef = opts.projectSlug ? String(opts.projectSlug).trim() : '';
    let boundProjectId: string | null = null;
    if (opts.keyId) {
      const key = await prisma.apiKey.findUnique({ where: { id: opts.keyId }, select: { projectId: true } });
      boundProjectId = key?.projectId || null;
    }
    if (boundProjectId) {
      const bound = await prisma.project.findFirst({ where: { id: boundProjectId, workspaceId: workspace.id } });
      if (!bound) throw new TxError(403, 'project_scope_denied', 'This API key is bound to a project that no longer exists');
      if (projectRef && projectRef !== bound.slug && projectRef !== bound.id) {
        throw new TxError(403, 'project_scope_denied', 'This API key is bound to a different project');
      }
      return { userId, workspaceId: workspace.id, workspaceName: workspace.name, workspaceOwnerId: workspace.ownerId, project: bound, role, apiKeyId: opts.keyId };
    }
    let project: any;
    if (projectRef) {
      project = await prisma.project.findFirst({
        where: { workspaceId: workspace.id, OR: [{ slug: projectRef }, { id: projectRef }] },
      });
      if (!project) throw new TxError(404, 'project_not_found', `Project "${projectRef}" was not found in this workspace`);
    } else {
      project = await this.getOrCreateProject(workspace.id);
    }
    return { userId, workspaceId: workspace.id, workspaceName: workspace.name, workspaceOwnerId: workspace.ownerId, project, role, apiKeyId: opts.keyId };
  }

  async listMembers(ctx: TxContext) {
    const workspace = await prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { ownerId: true } });
    if (!workspace) throw new TxError(404, 'workspace_not_found', 'Workspace not found');
    const rows = await prisma.workspaceMember.findMany({
      where: { workspaceId: ctx.workspaceId },
      orderBy: { createdAt: 'asc' },
    });
    const userIds = Array.from(new Set<string>([workspace.ownerId, ...rows.map((r) => r.userId)]));
    const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true } });
    const emailById = new Map(users.map((u) => [u.id, u.email]));
    const members: Array<{ id: string; userId: string; email: string; role: TxRole; createdAt: string | Date; isOwner?: boolean }> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const isOwner = row.userId === workspace.ownerId;
      members.push({
        id: row.id,
        userId: row.userId,
        email: emailById.get(row.userId) || '',
        role: isOwner ? 'OWNER' : normalizeRole(row.role) || 'VIEWER',
        ...(isOwner ? { isOwner: true } : {}),
        createdAt: row.createdAt,
      });
      seen.add(row.userId);
    }
    if (!seen.has(workspace.ownerId)) {
      members.unshift({
        id: 'owner',
        userId: workspace.ownerId,
        email: emailById.get(workspace.ownerId) || '',
        role: 'OWNER',
        isOwner: true,
        createdAt: new Date(0),
      });
    }
    return { workspace: { id: ctx.workspaceId, name: ctx.workspaceName }, members };
  }

  private validateMemberRole(raw: unknown, allowOwner = false): TxRole {
    const role = normalizeRole(raw);
    if (!role || (!allowOwner && role === 'OWNER')) {
      const allowed = allowOwner ? WORKSPACE_ROLES : (['ADMIN', 'DEVELOPER', 'VIEWER'] as TxRole[]);
      throw new TxError(422, 'validation_failed', `role must be one of: ${allowed.join(', ')}`);
    }
    return role;
  }

  async addMember(ctx: TxContext, input: { email?: string; role?: string }) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage workspace members');
    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) throw new TxError(422, 'validation_failed', 'A valid email is required', { email: 'Invalid email' });
    const role = this.validateMemberRole(input.role || 'DEVELOPER');
    const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, email: true } });
    if (!user) throw new TxError(404, 'user_not_found', `No MIDAS account found for "${email}". Ask them to sign up first, then add them again.`);
    const workspace = await prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { ownerId: true } });
    if (workspace?.ownerId === user.id) throw new TxError(409, 'member_exists', 'That user is already the workspace owner');
    const existing = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: user.id } } });
    if (existing) throw new TxError(409, 'member_exists', 'That user is already a member of this workspace');
    const created = await prisma.workspaceMember.create({ data: { workspaceId: ctx.workspaceId, userId: user.id, role } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'member.added', targetType: 'member', targetId: created.id, metadata: { email: user.email, role } });
    return { id: created.id, userId: created.userId, email: user.email, role, createdAt: created.createdAt };
  }

  async updateMember(ctx: TxContext, memberId: string, input: { role?: string }) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage workspace members');
    const member = await prisma.workspaceMember.findFirst({ where: { id: String(memberId || ''), workspaceId: ctx.workspaceId } });
    if (!member) throw new TxError(404, 'member_not_found', 'Workspace member not found');
    const workspace = await prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { ownerId: true } });
    if (workspace?.ownerId === member.userId) throw new TxError(403, 'owner_immutable', 'The workspace owner role cannot be changed');
    const role = this.validateMemberRole(input.role);
    if (ctx.role === 'ADMIN' && role === 'ADMIN' && member.role === 'ADMIN' && member.userId !== ctx.userId) {
      throw new TxError(403, 'insufficient_role', 'Only the workspace owner can change another admin');
    }
    const updated = await prisma.workspaceMember.update({ where: { id: member.id }, data: { role } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'member.updated', targetType: 'member', targetId: updated.id, metadata: { userId: updated.userId, role } });
    return { id: updated.id, userId: updated.userId, role: updated.role, createdAt: updated.createdAt };
  }

  async removeMember(ctx: TxContext, memberId: string) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage workspace members');
    const member = await prisma.workspaceMember.findFirst({ where: { id: String(memberId || ''), workspaceId: ctx.workspaceId } });
    if (!member) throw new TxError(404, 'member_not_found', 'Workspace member not found');
    const workspace = await prisma.workspace.findUnique({ where: { id: ctx.workspaceId }, select: { ownerId: true } });
    if (workspace?.ownerId === member.userId) throw new TxError(403, 'owner_immutable', 'The workspace owner cannot be removed');
    if (ctx.role === 'ADMIN' && member.role === 'ADMIN' && member.userId !== ctx.userId) {
      throw new TxError(403, 'insufficient_role', 'Only the workspace owner can remove another admin');
    }
    await prisma.workspaceMember.delete({ where: { id: member.id } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'member.removed', targetType: 'member', targetId: member.id, metadata: { userId: member.userId, role: member.role } });
    return { success: true };
  }

  async listAuditLogs(ctx: TxContext, limit = 50) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'read workspace audit logs');
    const take = Math.min(100, Math.max(1, Number(limit) || 50));
    const rows = await prisma.workspaceAuditLog.findMany({ where: { workspaceId: ctx.workspaceId }, orderBy: { createdAt: 'desc' }, take });
    return {
      logs: rows.map((row) => ({
        id: row.id,
        actorId: row.actorId || null,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId || null,
        metadata: row.metadata || null,
        createdAt: row.createdAt,
      })),
    };
  }

  async listProjects(userId: string, userEmail?: string) {
    const workspace = await this.getOrCreateWorkspace(userId, userEmail);
    await this.getOrCreateProject(workspace.id);
    const projects = await prisma.project.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: 'asc' } });
    return {
      workspace: { id: workspace.id, name: workspace.name },
      projects: projects.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        defaultFromEmail: p.defaultFromEmail,
        defaultFromName: p.defaultFromName,
        allowedFromDomains: p.allowedFromDomains,
        attachmentsEnabled: p.attachmentsEnabled ?? false,
        createdAt: p.createdAt,
      })),
    };
  }

  async updateProject(userId: string, slug: string, input: { attachmentsEnabled?: boolean }, opts: { userEmail?: string } = {}) {
    const workspace = await this.getOrCreateWorkspace(userId, opts.userEmail);
    const role = await this.roleForWorkspace(workspace as any, userId);
    if (!['OWNER', 'ADMIN'].includes(role)) throw new TxError(403, 'insufficient_role', `Workspace role ${role} cannot update projects`);
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const project = await prisma.project.findFirst({ where: { workspaceId: workspace.id, OR: [{ slug: cleanSlug }, { id: cleanSlug }] } });
    if (!project) throw new TxError(404, 'project_not_found', `Project "${slug}" was not found in this workspace`);
    const data: any = {};
    if (input.attachmentsEnabled !== undefined) data.attachmentsEnabled = Boolean(input.attachmentsEnabled);
    const updated = Object.keys(data).length ? await prisma.project.update({ where: { id: project.id }, data }) : project;
    await recordWorkspaceAudit({ workspaceId: workspace.id, actorId: userId, action: 'project.updated', targetType: 'project', targetId: updated.id, metadata: { slug: updated.slug, ...data } });
    return {
      id: updated.id,
      slug: updated.slug,
      name: updated.name,
      defaultFromEmail: updated.defaultFromEmail,
      defaultFromName: updated.defaultFromName,
      allowedFromDomains: updated.allowedFromDomains,
      attachmentsEnabled: updated.attachmentsEnabled ?? false,
      createdAt: updated.createdAt,
    };
  }

  async createProject(userId: string, input: { slug?: string; name?: string; defaultFromEmail?: string; defaultFromName?: string; attachmentsEnabled?: boolean }, userEmail?: string) {
    const workspace = await this.getOrCreateWorkspace(userId, userEmail);
    const role = await this.roleForWorkspace(workspace as any, userId);
    if (!['OWNER', 'ADMIN'].includes(role)) throw new TxError(403, 'insufficient_role', `Workspace role ${role} cannot create projects`);
    const slug = safeSlug(input.slug, 'slug');
    const name = String(input.name || slug).trim().slice(0, 120) || slug;
    const existing = await prisma.project.findUnique({ where: { workspaceId_slug: { workspaceId: workspace.id, slug } } });
    if (existing) throw new TxError(409, 'project_exists', `Project "${slug}" already exists`);
    const defaultFromEmail = input.defaultFromEmail ? normalizeEmail(input.defaultFromEmail) : null;
    if (defaultFromEmail && !isValidEmail(defaultFromEmail)) throw new TxError(422, 'validation_failed', 'defaultFromEmail must be a valid email');
    const project = await prisma.project.create({
      data: {
        workspaceId: workspace.id,
        slug,
        name,
        defaultFromEmail,
        defaultFromName: input.defaultFromName ? String(input.defaultFromName).trim().slice(0, 120) : null,
        allowedFromDomains: defaultFromEmail ? [defaultFromEmail.split('@')[1]] : [],
        attachmentsEnabled: Boolean(input.attachmentsEnabled),
      },
    });
    await this.seedTemplates(workspace.id, project.id);
    await recordWorkspaceAudit({ workspaceId: workspace.id, actorId: userId, action: 'project.created', targetType: 'project', targetId: project.id, metadata: { slug: project.slug } });
    return {
      id: project.id,
      slug: project.slug,
      name: project.name,
      defaultFromEmail: project.defaultFromEmail,
      defaultFromName: project.defaultFromName,
      allowedFromDomains: project.allowedFromDomains,
      attachmentsEnabled: project.attachmentsEnabled ?? false,
      createdAt: project.createdAt,
    };
  }

  async seedTemplates(workspaceId: string, projectId: string, createdBy?: string) {
    let created = 0;
    for (const def of STARTER_TEMPLATES) {
      const existing = await prisma.transactionalTemplate.findUnique({
        where: { projectId_slug: { projectId, slug: def.slug } },
      });
      if (existing) continue;
      await prisma.transactionalTemplate.create({
        data: {
          workspaceId,
          projectId,
          slug: def.slug,
          name: def.name,
          description: def.description,
          category: def.category,
          subject: def.subject,
          htmlBody: def.htmlBody,
          layout: def.layout,
          variablesJson: def.variablesJson as any,
          createdBy: createdBy || null,
          versions: {
            create: {
              version: 1,
              subject: def.subject,
              htmlBody: def.htmlBody,
              layout: def.layout,
              variablesJson: def.variablesJson as any,
            },
          },
        },
      });
      created++;
    }
    return { created, skipped: STARTER_TEMPLATES.length - created };
  }

  async listTemplates(ctx: TxContext) {
    const templates = await prisma.transactionalTemplate.findMany({
      where: { projectId: ctx.project.id },
      orderBy: { slug: 'asc' },
    });
    return templates.map(serializeTemplate);
  }

  async getTemplate(ctx: TxContext, slug: string) {
    const template = await prisma.transactionalTemplate.findFirst({
      where: { projectId: ctx.project.id, slug: String(slug || '').trim().toLowerCase() },
      include: { versions: { orderBy: { version: 'desc' }, take: 20 } },
    });
    if (!template) throw new TxError(404, 'template_not_found', `Template "${slug}" was not found in this project`);
    return { ...serializeTemplate(template), versions: template.versions.map((v) => serializeTemplate({ ...v, id: v.id, slug: template.slug, name: template.name, isActive: true, createdAt: v.createdAt, updatedAt: v.createdAt })) };
  }

  async createTemplate(ctx: TxContext, input: any) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage templates');
    const slug = safeSlug(input.slug, 'slug');
    const subject = String(input.subject || '').trim();
    const htmlBody = String(input.htmlBody ?? input.html ?? '').trim();
    if (!subject) throw new TxError(422, 'validation_failed', 'subject is required', { subject: 'Required' });
    if (!htmlBody) throw new TxError(422, 'validation_failed', 'htmlBody is required', { htmlBody: 'Required' });
    if (hasCrlf(subject)) throw new TxError(422, 'validation_failed', 'subject must not contain line breaks');
    const layout = String(input.layout || 'inherit').toLowerCase();
    if (!ALLOWED_LAYOUTS.includes(layout)) throw new TxError(422, 'validation_failed', `layout must be one of: ${ALLOWED_LAYOUTS.join(', ')}`);
    const category = String(input.category || 'operational').toLowerCase();
    if (category === 'marketing') throw new TxError(422, 'validation_failed', 'Marketing templates belong in Town Crier or campaigns, not transactional templates');
    if (!['transactional', 'operational'].includes(category)) throw new TxError(422, 'validation_failed', 'category must be transactional or operational');
    if (input.replyTo && (!isValidEmail(String(input.replyTo)) || hasCrlf(input.replyTo))) {
      throw new TxError(422, 'validation_failed', 'replyTo must be a valid email address');
    }
    const existing = await prisma.transactionalTemplate.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug } } });
    if (existing) throw new TxError(409, 'template_exists', `Template "${slug}" already exists in this project`);
    const variables = Array.isArray(input.variables) ? input.variables : normalizeVariableDefs(input.variablesJson);
    const created = await prisma.transactionalTemplate.create({
      data: {
        workspaceId: ctx.workspaceId,
        projectId: ctx.project.id,
        slug,
        name: String(input.name || slug).trim().slice(0, 120),
        description: input.description ? String(input.description).slice(0, 500) : null,
        category,
        subject,
        htmlBody,
        textBody: input.textBody ? String(input.textBody) : input.text ? String(input.text) : null,
        layout,
        fromName: input.fromName ? String(input.fromName).slice(0, 120) : null,
        replyTo: input.replyTo ? normalizeEmail(input.replyTo) : null,
        variablesJson: variables as any,
        isActive: input.isActive === undefined ? true : Boolean(input.isActive),
        createdBy: ctx.userId,
        versions: {
          create: {
            version: 1,
            subject,
            htmlBody,
            textBody: input.textBody ? String(input.textBody) : input.text ? String(input.text) : null,
            layout,
            fromName: input.fromName ? String(input.fromName).slice(0, 120) : null,
            replyTo: input.replyTo ? normalizeEmail(input.replyTo) : null,
            variablesJson: variables as any,
          },
        },
      },
    });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'template.created', targetType: 'template', targetId: created.id, metadata: { slug, version: 1, project: ctx.project.slug } });
    return serializeTemplate(created);
  }

  async updateTemplate(ctx: TxContext, slug: string, input: any) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage templates');
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const existing = await prisma.transactionalTemplate.findUnique({
      where: { projectId_slug: { projectId: ctx.project.id, slug: cleanSlug } },
    });
    if (!existing) throw new TxError(404, 'template_not_found', `Template "${slug}" was not found in this project`);
    const subject = input.subject !== undefined ? String(input.subject).trim() : existing.subject;
    const htmlBody = input.htmlBody !== undefined ? String(input.htmlBody).trim() : input.html !== undefined ? String(input.html).trim() : existing.htmlBody;
    const textBody = input.textBody !== undefined ? (input.textBody ? String(input.textBody) : null) : input.text !== undefined ? (input.text ? String(input.text) : null) : existing.textBody;
    if (!subject) throw new TxError(422, 'validation_failed', 'subject is required');
    if (!htmlBody) throw new TxError(422, 'validation_failed', 'htmlBody is required');
    if (hasCrlf(subject)) throw new TxError(422, 'validation_failed', 'subject must not contain line breaks');
    const layout = input.layout !== undefined ? String(input.layout).toLowerCase() : existing.layout;
    if (!ALLOWED_LAYOUTS.includes(layout)) throw new TxError(422, 'validation_failed', `layout must be one of: ${ALLOWED_LAYOUTS.join(', ')}`);
    const category = input.category !== undefined ? String(input.category).toLowerCase() : existing.category;
    if (category === 'marketing' || !['transactional', 'operational'].includes(category)) {
      throw new TxError(422, 'validation_failed', 'category must be transactional or operational');
    }
    if (input.replyTo && (!isValidEmail(String(input.replyTo)) || hasCrlf(input.replyTo))) {
      throw new TxError(422, 'validation_failed', 'replyTo must be a valid email address');
    }
    const variables =
      input.variables !== undefined
        ? Array.isArray(input.variables) ? input.variables : normalizeVariableDefs(input.variables)
        : input.variablesJson !== undefined
          ? normalizeVariableDefs(input.variablesJson)
          : normalizeVariableDefs(existing.variablesJson);
    const nextVersion = existing.version + 1;
    const fromName = input.fromName !== undefined ? (input.fromName ? String(input.fromName).slice(0, 120) : null) : existing.fromName;
    const replyTo = input.replyTo !== undefined ? (input.replyTo ? normalizeEmail(input.replyTo) : null) : existing.replyTo;
    const isActive = input.isActive !== undefined ? Boolean(input.isActive) : existing.isActive;
    const updated = await prisma.transactionalTemplate.update({
      where: { id: existing.id },
      data: {
        name: input.name !== undefined ? String(input.name).trim().slice(0, 120) : existing.name,
        description: input.description !== undefined ? (input.description ? String(input.description).slice(0, 500) : null) : existing.description,
        category,
        subject,
        htmlBody,
        textBody,
        layout,
        fromName,
        replyTo,
        variablesJson: variables as any,
        isActive,
        version: nextVersion,
        versions: {
          create: {
            version: nextVersion,
            subject,
            htmlBody,
            textBody,
            layout,
            fromName,
            replyTo,
            variablesJson: variables as any,
          },
        },
      },
    });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'template.updated', targetType: 'template', targetId: updated.id, metadata: { slug: cleanSlug, version: nextVersion, project: ctx.project.slug } });
    return serializeTemplate(updated);
  }

  async deleteTemplate(ctx: TxContext, slug: string) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage templates');
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const existing = await prisma.transactionalTemplate.findUnique({
      where: { projectId_slug: { projectId: ctx.project.id, slug: cleanSlug } },
      select: { id: true },
    });
    if (!existing) throw new TxError(404, 'template_not_found', `Template "${slug}" was not found in this project`);
    await prisma.transactionalTemplate.delete({ where: { id: existing.id } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'template.deleted', targetType: 'template', targetId: existing.id, metadata: { slug: cleanSlug, project: ctx.project.slug } });
    return { success: true };
  }

  private async getBrandOptions(userId: string) {
    const settings = await prisma.userSettings.findUnique({
      where: { userId },
      select: { companyName: true, brandColorHex: true, brandInitials: true, logoUrl: true, brandingEnabled: true },
    });
    return {
      brandName: settings?.companyName || null,
      brandColorHex: settings?.brandColorHex || null,
      brandInitials: settings?.brandInitials || null,
      logoUrl: settings?.logoUrl || null,
      brandingEnabled: settings?.brandingEnabled ?? true,
    };
  }

  private previewVariables(defs: TemplateVariableDef[], provided?: Record<string, any>): Record<string, any> {
    const variables: Record<string, any> = { ...(provided || {}) };
    for (const def of defs) {
      if (variables[def.key] !== undefined && variables[def.key] !== null && variables[def.key] !== '') continue;
      if (def.sample !== undefined) {
        variables[def.key] = def.sample;
      } else if (def.type === 'url') variables[def.key] = 'https://example.com';
      else if (def.type === 'list') variables[def.key] = [];
      else if (def.type === 'number') variables[def.key] = 1;
      else if (def.type === 'boolean') variables[def.key] = false;
      else variables[def.key] = def.required ? `Sample ${def.key}` : '';
    }
    return variables;
  }

  async previewTemplate(ctx: TxContext, slug: string, variables?: Record<string, any>) {
    const template = await prisma.transactionalTemplate.findFirst({
      where: { projectId: ctx.project.id, slug: String(slug || '').trim().toLowerCase() },
    });
    if (!template) throw new TxError(404, 'template_not_found', `Template "${slug}" was not found in this project`);
    const defs = normalizeVariableDefs(template.variablesJson);
    const merged = this.previewVariables(defs, variables);
    const brand = await this.getBrandOptions(ctx.userId);
    let rendered: RenderedTemplate;
    try {
      rendered = renderTransactionalTemplate(
        {
          subject: template.subject,
          htmlBody: template.htmlBody,
          textBody: template.textBody,
          layout: template.layout,
          variablesJson: template.variablesJson,
        },
        merged,
        brand
      );
    } catch (err: any) {
      throw new TxError(422, 'validation_failed', err?.message || 'Template could not be rendered');
    }
    return {
      template: { slug: template.slug, version: template.version, name: template.name, layout: template.layout },
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      variables: merged,
      warnings: rendered.warnings,
    };
  }

  async listGroups(ctx: TxContext) {
    const groups = await prisma.recipientGroup.findMany({ where: { projectId: ctx.project.id }, orderBy: { slug: 'asc' } });
    return groups.map((g) => ({ id: g.id, slug: g.slug, name: g.name, emails: g.emails, active: g.active, createdAt: g.createdAt, updatedAt: g.updatedAt }));
  }

  private validateGroupInput(input: any) {
    const slug = String(input.slug || '').trim().toLowerCase();
    if (!GROUP_SLUG_RE.test(slug)) throw new TxError(422, 'validation_failed', 'slug must be lowercase letters, numbers, dashes or underscores');
    const name = String(input.name || slug).trim().slice(0, 120);
    const emails = unique(normalizeEmailList(input.emails));
    if (emails.some((e) => !isValidEmail(e))) throw new TxError(422, 'validation_failed', 'Group contains an invalid email address');
    return { slug, name, emails, active: input.active === undefined ? true : Boolean(input.active) };
  }

  async createGroup(ctx: TxContext, input: any) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage recipient groups');
    const data = this.validateGroupInput(input);
    const existing = await prisma.recipientGroup.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug: data.slug } } });
    if (existing) throw new TxError(409, 'group_exists', `Recipient group "${data.slug}" already exists`);
    const created = await prisma.recipientGroup.create({ data: { workspaceId: ctx.workspaceId, projectId: ctx.project.id, ...data } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'group.created', targetType: 'group', targetId: created.id, metadata: { slug: created.slug, members: created.emails.length, project: ctx.project.slug } });
    return { id: created.id, slug: created.slug, name: created.name, emails: created.emails, active: created.active, createdAt: created.createdAt, updatedAt: created.updatedAt };
  }

  async updateGroup(ctx: TxContext, slug: string, input: any) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage recipient groups');
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const existing = await prisma.recipientGroup.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug: cleanSlug } } });
    if (!existing) throw new TxError(404, 'group_not_found', `Recipient group "${slug}" was not found`);
    const next = this.validateGroupInput({ ...existing, ...input, slug: existing.slug });
    const updated = await prisma.recipientGroup.update({
      where: { id: existing.id },
      data: { name: next.name, emails: next.emails, active: next.active },
    });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'group.updated', targetType: 'group', targetId: updated.id, metadata: { slug: updated.slug, members: updated.emails.length, project: ctx.project.slug } });
    return { id: updated.id, slug: updated.slug, name: updated.name, emails: updated.emails, active: updated.active, createdAt: updated.createdAt, updatedAt: updated.updatedAt };
  }

  async deleteGroup(ctx: TxContext, slug: string) {
    this.assertRole(ctx, ['OWNER', 'ADMIN'], 'manage recipient groups');
    const cleanSlug = String(slug || '').trim().toLowerCase();
    const existing = await prisma.recipientGroup.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug: cleanSlug } }, select: { id: true } });
    if (!existing) throw new TxError(404, 'group_not_found', `Recipient group "${slug}" was not found`);
    await prisma.recipientGroup.delete({ where: { id: existing.id } });
    await recordWorkspaceAudit({ workspaceId: ctx.workspaceId, actorId: ctx.userId, action: 'group.deleted', targetType: 'group', targetId: existing.id, metadata: { slug: cleanSlug, project: ctx.project.slug } });
    return { success: true };
  }

  private async resolveRecipients(ctx: TxContext, input: SendInput): Promise<{ to: string[]; cc: string[]; bcc: string[] }> {
    const resolveList = async (raw: unknown, field: string): Promise<string[]> => {
      const items = normalizeEmailList(raw);
      const out: string[] = [];
      for (const item of items) {
        if (hasCrlf(item)) throw new TxError(422, 'validation_failed', `${field} contains an invalid line break`);
        if (item.startsWith('@')) {
          const slug = item.slice(1).trim().toLowerCase();
          const group = await prisma.recipientGroup.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug } } });
          if (!group || !group.active) throw new TxError(422, 'validation_failed', `Recipient group "@${slug}" was not found or is inactive`, { [field]: `Unknown group @${slug}` });
          out.push(...group.emails.map(normalizeEmail));
        } else {
          if (!isValidEmail(item)) {
            throw new TxError(422, 'validation_failed', `Invalid recipient email: ${item}`, { [field]: `Invalid email ${item}` });
          }
          out.push(item);
        }
      }
      return unique(out);
    };

    const to = await resolveList(input.to, 'to');
    const cc = await resolveList(input.cc, 'cc');
    const bcc = await resolveList(input.bcc, 'bcc');
    for (const rawGroup of Array.isArray(input.groups) ? input.groups : []) {
      const slug = String(rawGroup || '').trim().replace(/^@/, '').toLowerCase();
      if (!slug) continue;
      const group = await prisma.recipientGroup.findUnique({ where: { projectId_slug: { projectId: ctx.project.id, slug } } });
      if (!group || !group.active) throw new TxError(422, 'validation_failed', `Recipient group "${slug}" was not found or is inactive`);
      to.push(...group.emails.map(normalizeEmail));
    }
    const toUnique = unique(to);
    const ccUnique = unique(cc).filter((e) => !toUnique.includes(e));
    const bccUnique = unique(bcc).filter((e) => !toUnique.includes(e) && !ccUnique.includes(e));
    const total = toUnique.length + ccUnique.length + bccUnique.length;
    if (toUnique.length === 0) throw new TxError(422, 'validation_failed', 'At least one "to" recipient is required', { to: 'Required' });
    if (total > MAX_RECIPIENTS) {
      throw new TxError(422, 'validation_failed', `A transactional message may address at most ${MAX_RECIPIENTS} recipients in total (to + cc + bcc)`, { recipients: 'Too many recipients' });
    }
    return { to: toUnique, cc: ccUnique, bcc: bccUnique };
  }

  private parseAttachments(ctx: TxContext, input: SendInput): Array<{ filename: string; url: string; contentType?: string }> {
    const raw = input.attachments;
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new TxError(422, 'validation_failed', 'attachments must be an array');
    if (raw.length === 0) return [];
    if (!ctx.project.attachmentsEnabled) {
      throw new TxError(422, 'attachments_disabled', 'Attachments are disabled for this project. Enable them in Transactional settings before sending attachments.');
    }
    if (raw.length > MAX_ATTACHMENTS) {
      throw new TxError(422, 'validation_failed', `A transactional message may include at most ${MAX_ATTACHMENTS} attachments`);
    }
    const out: Array<{ filename: string; url: string; contentType?: string }> = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new TxError(422, 'validation_failed', 'Each attachment must be an object with filename and url');
      }
      const filename = sanitizeAttachmentFilename((item as any).filename);
      const url = String((item as any).url ?? '').trim();
      if (!isSafeHttpUrl(url)) {
        throw new TxError(422, 'validation_failed', `Attachment "${filename}" url must be an http(s) URL`, { attachments: 'Invalid URL' });
      }
      const rawType = (item as any).contentType;
      let contentType: string | undefined;
      if (rawType !== undefined && rawType !== null && rawType !== '') {
        contentType = String(rawType).trim();
        if (contentType.length > 100 || hasCrlf(contentType)) {
          throw new TxError(422, 'validation_failed', `Attachment "${filename}" contentType is invalid`);
        }
      }
      out.push({ filename, url, ...(contentType ? { contentType } : {}) });
    }
    return out;
  }

  private async isSuppressed(userId: string, workspaceId: string, email: string): Promise<boolean> {
    const blocklist = await prisma.blocklist.findMany({ where: { userId } });
    if (isEmailBlocked(email, blocklist, 'all')) return true;
    const bouncedLead = await prisma.lead.findFirst({ where: { userId, email, status: 'BOUNCED' }, select: { id: true } });
    if (bouncedLead) return true;
    const prior = await prisma.transactionalMessage.findFirst({
      where: { workspaceId, toEmails: { has: email }, status: { in: ['BOUNCED', 'COMPLAINED'] } },
      select: { id: true },
    });
    return Boolean(prior);
  }

  private resolveManagedSender(): ManagedSender | null {
    const key = (
      process.env.TRANSACTIONAL_MAILGUN_KEY ||
      process.env.AUTH_EMAIL_MAILGUN_KEY ||
      process.env.MAILGUN_API_KEY ||
      process.env.SANDBOX_MAILGUN_KEY ||
      ''
    ).trim();
    if (!key) return null;
    const rawDomain = (
      process.env.TRANSACTIONAL_EMAIL_DOMAIN ||
      process.env.AUTH_EMAIL_DOMAIN ||
      process.env.SANDBOX_DOMAIN ||
      ''
    ).trim().toLowerCase();
    const domain = rawDomain.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    let fromEmail = (process.env.TRANSACTIONAL_FROM_EMAIL || '').trim().toLowerCase();
    if (!fromEmail && domain) fromEmail = `notifications@${domain}`;
    if (!fromEmail) {
      const emailFrom = (process.env.EMAIL_FROM || '').trim().toLowerCase();
      if (emailFrom.includes('@') && !emailFrom.includes('vercel.app')) fromEmail = emailFrom;
      else if (emailFrom.includes('.') && !emailFrom.includes('vercel.app')) fromEmail = `notifications@${emailFrom}`;
    }
    if (!fromEmail || !isValidEmail(fromEmail)) return null;
    const region = (
      process.env.TRANSACTIONAL_REGION ||
      process.env.AUTH_EMAIL_REGION ||
      process.env.MAILGUN_REGION ||
      process.env.SANDBOX_REGION ||
      'us'
    ).toLowerCase();
    return {
      domainName: fromEmail.split('@')[1],
      fromEmail,
      fromName: (process.env.TRANSACTIONAL_FROM_NAME || 'MIDAS').trim().slice(0, 120) || 'MIDAS',
      apiKey: key,
      region: region === 'eu' ? 'eu' : 'us',
    };
  }

  private async resolveSender(ctx: TxContext, input: SendInput, template: any) {
    let fromEmail = '';
    let fromName = '';
    if (typeof input.from === 'string') fromEmail = normalizeEmail(input.from);
    else if (input.from && typeof input.from === 'object') {
      fromEmail = normalizeEmail(input.from.email);
      fromName = String(input.from.name || '').trim();
    }
    if (!fromEmail) fromEmail = normalizeEmail(ctx.project.defaultFromEmail);
    if (fromEmail && (!isValidEmail(fromEmail) || hasCrlf(fromEmail))) {
      throw new TxError(422, 'validation_failed', 'from.email must be a valid email address', { from: 'Invalid email' });
    }
    if (!fromName) fromName = String(template?.fromName || ctx.project.defaultFromName || '').trim();
    if (hasCrlf(fromName)) throw new TxError(422, 'validation_failed', 'from.name must not contain line breaks');
    let replyTo: string | null = null;
    const rawReplyTo = input.replyTo || template?.replyTo;
    if (rawReplyTo) {
      replyTo = normalizeEmail(rawReplyTo);
      if (!isValidEmail(replyTo) || hasCrlf(replyTo)) throw new TxError(422, 'validation_failed', 'replyTo must be a valid email address', { replyTo: 'Invalid email' });
    }

    const managed = this.resolveManagedSender();
    if (!fromEmail) {
      if (!managed) throw new TxError(422, 'validation_failed', 'A sender "from" email is required', { from: 'Required' });
      return {
        mode: 'managed' as const,
        fromEmail: managed.fromEmail,
        fromName: fromName || managed.fromName,
        replyTo,
        domainName: managed.domainName,
        domain: null,
        apiKey: null,
        relay: null,
        managed,
        requestedFrom: null,
        headers: {} as Record<string, string>,
      };
    }

    const domainName = fromEmail.split('@')[1];
    const domain = await prisma.domain.findUnique({ where: { domainName } });
    if (domain && domain.userId !== ctx.userId && domain.userId !== ctx.workspaceOwnerId) {
      throw new TxError(403, 'domain_not_owned', `Sender domain "${domainName}" belongs to another account`, { from: 'Domain not owned' });
    }
    const apiKey = domain ? tryDecrypt(domain.brevoApiKeyEncrypted) : null;
    const relay = domain ? parseBrevoRelayConfig(domain.smtpConfigEncrypted) : null;
    const brevoReady = Boolean(domain && (apiKey || relay));
    const allowed = ctx.project.allowedFromDomains.length === 0 || ctx.project.allowedFromDomains.map((d) => d.toLowerCase()).includes(domainName);

    if (brevoReady && allowed) {
      return {
        mode: 'brevo' as const,
        fromEmail,
        fromName,
        replyTo,
        domainName,
        domain,
        apiKey,
        relay,
        managed: null,
        requestedFrom: fromEmail,
        headers: {} as Record<string, string>,
      };
    }

    if (managed) {
      const requestedFrom = fromEmail === managed.fromEmail ? null : fromEmail;
      return {
        mode: 'managed' as const,
        fromEmail: managed.fromEmail,
        fromName: fromName || managed.fromName,
        replyTo: replyTo || requestedFrom,
        domainName: managed.domainName,
        domain: null,
        apiKey: null,
        relay: null,
        managed,
        requestedFrom,
        headers: {} as Record<string, string>,
      };
    }

    if (!allowed) {
      throw new TxError(422, 'sender_not_verified', `Sender domain "${domainName}" is not allowed for project "${ctx.project.slug}"`, { from: 'Domain not allowed' });
    }
    return {
      mode: 'brevo' as const,
      fromEmail,
      fromName,
      replyTo,
      domainName,
      domain,
      apiKey,
      relay,
      managed: null,
      requestedFrom: fromEmail,
      headers: {} as Record<string, string>,
    };
  }

  private buildResponse(rows: any[], extras: { idempotencyKey?: string | null; duplicate?: boolean; dryRun?: { subject: string; html: string; text: string }; warnings?: string[]; template?: { slug: string; version: number } | null; recipients: { to: string[]; cc: string[]; bcc: string[] } }) {
    const statuses = rows.map((r) => String(r.status || '').toUpperCase());
    const count = (s: string) => statuses.filter((x) => x === s).length;
    let overall: string;
    if (extras.duplicate) overall = 'duplicate';
    else if (statuses.every((s) => s === 'DRY_RUN')) overall = 'dry_run';
    else if (statuses.every((s) => s === 'SIMULATED')) overall = 'simulated';
    else if (count('SENT') + count('DELIVERED') > 0) overall = 'sent';
    else if (statuses.every((s) => s === 'SUPPRESSED')) overall = 'suppressed';
    else if (count('FAILED') > 0) overall = 'failed';
    else overall = statusToApi(rows[0]?.status || 'queued');
    const primary = rows[0] || {};
    const template = extras.template !== undefined
      ? extras.template
      : primary.templateSlug
        ? { slug: primary.templateSlug, version: primary.templateVersion || 1 }
        : null;
    return {
      id: primary.id || null,
      status: overall,
      idempotencyKey: extras.idempotencyKey ?? primary.idempotencyKey ?? null,
      provider: primary.provider || null,
      providerMessageId: primary.providerMessageId || null,
      template,
      category: primary.category || null,
      subject: primary.subject || null,
      correlationId: primary.correlationId || null,
      recipients: [...extras.recipients.to, ...extras.recipients.cc, ...extras.recipients.bcc],
      to: extras.recipients.to,
      cc: extras.recipients.cc,
      bcc: extras.recipients.bcc,
      results: rows.map((r) => ({
        id: r.id,
        recipient: (r.toEmails || [])[0] || null,
        status: extras.duplicate ? 'duplicate' : statusToApi(r.status),
        provider: r.provider || null,
        providerMessageId: r.providerMessageId || null,
        error: r.lastError || null,
        errorCode: r.lastErrorCode || null,
        attempts: r.attempts || 0,
      })),
      ...(extras.dryRun ? { dryRun: extras.dryRun } : {}),
      ...(extras.warnings && extras.warnings.length ? { warnings: extras.warnings } : {}),
    };
  }

  private async findIdempotentRows(projectId: string, key: string) {
    return prisma.transactionalMessage.findMany({
      where: {
        projectId,
        OR: [{ idempotencyKey: key }, { idempotencyKey: { startsWith: `${key}#` } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  private async dispatchRowEvent(rows: any[], event: string, extra: Record<string, any> = {}) {
    for (const row of rows) {
      webhookDispatchService
        .dispatch({
          userId: extra.userId,
          event,
          payload: {
            messageId: row.id,
            recipient: (row.toEmails || [])[0] || null,
            templateSlug: row.templateSlug || null,
            category: row.category,
            provider: row.provider || 'brevo',
            providerMessageId: row.providerMessageId || null,
            correlationId: row.correlationId || null,
            metadata: row.metadata || null,
            occurredAt: new Date().toISOString(),
            ...(extra.error ? { error: extra.error } : {}),
          },
        })
        .catch(() => {});
    }
  }

  async send(userId: string, input: SendInput, opts: { userEmail?: string; keyId?: string; headerIdempotencyKey?: string } = {}) {
    if (JSON.stringify(input || {}).length > MAX_BODY_BYTES) {
      throw new TxError(413, 'payload_too_large', 'Transactional send payload exceeds the 256 KB limit');
    }
    const ctx = await this.resolveContext(userId, { projectSlug: input.projectSlug, keyId: opts.keyId, userEmail: opts.userEmail });
    this.assertRole(ctx, ['OWNER', 'ADMIN', 'DEVELOPER'], 'send transactional email');
    const attachments = this.parseAttachments(ctx, input);
    const categoryRaw = String(input.category || '').trim().toLowerCase();
    if (categoryRaw === 'marketing' || categoryRaw === 'newsletter' || categoryRaw === 'cold_outreach') {
      throw new TxError(422, 'marketing_use_campaigns', 'category "marketing" is not allowed on the transactional endpoint. Use Campaigns or Town Crier for marketing and newsletter email.');
    }
    if (categoryRaw && !['transactional', 'operational'].includes(categoryRaw)) {
      throw new TxError(422, 'validation_failed', 'category must be "transactional" or "operational"');
    }

    const idempotencyKeyRaw = String(opts.headerIdempotencyKey || input.idempotencyKey || '').trim();
    if (idempotencyKeyRaw && (idempotencyKeyRaw.length > 200 || hasCrlf(idempotencyKeyRaw))) {
      throw new TxError(422, 'validation_failed', 'Idempotency-Key must be a single line up to 200 characters');
    }
    const idempotencyKey = idempotencyKeyRaw || null;

    const recipients = await this.resolveRecipients(ctx, input);

    if (idempotencyKey) {
      const existingRows = await this.findIdempotentRows(ctx.project.id, idempotencyKey);
      if (existingRows.length > 0) {
        const firstMeta = (existingRows[0].metadata || {}) as any;
        return this.buildResponse(existingRows, {
          idempotencyKey,
          duplicate: true,
          template: existingRows[0].templateSlug ? { slug: existingRows[0].templateSlug, version: existingRows[0].templateVersion || 1 } : null,
          recipients: {
            to: existingRows.map((r) => r.toEmails[0]).filter(Boolean),
            cc: firstMeta?._tx?.cc || recipients.cc,
            bcc: firstMeta?._tx?.bcc || recipients.bcc,
          },
        });
      }
    }

    let template: any = null;
    if (input.template) {
      const slug = String(input.template).trim().toLowerCase();
      template = await prisma.transactionalTemplate.findFirst({ where: { projectId: ctx.project.id, slug, isActive: true } });
      if (!template) throw new TxError(404, 'template_not_found', `Template "${input.template}" was not found in project "${ctx.project.slug}" or is inactive`);
    }
    const category = (categoryRaw || template?.category || 'operational').toLowerCase();
    if (category === 'marketing') {
      throw new TxError(422, 'marketing_use_campaigns', 'Marketing templates cannot be sent from the transactional endpoint. Use Campaigns or Town Crier instead.');
    }

    const inlineSubject = String(input.subject || '').trim();
    const inlineHtml = String(input.htmlBody ?? input.html ?? '').trim();
    const inlineText = input.textBody !== undefined ? String(input.textBody ?? '') : input.text !== undefined ? String(input.text ?? '') : null;
    if (!template && (!inlineSubject || !inlineHtml)) {
      throw new TxError(422, 'validation_failed', 'Provide a template slug or both subject and html', {
        template: 'Required without inline subject/html',
      });
    }
    if (inlineSubject && hasCrlf(inlineSubject)) throw new TxError(422, 'validation_failed', 'subject must not contain line breaks');
    if (input.correlationId && (String(input.correlationId).length > 200 || hasCrlf(input.correlationId))) {
      throw new TxError(422, 'validation_failed', 'correlationId must be a single line up to 200 characters');
    }
    if (input.metadata !== undefined && (typeof input.metadata !== 'object' || input.metadata === null || Array.isArray(input.metadata))) {
      throw new TxError(422, 'validation_failed', 'metadata must be a JSON object');
    }

    const sender = await this.resolveSender(ctx, input, template);
    const source = template
      ? { subject: template.subject, htmlBody: template.htmlBody, textBody: template.textBody, layout: input.layout || template.layout, variablesJson: template.variablesJson }
      : { subject: inlineSubject, htmlBody: inlineHtml, textBody: inlineText, layout: input.layout || 'inherit', variablesJson: [] };
    const brand = await this.getBrandOptions(userId);
    let rendered: RenderedTemplate;
    try {
      rendered = renderTransactionalTemplate(source, input.variables || {}, brand);
    } catch (err: any) {
      throw new TxError(422, 'validation_failed', err?.message || 'Message could not be rendered');
    }
    const templateRef = template ? { slug: template.slug, version: template.version } : null;
    const dryRunRequested = Boolean(input.dryRun);
    const simulateRequested = Boolean(input.simulate);
    const warnings = [...rendered.warnings];
    const providerLabel = sender.mode === 'managed' ? 'midas' : 'brevo';
    if (sender.mode === 'managed' && sender.requestedFrom) {
      warnings.push(`Sent via MIDAS managed sender ${sender.fromEmail}; replies go to ${sender.replyTo || sender.requestedFrom}`);
    }

    const txMeta: Record<string, any> = {
      ...(input.metadata || {}),
      _tx: {
        mode: sender.mode,
        provider: providerLabel,
        fromEmail: sender.fromEmail,
        fromName: sender.fromName,
        replyTo: sender.replyTo,
        cc: recipients.cc,
        bcc: recipients.bcc,
        tags: ['midas_transactional', category, ...(template ? [template.slug] : [])],
        ...(attachments.length ? { attachments } : {}),
      },
    };

    if (dryRunRequested) {
      if (sender.mode === 'managed') warnings.push(`Live sends will use the MIDAS managed sender (${sender.fromEmail})`);
      else if (!sender.domain) warnings.push(`Sender domain "${sender.domainName}" is not connected yet`);
      else if (!sender.domain.brevoVerifiedAt) warnings.push('Brevo sender is not verified yet; live sends will fail until verification completes');
      const metaRows: any[] = [];
      const rowPayloads = recipients.to.map((recipient, idx) => ({
        workspaceId: ctx.workspaceId,
        projectId: ctx.project.id,
        apiKeyId: ctx.apiKeyId || null,
        templateSlug: template?.slug || null,
        templateVersion: template?.version || null,
        category,
        toEmails: [recipient],
        ccEmails: recipients.cc,
        bccEmails: recipients.bcc,
        subject: rendered.subject,
        status: 'DRY_RUN',
        provider: providerLabel,
        idempotencyKey: idempotencyKey ? (recipients.to.length === 1 ? idempotencyKey : `${idempotencyKey}#${idx}`) : null,
        correlationId: input.correlationId ? String(input.correlationId) : null,
        metadata: txMeta as any,
        renderedHtml: rendered.html,
        renderedText: rendered.text,
      }));
      try {
        const created = await prisma.$transaction(rowPayloads.map((data) => prisma.transactionalMessage.create({ data: data as any })));
        metaRows.push(...created);
      } catch (err: any) {
        if (err?.code === 'P2002' && idempotencyKey) {
          const existingRows = await this.findIdempotentRows(ctx.project.id, idempotencyKey);
          if (existingRows.length > 0) {
            return this.buildResponse(existingRows, { idempotencyKey, duplicate: true, template: templateRef, recipients });
          }
        }
        throw err;
      }
      return this.buildResponse(metaRows, {
        idempotencyKey,
        template: templateRef,
        recipients,
        dryRun: { subject: rendered.subject, html: rendered.html, text: rendered.text },
        warnings,
      });
    }

    if (simulateRequested) {
      const rowPayloads = recipients.to.map((recipient, idx) => ({
        workspaceId: ctx.workspaceId,
        projectId: ctx.project.id,
        apiKeyId: ctx.apiKeyId || null,
        templateSlug: template?.slug || null,
        templateVersion: template?.version || null,
        category,
        toEmails: [recipient],
        ccEmails: recipients.cc,
        bccEmails: recipients.bcc,
        subject: rendered.subject,
        status: 'SIMULATED',
        provider: providerLabel,
        idempotencyKey: idempotencyKey ? (recipients.to.length === 1 ? idempotencyKey : `${idempotencyKey}#${idx}`) : null,
        correlationId: input.correlationId ? String(input.correlationId) : null,
        metadata: txMeta as any,
        renderedHtml: rendered.html,
        renderedText: rendered.text,
      }));
      let rows: any[];
      try {
        rows = await prisma.$transaction(rowPayloads.map((data) => prisma.transactionalMessage.create({ data: data as any })));
      } catch (err: any) {
        if (err?.code === 'P2002' && idempotencyKey) {
          const existingRows = await this.findIdempotentRows(ctx.project.id, idempotencyKey);
          if (existingRows.length > 0) return this.buildResponse(existingRows, { idempotencyKey, duplicate: true, template: templateRef, recipients });
        }
        throw err;
      }
      warnings.push('Simulated: no provider call was made');
      return this.buildResponse(rows, {
        idempotencyKey,
        template: templateRef,
        recipients,
        dryRun: { subject: rendered.subject, html: rendered.html, text: rendered.text },
        warnings,
      });
    }

    // Live send preconditions
    let delivery: DeliveryConfig;
    if (sender.mode === 'managed' && sender.managed) {
      delivery = {
        mode: 'managed',
        provider: 'midas',
        fromEmail: sender.fromEmail,
        fromName: sender.fromName,
        replyTo: sender.replyTo,
        domain: { domainName: sender.managed.domainName, espProvider: 'mailgun', mailgunRegion: sender.managed.region },
        apiKey: null,
        relay: null,
        managed: sender.managed,
      };
    } else {
      if (!sender.domain) {
        throw new TxError(422, 'sender_not_verified', `Sender domain "${sender.domainName}" is not connected. Connect Brevo for this domain first.`, { from: 'Domain not connected' });
      }
      const apiKey = sender.apiKey ?? tryDecrypt(sender.domain.brevoApiKeyEncrypted);
      const relay = sender.relay ?? parseBrevoRelayConfig(sender.domain.smtpConfigEncrypted);
      if (!apiKey && !relay) {
        throw new TxError(422, 'auth_failed', `Brevo is not connected for "${sender.domainName}". Add a Brevo API key or SMTP relay credentials before sending live email.`);
      }
      if (!sender.domain.brevoVerifiedAt) {
        throw new TxError(422, 'sender_not_verified', `Sender "${sender.fromEmail}" is not verified yet. Verify the sender with Brevo before sending live email.`);
      }
      delivery = {
        mode: 'brevo',
        provider: 'brevo',
        fromEmail: sender.fromEmail,
        fromName: sender.fromName,
        replyTo: sender.replyTo,
        domain: sender.domain,
        apiKey,
        relay,
        managed: null,
      };
    }
    const overLimit = await planGuardService.isOverMonthlyEmailLimit(userId);
    if (overLimit) {
      throw new TxError(402, 'monthly_email_limit', 'Monthly email limit reached for this workspace. Transactional alerts were not sent or dropped. Upgrade your plan or wait for the next billing period.');
    }

    const suppressed = new Set<string>();
    for (const recipient of recipients.to) {
      if (await this.isSuppressed(userId, ctx.workspaceId, recipient)) suppressed.add(recipient);
    }
    if (suppressed.size > 0) warnings.push(`${suppressed.size} recipient(s) are suppressed and will not receive this message`);

    const baseTime = Date.now();
    const rowPayloads = recipients.to.map((recipient, idx) => {
      const isSuppressed = suppressed.has(recipient);
      return {
        workspaceId: ctx.workspaceId,
        projectId: ctx.project.id,
        apiKeyId: ctx.apiKeyId || null,
        templateSlug: template?.slug || null,
        templateVersion: template?.version || null,
        category,
        toEmails: [recipient],
        ccEmails: recipients.cc,
        bccEmails: recipients.bcc,
        subject: rendered.subject,
        status: isSuppressed ? 'SUPPRESSED' : 'QUEUED',
        provider: providerLabel,
        idempotencyKey: idempotencyKey ? (recipients.to.length === 1 ? idempotencyKey : `${idempotencyKey}#${idx}`) : null,
        correlationId: input.correlationId ? String(input.correlationId) : null,
        metadata: txMeta as any,
        renderedHtml: rendered.html,
        renderedText: rendered.text,
        lastErrorCode: isSuppressed ? 'suppressed' : null,
        lastError: isSuppressed ? 'Recipient is suppressed (blocklist, bounce or complaint)' : null,
      };
    });

    let rows: any[];
    try {
      rows = await prisma.$transaction(rowPayloads.map((data) => prisma.transactionalMessage.create({ data: data as any })));
    } catch (err: any) {
      if (err?.code === 'P2002' && idempotencyKey) {
        const existingRows = await this.findIdempotentRows(ctx.project.id, idempotencyKey);
        if (existingRows.length > 0) return this.buildResponse(existingRows, { idempotencyKey, duplicate: true, template: templateRef, recipients });
      }
      throw err;
    }

    const suppressedRows = rows.filter((r) => r.status === 'SUPPRESSED');
    if (suppressedRows.length > 0) {
      this.dispatchRowEvent(suppressedRows, 'transactional.suppressed', { userId }).catch(() => {});
    }

    const toSend = rows.filter((r) => r.status === 'QUEUED');
    let sentCount = 0;
    const updatedRows: any[] = [...suppressedRows];
    const concurrency = Math.min(5, Math.max(1, toSend.length));
    let cursor = 0;
    const worker = async () => {
      while (cursor < toSend.length) {
        const row = toSend[cursor++];
        const result = await this.sendRowWithRetries(userId, row, delivery, txMeta._tx.tags);
        updatedRows.push(result.row);
        if (result.row.status === 'SENT') {
          sentCount++;
          this.dispatchRowEvent([result.row], 'transactional.sent', { userId }).catch(() => {});
        } else {
          this.dispatchRowEvent([result.row], 'transactional.failed', { userId, error: result.row.lastError }).catch(() => {});
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (sentCount > 0) {
      await planGuardService.recordEmailSent(userId, sentCount).catch(() => {});
    }
    updatedRows.sort((a, b) => rows.findIndex((r) => r.id === a.id) - rows.findIndex((r) => r.id === b.id));
    void baseTime;
    return this.buildResponse(updatedRows, { idempotencyKey, template: templateRef, recipients, warnings });
  }

  private classifyTransient(code: string): boolean {
    return code === 'timeout' || code === 'rate_limited' || code === 'provider_error';
  }

  private async deliverRow(row: any, delivery: DeliveryConfig, tags: string[]): Promise<EspSendResult> {
    const meta = (row.metadata || {}) as any;
    const attachments: EspAttachment[] | undefined =
      Array.isArray(meta?._tx?.attachments) && meta._tx.attachments.length
        ? meta._tx.attachments.map((a: any) => ({ filename: a.filename, url: a.url, ...(a.contentType ? { contentType: a.contentType } : {}) }))
        : undefined;
    if (delivery.mode === 'managed' && delivery.managed) {
      try {
        return await new MailgunProvider().send({
          domain: delivery.domain,
          fromEmail: delivery.replyTo || delivery.fromEmail,
          fromHeader: delivery.fromName ? `${delivery.fromName} <${delivery.fromEmail}>` : delivery.fromEmail,
          senderName: delivery.fromName || delivery.fromEmail,
          to: row.toEmails[0],
          subject: row.subject,
          html: row.renderedHtml || '',
          text: row.renderedText || '',
          outboundEmailId: row.id,
          isColdOutreach: false,
          disableTracking: true,
          rawApiKey: delivery.managed.apiKey,
          idempotencyKey: row.idempotencyKey || undefined,
          replyTo: delivery.replyTo,
          tags,
          attachments,
          maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
        });
      } catch (err: any) {
        const message = String(err?.message || 'MIDAS send failed').slice(0, 200);
        let code = 'provider_error';
        if (/401|403|forbidden|unauthorized|api key/i.test(message)) code = 'auth_failed';
        else if (/429|too many|rate limit/i.test(message)) code = 'rate_limited';
        else if (/sender|from address/i.test(message)) code = 'sender_not_verified';
        else if (/timed? ?out|timeout/i.test(message)) code = 'timeout';
        else if (/400|422|reject|invalid|recipient/i.test(message)) code = 'recipient_rejected';
        return { success: false, error: `${code}: ${message}` };
      }
    }
    if (delivery.apiKey) {
      return this.brevo.send({
        domain: null,
        fromEmail: delivery.fromEmail,
        fromHeader: delivery.fromName || delivery.fromEmail,
        senderName: delivery.fromName || delivery.fromEmail,
        to: row.toEmails[0],
        subject: row.subject,
        html: row.renderedHtml || '',
        text: row.renderedText || '',
        outboundEmailId: row.id,
        isColdOutreach: false,
        disableTracking: true,
        rawApiKey: delivery.apiKey,
        idempotencyKey: row.idempotencyKey || undefined,
        replyTo: delivery.replyTo,
        tags,
        attachments,
      });
    }
    try {
      return await new SmtpProvider().send({
        domain: delivery.domain,
        fromEmail: delivery.fromEmail,
        fromHeader: delivery.fromName ? `${delivery.fromName} <${delivery.fromEmail}>` : delivery.fromEmail,
        senderName: delivery.fromName || delivery.fromEmail,
        to: row.toEmails[0],
        subject: row.subject,
        html: row.renderedHtml || '',
        text: row.renderedText || '',
        outboundEmailId: row.id,
        isColdOutreach: false,
        disableTracking: true,
        idempotencyKey: row.idempotencyKey || undefined,
        replyTo: delivery.replyTo,
        tags,
        attachments,
        maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
      });
    } catch (err: any) {
      const raw = String(err?.code || '');
      const message = String(err?.message || 'SMTP relay send failed').slice(0, 200);
      let code = 'provider_error';
      if (raw === 'EAUTH' || err?.responseCode === 535 || err?.responseCode === 530) code = 'auth_failed';
      else if (['ETIMEDOUT', 'ECONNECTION', 'ESOCKET', 'ECONNRESET'].includes(raw)) code = 'timeout';
      else if (err?.responseCode === 421) code = 'rate_limited';
      else if (err?.responseCode === 550 || err?.responseCode === 553 || /sender|from address/i.test(message)) code = 'sender_not_verified';
      else if (err?.responseCode >= 500 && err?.responseCode < 600) code = 'recipient_rejected';
      return { success: false, error: `${code}: ${message}` };
    }
  }

  private async sendRowWithRetries(userId: string, row: any, delivery: DeliveryConfig, tags: string[]) {
    const maxAttempts = 3;
    let attempts = row.attempts || 0;
    let lastError = '';
    let lastCode = 'provider_error';
    let providerMessageId: string | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts++;
      await prisma.transactionalMessage.update({ where: { id: row.id }, data: { status: 'SENDING', attempts } });
      const result = await this.deliverRow(row, delivery, tags);
      if (result.success) {
        const updated = await prisma.transactionalMessage.update({
          where: { id: row.id },
          data: {
            status: 'SENT',
            provider: delivery.provider,
            providerMessageId: result.messageId || null,
            sentAt: new Date(),
            lastError: null,
            lastErrorCode: null,
          },
        });
        void userId;
        return { row: updated };
      }
      const rawError = String(result.error || 'provider_error: send failed');
      const sep = rawError.indexOf(':');
      lastCode = sep > 0 ? rawError.slice(0, sep).trim() : 'provider_error';
      lastError = (sep > 0 ? rawError.slice(sep + 1).trim() : rawError).slice(0, 500);
      if (!this.classifyTransient(lastCode) || attempt >= maxAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 150 : 400));
    }
    const failed = await prisma.transactionalMessage.update({
      where: { id: row.id },
      data: { status: 'FAILED', failedAt: new Date(), lastError, lastErrorCode: lastCode, providerMessageId },
    });
    return { row: failed };
  }

  async sendTest(userId: string, input: SendInput & { template?: string; variables?: Record<string, any> }, opts: { userEmail?: string; keyId?: string } = {}) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    const to = user?.email || opts.userEmail;
    if (!to) throw new TxError(400, 'validation_failed', 'Your account email is required for a test send');
    return this.send(
      userId,
      { ...input, to, cc: [], bcc: [], groups: [], category: input.category || 'transactional' },
      { ...opts, headerIdempotencyKey: undefined }
    );
  }

  async sendTemplateTest(ctx: TxContext, slug: string, variables?: Record<string, any>, userEmail?: string) {
    const user = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { email: true } });
    const to = user?.email || userEmail;
    if (!to) throw new TxError(400, 'validation_failed', 'Your account email is required for a test send');
    return this.send(
      ctx.userId,
      { to, template: slug, variables: variables || {}, category: 'transactional', projectSlug: ctx.project.slug },
      { userEmail, keyId: ctx.apiKeyId }
    );
  }

  async retryMessage(ctx: TxContext, id: string) {
    const row = await prisma.transactionalMessage.findFirst({ where: { id, projectId: ctx.project.id } });
    if (!row) throw new TxError(404, 'message_not_found', 'Transactional message not found');
    if (!['FAILED', 'BOUNCED'].includes(String(row.status).toUpperCase())) {
      throw new TxError(409, 'not_retryable', `Only failed or bounced messages can be retried (current status: ${row.status})`);
    }
    const meta = (row.metadata || {}) as any;
    const tx = meta._tx || {};
    const isManaged = row.provider === 'midas' || tx.mode === 'managed';
    let delivery: DeliveryConfig;
    if (isManaged) {
      const managed = this.resolveManagedSender();
      if (!managed) throw new TxError(422, 'auth_failed', 'MIDAS managed sender is not configured on this server');
      delivery = {
        mode: 'managed',
        provider: 'midas',
        fromEmail: managed.fromEmail,
        fromName: tx.fromName || managed.fromName,
        replyTo: tx.replyTo || null,
        domain: { domainName: managed.domainName, espProvider: 'mailgun', mailgunRegion: managed.region },
        apiKey: null,
        relay: null,
        managed,
      };
    } else {
      const fromEmail = normalizeEmail(tx.fromEmail || ctx.project.defaultFromEmail);
      if (!fromEmail) throw new TxError(422, 'sender_not_verified', 'Original sender is missing; cannot retry this message');
      const domainName = fromEmail.split('@')[1];
      const domain = await prisma.domain.findUnique({ where: { domainName } });
      const apiKey = domain ? tryDecrypt(domain.brevoApiKeyEncrypted) : null;
      const relay = domain ? parseBrevoRelayConfig(domain.smtpConfigEncrypted) : null;
      if (!domain || (domain.userId !== ctx.userId && domain.userId !== ctx.workspaceOwnerId) || (!apiKey && !relay)) {
        throw new TxError(422, 'auth_failed', `Brevo is not connected for "${domainName}"`);
      }
      if (!domain.brevoVerifiedAt) throw new TxError(422, 'sender_not_verified', `Sender "${fromEmail}" is not verified`);
      delivery = {
        mode: 'brevo',
        provider: 'brevo',
        fromEmail,
        fromName: tx.fromName || '',
        replyTo: tx.replyTo || null,
        domain,
        apiKey,
        relay,
        managed: null,
      };
    }
    const recipient = row.toEmails[0];
    if (await this.isSuppressed(ctx.userId, ctx.workspaceId, recipient)) {
      const suppressed = await prisma.transactionalMessage.update({ where: { id: row.id }, data: { status: 'SUPPRESSED', lastError: 'Recipient is suppressed', lastErrorCode: 'suppressed' } });
      this.dispatchRowEvent([suppressed], 'transactional.suppressed', { userId: ctx.userId }).catch(() => {});
      return this.buildResponse([suppressed], { recipients: { to: [recipient], cc: row.ccEmails, bcc: row.bccEmails } });
    }
    const result = await this.sendRowWithRetries(ctx.userId, row, delivery, tx.tags || ['midas_transactional']);
    if (result.row.status === 'SENT') {
      await planGuardService.recordEmailSent(ctx.userId, 1).catch(() => {});
      this.dispatchRowEvent([result.row], 'transactional.sent', { userId: ctx.userId }).catch(() => {});
    } else {
      this.dispatchRowEvent([result.row], 'transactional.failed', { userId: ctx.userId, error: result.row.lastError }).catch(() => {});
    }
    return this.buildResponse([result.row], { recipients: { to: [recipient], cc: row.ccEmails, bcc: row.bccEmails } });
  }

  async listLogs(ctx: TxContext, filters: { status?: string; to?: string; template?: string; correlationId?: string; from?: string; toDate?: string; limit?: number; cursor?: string }) {
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 25));
    const baseWhere: any = { projectId: ctx.project.id };
    if (filters.to) {
      const clean = normalizeEmail(filters.to);
      if (clean) baseWhere.toEmails = { has: clean };
    }
    if (filters.template) baseWhere.templateSlug = String(filters.template).trim().toLowerCase();
    if (filters.correlationId) baseWhere.correlationId = String(filters.correlationId);
    if (filters.from || filters.toDate) {
      baseWhere.createdAt = {};
      if (filters.from && !Number.isNaN(Date.parse(filters.from))) baseWhere.createdAt.gte = new Date(filters.from);
      if (filters.toDate && !Number.isNaN(Date.parse(filters.toDate))) baseWhere.createdAt.lte = new Date(filters.toDate);
      if (Object.keys(baseWhere.createdAt).length === 0) delete baseWhere.createdAt;
    }
    const statusWhere = { ...baseWhere };
    if (filters.status) statusWhere.status = String(filters.status).toUpperCase();

    const [rows, grouped] = await Promise.all([
      prisma.transactionalMessage.findMany({
        where: statusWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
      }),
      prisma.transactionalMessage.groupBy({ by: ['status'], where: baseWhere, _count: { _all: true } }),
    ]);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const summary: Record<string, number> = {
      queued: 0, sending: 0, sent: 0, delivered: 0, bounced: 0, complained: 0, failed: 0, suppressed: 0, dry_run: 0, simulated: 0,
    };
    for (const group of grouped as any[]) {
      const key = statusToApi(group.status);
      summary[key] = (summary[key] || 0) + (group._count?._all || 0);
    }
    return {
      messages: page.map((row) => this.serializeMessage(row)),
      summary,
      nextCursor: hasMore ? page[page.length - 1].id : null,
    };
  }

  private serializeMessage(row: any) {
    const meta = (row.metadata || {}) as any;
    return {
      id: row.id,
      status: statusToApi(row.status),
      category: row.category,
      templateSlug: row.templateSlug || null,
      templateVersion: row.templateVersion || null,
      to: row.toEmails,
      cc: row.ccEmails,
      bcc: row.bccEmails,
      subject: row.subject,
      provider: row.provider || null,
      providerMessageId: row.providerMessageId || null,
      idempotencyKey: row.idempotencyKey || null,
      correlationId: row.correlationId || null,
      attempts: row.attempts,
      lastError: row.lastError || null,
      lastErrorCode: row.lastErrorCode || null,
      attachments: Array.isArray(meta?._tx?.attachments)
        ? meta._tx.attachments.map((a: any) => ({ filename: a.filename, contentType: a.contentType || null }))
        : [],
      metadata: meta && meta._tx ? Object.fromEntries(Object.entries(meta).filter(([k]) => k !== '_tx')) : meta || null,
      createdAt: row.createdAt,
      sentAt: row.sentAt || null,
      deliveredAt: row.deliveredAt || null,
      failedAt: row.failedAt || null,
      updatedAt: row.updatedAt,
    };
  }

  async getLog(ctx: TxContext, id: string) {
    const row = await prisma.transactionalMessage.findFirst({ where: { id, projectId: ctx.project.id } });
    if (!row) throw new TxError(404, 'message_not_found', 'Transactional message not found');
    return { ...this.serializeMessage(row), htmlPreview: row.renderedHtml || null, textPreview: row.renderedText || null };
  }

  async usage(userId: string) {
    const quota = await planGuardService.getQuotaSummary(userId);
    const workspace = await prisma.workspace.findUnique({ where: { ownerId: userId }, select: { id: true } });
    const grouped = workspace
      ? await prisma.transactionalMessage.groupBy({
          by: ['category'],
          where: { workspaceId: workspace.id, status: { in: ['SENT', 'DELIVERED'] } },
          _count: { _all: true },
        })
      : [];
    const byCategory: Record<string, number> = { transactional: 0, operational: 0 };
    for (const row of grouped as any[]) {
      const key = String(row.category || 'operational');
      byCategory[key] = (byCategory[key] || 0) + (row._count?._all || 0);
    }
    return {
      emailsSentThisMonth: quota.usage.emailsSentThisMonth,
      monthlyEmailLimit: quota.limits.monthlyEmails,
      plan: quota.plan,
      byCategory,
    };
  }

  private async getDomainConnection(workspaceOwnerId: string, domainNameInput?: string) {
    let domainName = String(domainNameInput || '').trim().toLowerCase();
    if (domainName) {
      domainName = domainName.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domainName)) throw new TxError(422, 'validation_failed', 'domainName must be a valid domain like mail.example.com');
    }
    const all = await prisma.domain.findMany({ where: { userId: workspaceOwnerId } });
    const domains = (all as any[]).filter((d) => Boolean(d.brevoApiKeyEncrypted) || Boolean(parseBrevoRelayConfig(d.smtpConfigEncrypted)));
    const domain = domainName ? domains.find((d) => d.domainName.toLowerCase() === domainName) : domains[0];
    return { domain, domainName };
  }

  private domainTransport(domain: any): 'api' | 'smtp' | null {
    if (!domain) return null;
    if (domain.brevoApiKeyEncrypted) return 'api';
    return parseBrevoRelayConfig(domain.smtpConfigEncrypted) ? 'smtp' : null;
  }

  async connectBrevo(
    userId: string,
    input: { domainName?: string; apiKey?: string; senderEmail?: string; webhookToken?: string; smtpLogin?: string; smtpKey?: string; smtp?: { login?: string; key?: string } },
    opts: { userEmail?: string; keyId?: string } = {}
  ) {
    const workspace = await this.getOrCreateWorkspace(userId, opts.userEmail);
    const role = await this.roleForWorkspace(workspace as any, userId);
    if (!['OWNER', 'ADMIN'].includes(role)) throw new TxError(403, 'insufficient_role', `Workspace role ${role} cannot connect Brevo`);
    let domainName = String(input.domainName || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domainName)) throw new TxError(422, 'validation_failed', 'domainName must be a valid domain like mail.example.com');
    const apiKey = String(input.apiKey || '').trim();
    const smtpLogin = String(input.smtpLogin ?? input.smtp?.login ?? '').trim();
    const smtpKey = String(input.smtpKey ?? input.smtp?.key ?? '').trim();
    const hasApi = Boolean(apiKey);
    const hasSmtp = Boolean(smtpLogin || smtpKey);
    if (hasApi && (apiKey.length < 10 || hasCrlf(apiKey))) throw new TxError(422, 'validation_failed', 'apiKey must be a valid Brevo API key');
    if (hasSmtp) {
      if (!smtpLogin || !smtpKey) throw new TxError(422, 'validation_failed', 'Both smtpLogin and smtpKey are required for the Brevo SMTP relay');
      if (smtpLogin.length > 254 || hasCrlf(smtpLogin)) throw new TxError(422, 'validation_failed', 'smtpLogin is invalid');
      if (smtpKey.length < 10 || hasCrlf(smtpKey)) throw new TxError(422, 'validation_failed', 'smtpKey must be a valid Brevo SMTP key');
    }
    if (!hasApi && !hasSmtp) {
      throw new TxError(422, 'validation_failed', 'Provide a Brevo API key or SMTP relay credentials (smtpLogin + smtpKey)');
    }
    const senderEmail = input.senderEmail ? normalizeEmail(input.senderEmail) : '';
    if (senderEmail && (!isValidEmail(senderEmail) || senderEmail.split('@')[1] !== domainName)) {
      throw new TxError(422, 'validation_failed', `senderEmail must belong to ${domainName}`);
    }
    const existing = await prisma.domain.findUnique({ where: { domainName } });
    if (existing && existing.userId !== userId && existing.userId !== workspace.ownerId) throw new TxError(409, 'domain_not_owned', `Domain "${domainName}" is already connected to another account`);
    const existingToken = existing ? tryDecrypt(existing.brevoWebhookTokenEncrypted) : null;
    const webhookToken = String(input.webhookToken || '').trim() || existingToken || crypto.randomBytes(24).toString('hex');
    if (webhookToken.length < 16 || hasCrlf(webhookToken)) throw new TxError(422, 'validation_failed', 'webhookToken must be at least 16 characters');
    const relayConfigEncrypted = hasSmtp
      ? encrypt(JSON.stringify({ host: BREVO_RELAY_HOST, port: BREVO_RELAY_PORT, secure: false, user: smtpLogin, pass: smtpKey }))
      : null;
    const sharedData: Record<string, any> = {
      brevoWebhookTokenEncrypted: encrypt(webhookToken),
      ...(hasApi ? { brevoApiKeyEncrypted: encrypt(apiKey), espProvider: 'brevo' } : {}),
      ...(relayConfigEncrypted ? { smtpConfigEncrypted: relayConfigEncrypted } : {}),
      ...(senderEmail ? { brevoSenderEmail: senderEmail } : {}),
    };
    let domain: any;
    if (existing) {
      domain = await prisma.domain.update({ where: { id: existing.id }, data: sharedData });
    } else {
      domain = await prisma.domain.create({
        data: {
          userId,
          domainName,
          espProvider: 'brevo',
          status: 'pending_setup',
          brevoWebhookTokenEncrypted: encrypt(webhookToken),
          ...(hasApi ? { brevoApiKeyEncrypted: encrypt(apiKey) } : {}),
          ...(relayConfigEncrypted ? { smtpConfigEncrypted: relayConfigEncrypted } : {}),
          brevoSenderEmail: senderEmail || null,
        },
      });
    }
    const project = await this.getOrCreateProject(workspace.id);
    if (!project.allowedFromDomains.map((d) => d.toLowerCase()).includes(domainName)) {
      await prisma.project.update({ where: { id: project.id }, data: { allowedFromDomains: { push: domainName } } });
    }
    if (senderEmail && !project.defaultFromEmail) {
      await prisma.project.update({ where: { id: project.id }, data: { defaultFromEmail: senderEmail } });
    }
    const transport = this.domainTransport(domain);
    await recordWorkspaceAudit({ workspaceId: workspace.id, actorId: userId, action: 'brevo.connected', targetType: 'domain', targetId: domain.domainName, metadata: { domainName, transport } });
    const baseUrl = (process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || process.env.APP_URL || 'https://midas.pyrexxai.com').replace(/\/$/, '');
    return {
      domainName,
      senderEmail: domain.brevoSenderEmail || null,
      verified: Boolean(domain.brevoVerifiedAt),
      verifiedAt: domain.brevoVerifiedAt || null,
      senderId: domain.brevoSenderId || null,
      transport,
      smtpRelayConfigured: transport === 'smtp',
      webhookConfigured: true,
      webhookUrl: `${baseUrl}/api/transactional/webhooks/brevo?token=${encodeURIComponent(webhookToken)}`,
      webhookToken,
    };
  }

  async getBrevoStatus(userId: string, domainName?: string, userEmail?: string) {
    const workspace = await this.getOrCreateWorkspace(userId, userEmail);
    const { domain } = await this.getDomainConnection(workspace.ownerId, domainName);
    const managed = this.resolveManagedSender();
    const managedSender = { configured: Boolean(managed), fromEmail: managed?.fromEmail || null };
    if (!domain) {
      return { connected: false, domainName: domainName || null, verified: false, webhookConfigured: false, webhookUrl: null, senderEmail: null, transport: null, smtpRelayConfigured: false, managedSender };
    }
    const token = tryDecrypt(domain.brevoWebhookTokenEncrypted);
    const baseUrl = (process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || process.env.APP_URL || 'https://midas.pyrexxai.com').replace(/\/$/, '');
    const transport = this.domainTransport(domain);
    return {
      connected: true,
      domainName: domain.domainName,
      senderEmail: domain.brevoSenderEmail || null,
      senderId: domain.brevoSenderId || null,
      verified: Boolean(domain.brevoVerifiedAt),
      verifiedAt: domain.brevoVerifiedAt || null,
      transport,
      smtpRelayConfigured: transport === 'smtp',
      managedSender,
      webhookConfigured: Boolean(token),
      webhookUrl: token ? `${baseUrl}/api/transactional/webhooks/brevo?token=${encodeURIComponent(token)}` : null,
    };
  }

  async verifyBrevo(userId: string, input: { domainName?: string; senderEmail?: string } = {}, opts: { userEmail?: string } = {}) {
    const workspace = await this.getOrCreateWorkspace(userId, opts.userEmail);
    const role = await this.roleForWorkspace(workspace as any, userId);
    if (!['OWNER', 'ADMIN'].includes(role)) throw new TxError(403, 'insufficient_role', `Workspace role ${role} cannot verify Brevo`);
    const { domain } = await this.getDomainConnection(workspace.ownerId, input.domainName);
    if (!domain) throw new TxError(404, 'not_connected', 'Connect Brevo for a domain first');
    const apiKey = tryDecrypt(domain.brevoApiKeyEncrypted);
    const relay = parseBrevoRelayConfig(domain.smtpConfigEncrypted);
    if (!apiKey && !relay) throw new TxError(422, 'auth_failed', 'Brevo credentials are missing; reconnect Brevo');
    const senderEmail = input.senderEmail ? normalizeEmail(input.senderEmail) : normalizeEmail(domain.brevoSenderEmail);
    if (!senderEmail || !isValidEmail(senderEmail)) throw new TxError(422, 'validation_failed', 'senderEmail is required to verify a Brevo sender');
    if (senderEmail.split('@')[1] !== domain.domainName.toLowerCase()) {
      throw new TxError(422, 'validation_failed', `senderEmail must belong to ${domain.domainName}`);
    }
    let updated: any;
    let message = 'Brevo sender verified';
    let senderId: string | null = domain.brevoSenderId || null;
    if (apiKey) {
      let senders: any;
      try {
        senders = await brevoApiRequest(apiKey, 'GET', '/senders');
      } catch (err: any) {
        throw this.txErrorFromBrevo(err instanceof BrevoApiError ? err : new BrevoApiError(err?.code || 'provider_error', err?.status || 502, err?.message || 'Brevo verification failed'));
      }
      const list: any[] = Array.isArray(senders?.senders) ? senders.senders : [];
      const match = list.find((s) => normalizeEmail(s?.email) === senderEmail);
      if (!match) {
        return {
          verified: false,
          domainName: domain.domainName,
          senderEmail,
          message: `Sender "${senderEmail}" is not present in Brevo yet. Add and verify it in Brevo (Senders & Domains), then verify again.`,
        };
      }
      const active = match.active !== false;
      if (!active) {
        return { verified: false, domainName: domain.domainName, senderEmail, message: `Brevo sender "${senderEmail}" is pending verification. Confirm the Brevo verification email, then verify again.` };
      }
      senderId = String(match.id ?? '');
      updated = await prisma.domain.update({
        where: { id: domain.id },
        data: { brevoSenderEmail: senderEmail, brevoSenderId: senderId, brevoVerifiedAt: new Date() },
      });
    } else {
      const check = await verifySmtpTransport(domain.smtpConfigEncrypted);
      if (!check.ok) {
        const raw = check.error || 'provider_error: SMTP relay verification failed';
        const sep = raw.indexOf(':');
        const code = sep > 0 ? raw.slice(0, sep).trim() : 'provider_error';
        const messageText = sep > 0 ? raw.slice(sep + 1).trim() : raw;
        const status = code === 'auth_failed' ? 422 : code === 'timeout' ? 504 : 502;
        throw new TxError(status, code, messageText);
      }
      updated = await prisma.domain.update({
        where: { id: domain.id },
        data: { brevoSenderEmail: senderEmail, brevoVerifiedAt: new Date() },
      });
      message = 'Brevo SMTP relay verified. Brevo validates the sender address on first send.';
    }
    const project = await this.getOrCreateProject(workspace.id);
    await prisma.project.update({ where: { id: project.id }, data: { defaultFromEmail: project.defaultFromEmail || senderEmail, allowedFromDomains: Array.from(new Set([...(project.allowedFromDomains || []), domain.domainName.toLowerCase()])) } }).catch(() => {});
    await recordWorkspaceAudit({ workspaceId: workspace.id, actorId: userId, action: 'brevo.verified', targetType: 'domain', targetId: updated.domainName, metadata: { domainName: updated.domainName, senderEmail, transport: apiKey ? 'api' : 'smtp' } });
    return {
      verified: true,
      domainName: updated.domainName,
      senderEmail: updated.brevoSenderEmail,
      senderId,
      verifiedAt: updated.brevoVerifiedAt,
      message,
    };
  }

  async handleProviderDeliveryEvent(input: {
    provider: 'mailgun' | 'resend';
    event: 'delivered' | 'bounced' | 'complained' | 'failed';
    outboundId?: string | null;
    messageId?: string | null;
    recipient?: string | null;
    error?: string | null;
    occurredAt?: Date;
  }): Promise<boolean> {
    const recipient = normalizeEmail(input.recipient || '') || null;
    const rawIds = [input.messageId, input.outboundId].filter(Boolean).map((v) => String(v).trim());
    const normalizedIds = Array.from(
      new Set(
        rawIds
          .flatMap((id) => {
            const clean = id.replace(/^<|>$/g, '').trim();
            return [id, clean, `<${clean}>`];
          })
          .filter(Boolean)
      )
    );
    let message: any = null;
    if (input.outboundId) {
      const byId = await prisma.transactionalMessage.findFirst({ where: { id: String(input.outboundId) } });
      if (byId && String(byId.provider || '') !== 'brevo') message = byId;
    }
    if (!message) {
      for (const candidate of normalizedIds) {
        const byProviderId = await prisma.transactionalMessage.findFirst({
          where: {
            providerMessageId: candidate,
            ...(recipient ? { toEmails: { has: recipient } } : {}),
          },
        });
        if (byProviderId) {
          message = byProviderId;
          break;
        }
      }
    }
    if (!message) return false;

    const prevStatus = String(message.status || '').toUpperCase();
    const now = input.occurredAt || new Date();
    let patch: Record<string, any>;
    if (input.event === 'delivered') {
      if (prevStatus === 'DELIVERED' || prevStatus === 'BOUNCED' || prevStatus === 'COMPLAINED') return true;
      patch = { status: 'DELIVERED', deliveredAt: message.deliveredAt || now };
    } else if (input.event === 'complained') {
      if (prevStatus === 'COMPLAINED') return true;
      patch = {
        status: 'COMPLAINED',
        lastErrorCode: `${input.provider}_complaint`,
        lastError: (input.error || `${input.provider} complaint`).slice(0, 500),
      };
    } else if (input.event === 'bounced') {
      if (prevStatus === 'BOUNCED') return true;
      patch = {
        status: 'BOUNCED',
        failedAt: message.failedAt || now,
        lastErrorCode: `${input.provider}_bounce`,
        lastError: (input.error || `${input.provider} bounce`).slice(0, 500),
      };
    } else {
      if (prevStatus === 'FAILED') return true;
      patch = {
        status: 'FAILED',
        failedAt: message.failedAt || now,
        lastErrorCode: `${input.provider}_failed`,
        lastError: (input.error || `${input.provider} delivery failed`).slice(0, 500),
      };
    }

    const updated = await prisma.transactionalMessage.update({ where: { id: message.id }, data: patch });
    const workspace = await prisma.workspace.findUnique({ where: { id: message.workspaceId }, select: { ownerId: true } });
    const userId = workspace?.ownerId;
    const bounceRecipient = recipient || (message.toEmails || [])[0] || null;
    if (userId && (input.event === 'bounced' || input.event === 'complained') && bounceRecipient) {
      const reason = `${input.provider}_${input.event === 'bounced' ? 'bounce' : 'complaint'}`;
      await prisma.blocklist
        .upsert({
          where: { userId_pattern_scope: { userId, pattern: bounceRecipient, scope: 'all' } },
          update: { reason },
          create: { userId, pattern: bounceRecipient, scope: 'all', reason },
        })
        .catch(() => {});
      const recipientDomain = bounceRecipient.split('@')[1];
      if (recipientDomain) {
        await prisma.domain
          .updateMany({ where: { domainName: recipientDomain, userId }, data: { bounceCount: { increment: 1 } } })
          .catch(() => {});
      }
    }
    if (userId) {
      const eventName =
        input.event === 'delivered'
          ? 'transactional.delivered'
          : input.event === 'bounced'
            ? 'transactional.bounced'
            : input.event === 'complained'
              ? 'transactional.complained'
              : 'transactional.failed';
      this.dispatchRowEvent([updated], eventName, { userId, ...(patch.lastError ? { error: patch.lastError } : {}) }).catch(() => {});
    }
    return true;
  }

  async handleBrevoWebhook(rawBody: any, tokenInput: string | undefined) {
    const token = String(tokenInput || '').trim();
    if (!token) throw new TxError(401, 'invalid_webhook_token', 'Missing Brevo webhook token');
    const envToken = process.env.BREVO_WEBHOOK_TOKEN || '';
    let matchedDomain: any = null;
    let tokenOk = false;
    if (envToken && envToken.length === token.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(envToken), Buffer.from(token))) tokenOk = true;
      } catch {}
    }
    if (!tokenOk) {
      const domains = await prisma.domain.findMany({ where: { brevoWebhookTokenEncrypted: { not: null } } });
      for (const d of domains) {
        const plain = tryDecrypt(d.brevoWebhookTokenEncrypted);
        if (plain && plain.length === token.length) {
          try {
            if (crypto.timingSafeEqual(Buffer.from(plain), Buffer.from(token))) {
              matchedDomain = d;
              tokenOk = true;
              break;
            }
          } catch {}
        }
      }
    }
    if (!tokenOk) throw new TxError(401, 'invalid_webhook_token', 'Invalid Brevo webhook token');

    const events: any[] = Array.isArray(rawBody) ? rawBody : Array.isArray(rawBody?.events) ? rawBody.events : rawBody ? [rawBody] : [];
    const results: Array<{ event: string; status: string; messageId?: string }> = [];
    for (const raw of events) {
      const eventName = String(raw?.event || raw?.eventName || '').trim().toLowerCase();
      const email = normalizeEmail(raw?.email);
      const providerMessageId = String(raw?.['message-id'] || raw?.messageId || raw?.message_id || '').trim();
      if (!eventName) continue;
      const dedupeKey = `brevo_txn:${eventName}:${providerMessageId}:${email}:${raw?.ts || raw?.ts_epoch || raw?.date || ''}`;
      const claimed = await claimWebhookEvent('brevo_txn', dedupeKey).catch(() => true);
      if (!claimed) {
        results.push({ event: eventName, status: 'duplicate', messageId: providerMessageId });
        continue;
      }
      let mapped: string | null = null;
      if (eventName === 'delivered') mapped = 'DELIVERED';
      else if (['hard_bounce', 'blocked', 'invalid_email'].includes(eventName)) mapped = 'BOUNCED';
      else if (eventName === 'complaint') mapped = 'COMPLAINED';
      if (!mapped) {
        results.push({ event: eventName, status: 'ignored', messageId: providerMessageId });
        continue;
      }
      const message = providerMessageId
        ? await prisma.transactionalMessage.findFirst({
            where: { providerMessageId, ...(email ? { toEmails: { has: email } } : {}) },
          })
        : email
          ? await prisma.transactionalMessage.findFirst({ where: { toEmails: { has: email }, status: { in: ['SENT', 'DELIVERED'] } }, orderBy: { createdAt: 'desc' } })
          : null;
      if (!message) {
        results.push({ event: eventName, status: 'unmatched', messageId: providerMessageId });
        continue;
      }
      const now = new Date();
      const updated = await prisma.transactionalMessage.update({
        where: { id: message.id },
        data: mapped === 'DELIVERED'
          ? { status: 'DELIVERED', deliveredAt: now }
          : { status: mapped, lastErrorCode: eventName, lastError: `Brevo ${eventName}`, ...(mapped === 'BOUNCED' ? { failedAt: now } : {}) },
      });
      const workspace = await prisma.workspace.findUnique({ where: { id: message.workspaceId }, select: { ownerId: true } });
      const userId = workspace?.ownerId || matchedDomain?.userId;
      if (userId && (mapped === 'BOUNCED' || mapped === 'COMPLAINED') && email) {
        await prisma.blocklist.upsert({
          where: { userId_pattern_scope: { userId, pattern: email, scope: 'all' } },
          update: { reason: `brevo_${eventName}` },
          create: { userId, pattern: email, scope: 'all', reason: `brevo_${eventName}` },
        }).catch(() => {});
        const recipientDomain = email.split('@')[1];
        if (recipientDomain) {
          await prisma.domain.updateMany({ where: { domainName: recipientDomain, userId }, data: { bounceCount: { increment: 1 } } }).catch(() => {});
        }
      }
      if (userId) {
        const evt = mapped === 'DELIVERED' ? 'transactional.delivered' : mapped === 'BOUNCED' ? 'transactional.bounced' : 'transactional.complained';
        this.dispatchRowEvent([updated], evt, { userId }).catch(() => {});
      }
      results.push({ event: eventName, status: mapped.toLowerCase(), messageId: message.id });
    }
    return { received: events.length, results };
  }
}

export const transactionalService = new TransactionalService();
