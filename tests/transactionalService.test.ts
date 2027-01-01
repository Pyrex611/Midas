import { describe, it, expect, vi, beforeEach } from 'vitest';
import { encrypt } from '../server/lib/encryption';

const state = vi.hoisted(() => {
  const db: any = {
    workspaces: [] as any[],
    projects: [] as any[],
    templates: [] as any[],
    messages: [] as any[],
    groups: [] as any[],
    members: [] as any[],
    audit: [] as any[],
    domains: [] as any[],
    blocklists: [] as any[],
    leads: [] as any[],
    apiKeys: [] as any[],
    processed: new Set<string>(),
    brevoCalls: [] as any[],
    brevoResponses: [] as any[],
    dispatched: [] as any[],
    recordEmailSent: vi.fn(),
  };
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}_${++seq}`;
  const matchesMsg = (row: any, where: any = {}) => {
    if (!where) return true;
    if (where.id && row.id !== where.id) return false;
    if (where.projectId && row.projectId !== where.projectId) return false;
    if (where.workspaceId && row.workspaceId !== where.workspaceId) return false;
    if (where.providerMessageId && row.providerMessageId !== where.providerMessageId) return false;
    if (where.idempotencyKey && row.idempotencyKey !== where.idempotencyKey) return false;
    if (where.status) {
      if (typeof where.status === 'string' && row.status !== where.status) return false;
      if (typeof where.status === 'object' && where.status.in && !where.status.in.includes(row.status)) return false;
    }
    if (where.toEmails) {
      if (where.toEmails.has && !row.toEmails.includes(where.toEmails.has)) return false;
    }
    if (where.OR) {
      const ok = where.OR.some((cond: any) => {
        if (typeof cond.idempotencyKey === 'string') return row.idempotencyKey === cond.idempotencyKey;
        if (cond.idempotencyKey?.startsWith) return (row.idempotencyKey || '').startsWith(cond.idempotencyKey.startsWith);
        return true;
      });
      if (!ok) return false;
    }
    return true;
  };
  const prisma: any = {
    $transaction: async (arg: any) => (Array.isArray(arg) ? Promise.all(arg) : arg(prisma)),
    workspace: {
      findUnique: async ({ where }: any) => {
        if (where.id) return db.workspaces.find((w: any) => w.id === where.id) || null;
        return db.workspaces.find((w: any) => w.ownerId === where.ownerId) || null;
      },
      create: async ({ data }: any) => {
        const w = { id: nextId('ws'), ...data, createdAt: new Date(), updatedAt: new Date() };
        db.workspaces.push(w);
        return w;
      },
    },
    workspaceMember: {
      findFirst: async ({ where }: any) => {
        const m = db.members.find((x: any) => {
          if (where.id && x.id !== where.id) return false;
          if (where.workspaceId && x.workspaceId !== where.workspaceId) return false;
          if (where.userId && x.userId !== where.userId) return false;
          return true;
        });
        if (!m) return null;
        return { ...m, workspace: db.workspaces.find((w: any) => w.id === m.workspaceId) || null };
      },
      findUnique: async ({ where }: any) => {
        const key = where.workspaceId_userId;
        return db.members.find((m: any) => m.workspaceId === key.workspaceId && m.userId === key.userId) || null;
      },
      findMany: async ({ where }: any) =>
        db.members
          .filter((m: any) => m.workspaceId === where.workspaceId)
          .sort((a: any, b: any) => a.createdAt.getTime() - b.createdAt.getTime()),
      create: async ({ data }: any) => {
        const m = { id: nextId('wm'), ...data, createdAt: new Date(), updatedAt: new Date() };
        db.members.push(m);
        return m;
      },
      update: async ({ where, data }: any) => {
        const m = db.members.find((x: any) => x.id === where.id);
        if (!m) throw new Error('member not found');
        Object.assign(m, data, { updatedAt: new Date() });
        return m;
      },
      delete: async ({ where }: any) => {
        const idx = db.members.findIndex((x: any) => x.id === where.id);
        if (idx >= 0) db.members.splice(idx, 1);
        return { id: where.id };
      },
    },
    workspaceAuditLog: {
      create: async ({ data }: any) => {
        const row = { id: nextId('aud'), ...data, createdAt: new Date() };
        db.audit.push(row);
        return row;
      },
      findMany: async ({ where, take }: any) =>
        db.audit
          .filter((a: any) => a.workspaceId === where.workspaceId)
          .sort((a: any, b: any) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, take || 50),
    },
    project: {
      findUnique: async ({ where }: any) => {
        if (where.workspaceId_slug) return db.projects.find((p: any) => p.workspaceId === where.workspaceId_slug.workspaceId && p.slug === where.workspaceId_slug.slug) || null;
        return db.projects.find((p: any) => p.id === where.id) || null;
      },
      findFirst: async ({ where }: any) => {
        return db.projects.find((p: any) => {
          if (where.workspaceId && p.workspaceId !== where.workspaceId) return false;
          if (where.id && p.id !== where.id) return false;
          if (where.OR) {
            return where.OR.some((cond: any) => (cond.id && p.id === cond.id) || (cond.slug && p.slug === cond.slug));
          }
          return true;
        }) || null;
      },
      findMany: async ({ where }: any) => db.projects.filter((p: any) => p.workspaceId === where?.workspaceId),
      create: async ({ data }: any) => {
        const p = { id: nextId('proj'), allowedFromDomains: [], defaultFromEmail: null, defaultFromName: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.projects.push(p);
        return p;
      },
      update: async ({ where, data }: any) => {
        const p = db.projects.find((x: any) => x.id === where.id);
        if (!p) throw new Error('project not found');
        if (Array.isArray(data.allowedFromDomains)) p.allowedFromDomains = data.allowedFromDomains;
        else if (data.allowedFromDomains && typeof data.allowedFromDomains.push === 'string') p.allowedFromDomains = Array.from(new Set([...(p.allowedFromDomains || []), data.allowedFromDomains.push]));
        if (data.defaultFromEmail !== undefined) p.defaultFromEmail = data.defaultFromEmail;
        if (data.defaultFromName !== undefined) p.defaultFromName = data.defaultFromName;
        if (data.attachmentsEnabled !== undefined) p.attachmentsEnabled = data.attachmentsEnabled;
        return p;
      },
    },
    apiKey: {
      findUnique: async ({ where }: any) => db.apiKeys.find((k: any) => k.id === where.id) || null,
    },
    transactionalTemplate: {
      findUnique: async ({ where }: any) => {
        if (where.projectId_slug) return db.templates.find((t: any) => t.projectId === where.projectId_slug.projectId && t.slug === where.projectId_slug.slug) || null;
        return db.templates.find((t: any) => t.id === where.id) || null;
      },
      findFirst: async ({ where }: any) => db.templates.find((t: any) => t.projectId === where.projectId && t.slug === where.slug && (where.isActive === undefined || t.isActive === where.isActive)) || null,
      findMany: async ({ where }: any) => db.templates.filter((t: any) => t.projectId === where.projectId).sort((a: any, b: any) => a.slug.localeCompare(b.slug)),
      create: async ({ data }: any) => {
        const { versions, ...rest } = data;
        const t = { id: nextId('tpl'), version: 1, isActive: true, layout: 'inherit', category: 'operational', ...rest, versions: versions ? [{ id: nextId('ver'), version: 1, ...versions.create }] : [], createdAt: new Date(), updatedAt: new Date() };
        db.templates.push(t);
        return t;
      },
      update: async ({ where, data }: any) => {
        const t = db.templates.find((x: any) => x.id === where.id);
        if (!t) throw new Error('template not found');
        const { versions, ...rest } = data;
        Object.assign(t, rest);
        if (versions?.create) t.versions.push({ id: nextId('ver'), ...versions.create });
        t.updatedAt = new Date();
        return t;
      },
      delete: async ({ where }: any) => {
        const idx = db.templates.findIndex((x: any) => x.id === where.id);
        if (idx >= 0) db.templates.splice(idx, 1);
        return { id: where.id };
      },
    },
    transactionalMessage: {
      create: async ({ data }: any) => {
        const row = { id: nextId('txm'), providerMessageId: null, attempts: 0, ccEmails: [], bccEmails: [], metadata: null, sentAt: null, deliveredAt: null, failedAt: null, lastError: null, lastErrorCode: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.messages.push(row);
        return row;
      },
      findMany: async ({ where, orderBy, take, cursor, skip }: any) => {
        let rows = db.messages.filter((m: any) => matchesMsg(m, where));
        const dir = Array.isArray(orderBy) ? (orderBy[0]?.createdAt === 'asc' ? 1 : -1) : (orderBy?.createdAt === 'asc' ? 1 : -1);
        rows = rows.sort((a: any, b: any) => dir * ((a.createdAt.getTime() - b.createdAt.getTime()) || a.id.localeCompare(b.id)));
        if (cursor?.id) {
          const idx = rows.findIndex((r: any) => r.id === cursor.id);
          if (idx >= 0) rows = rows.slice(idx + (skip || 0));
        }
        if (take) rows = rows.slice(0, take);
        return rows;
      },
      findFirst: async ({ where }: any) => db.messages.find((m: any) => matchesMsg(m, where)) || null,
      update: async ({ where, data }: any) => {
        const row = db.messages.find((m: any) => m.id === where.id);
        if (!row) throw new Error('message not found');
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
      groupBy: async ({ where }: any) => {
        const rows = db.messages.filter((m: any) => matchesMsg(m, where));
        const map = new Map<string, number>();
        for (const r of rows) map.set(r.status, (map.get(r.status) || 0) + 1);
        return Array.from(map.entries()).map(([status, count]) => ({ status, _count: { _all: count } }));
      },
    },
    recipientGroup: {
      findUnique: async ({ where }: any) => db.groups.find((g: any) => g.projectId === where.projectId_slug.projectId && g.slug === where.projectId_slug.slug) || null,
      findMany: async ({ where }: any) => db.groups.filter((g: any) => g.projectId === where.projectId),
      create: async ({ data }: any) => {
        const g = { id: nextId('grp'), active: true, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.groups.push(g);
        return g;
      },
      update: async ({ where, data }: any) => {
        const g = db.groups.find((x: any) => x.id === where.id);
        Object.assign(g, data);
        return g;
      },
      delete: async ({ where }: any) => {
        const idx = db.groups.findIndex((x: any) => x.id === where.id);
        if (idx >= 0) db.groups.splice(idx, 1);
        return { id: where.id };
      },
    },
    domain: {
      findUnique: async ({ where }: any) => db.domains.find((d: any) => d.domainName === where.domainName) || null,
      findMany: async ({ where }: any) => db.domains.filter((d: any) => (!where?.userId || d.userId === where.userId) && (!where?.brevoWebhookTokenEncrypted || d.brevoWebhookTokenEncrypted)), 
      create: async ({ data }: any) => {
        const d = { id: nextId('dom'), status: 'pending_setup', bounceCount: 0, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.domains.push(d);
        return d;
      },
      update: async ({ where, data }: any) => {
        const d = db.domains.find((x: any) => x.id === where.id);
        Object.assign(d, data);
        return d;
      },
      updateMany: async ({ where, data }: any) => {
        const matches = db.domains.filter((d: any) => (!where.domainName || d.domainName === where.domainName) && (!where.userId || d.userId === where.userId));
        for (const d of matches) {
          if (data.bounceCount?.increment) d.bounceCount = (d.bounceCount || 0) + data.bounceCount.increment;
        }
        return { count: matches.length };
      },
    },
    blocklist: {
      findMany: async ({ where }: any) => db.blocklists.filter((b: any) => b.userId === where.userId),
      upsert: async ({ where, create, update }: any) => {
        const key = where.userId_pattern_scope;
        let row = db.blocklists.find((b: any) => b.userId === key.userId && b.pattern === key.pattern && b.scope === key.scope);
        if (row) {
          Object.assign(row, update);
        } else {
          row = { id: nextId('blk'), ...create };
          db.blocklists.push(row);
        }
        return row;
      },
    },
    lead: {
      findFirst: async ({ where }: any) => db.leads.find((l: any) => l.userId === where.userId && l.email === where.email && (!where.status || l.status === where.status)) || null,
      findUnique: async ({ where }: any) => db.leads.find((l: any) => l.id === where.id) || null,
    },
    user: {
      findUnique: async ({ where }: any) => {
        const users = [
          { id: 'u1', email: 'owner@jays.test' },
          { id: 'u_owner', email: 'owner@other.test' },
          { id: 'u_member', email: 'dev@jays.test' },
          { id: 'u_viewer', email: 'viewer@jays.test' },
        ];
        return users.find((u) => u.id === where.id) || null;
      },
      findFirst: async ({ where }: any) => {
        const email = String(where?.email?.equals || '').toLowerCase();
        const users = [
          { id: 'u1', email: 'owner@jays.test' },
          { id: 'u_owner', email: 'owner@other.test' },
          { id: 'u_member', email: 'dev@jays.test' },
          { id: 'u_viewer', email: 'viewer@jays.test' },
        ];
        return users.find((u) => u.email.toLowerCase() === email) || null;
      },
      findMany: async ({ where }: any) => {
        const ids: string[] = where?.id?.in || [];
        const users = [
          { id: 'u1', email: 'owner@jays.test' },
          { id: 'u_owner', email: 'owner@other.test' },
          { id: 'u_member', email: 'dev@jays.test' },
          { id: 'u_viewer', email: 'viewer@jays.test' },
        ];
        return users.filter((u) => ids.includes(u.id));
      },
    },
    userSettings: {
      findUnique: async () => ({ companyName: "Jay's Bistro", brandColorHex: '#111827', brandInitials: 'JB', logoUrl: null, brandingEnabled: true }),
    },
    processedWebhookEvent: null as any,
  };
  prisma.processedWebhookEvent = {
    create: async ({ data }: any) => {
      if (db.processed.has(`${data.provider}:${data.eventId}`)) {
        const err: any = new Error('duplicate');
        err.code = 'P2002';
        throw err;
      }
      db.processed.add(`${data.provider}:${data.eventId}`);
      return { id: 'pwe_1' };
    },
  };
  return { db, prisma, nextId };
});

vi.mock('../server/lib/prisma', () => ({ default: state.prisma }));
vi.mock('../server/lib/webhookEvents', () => ({
  claimWebhookEvent: async (provider: string, eventId: string) => {
    try {
      await state.prisma.processedWebhookEvent.create({ data: { provider, eventId } });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2002') return false;
      throw err;
    }
  },
}));
vi.mock('../server/services/webhookDispatch.service', () => ({
  webhookDispatchService: { dispatch: async (input: any) => { state.db.dispatched.push(input); } },
}));
vi.mock('../server/services/billing/planGuard.service', () => ({
  planGuardService: {
    isOverMonthlyEmailLimit: vi.fn(async () => false),
    recordEmailSent: async (...args: any[]) => state.db.recordEmailSent(...args),
    getQuotaSummary: vi.fn(async () => ({ plan: 'SCOUT', limits: { monthlyEmails: 1000 }, usage: { emailsSentThisMonth: 5 } })),
  },
}));
vi.mock('../server/services/esp/smtp.provider', async (importOriginal) => {
  const actual = await vi.importActual<any>('../server/services/esp/smtp.provider');
  return { ...actual, verifySmtpTransport: vi.fn(async () => ({ ok: true })) };
});
vi.mock('../server/services/esp/brevo.provider', async (importOriginal) => {
  const actual = await vi.importActual<any>('../server/services/esp/brevo.provider');
  class MockBrevoProvider {
    readonly name = 'brevo';
    async send(payload: any) {
      state.db.brevoCalls.push(payload);
      if (state.db.brevoResponses.length > 0) return state.db.brevoResponses.shift();
      return { success: true, messageId: `brevo-msg-${state.db.brevoCalls.length}` };
    }
  }
  return { ...actual, BrevoProvider: MockBrevoProvider };
});

import { transactionalService, TxError, STARTER_TEMPLATES } from '../server/services/transactional.service';

const TOKEN = 'webhook-token-1234567890';

function reset() {
  state.db.workspaces.length = 0;
  state.db.projects.length = 0;
  state.db.templates.length = 0;
  state.db.messages.length = 0;
  state.db.groups.length = 0;
  state.db.members.length = 0;
  state.db.audit.length = 0;
  state.db.domains.length = 0;
  state.db.blocklists.length = 0;
  state.db.leads.length = 0;
  state.db.apiKeys.length = 0;
  state.db.processed.clear();
  state.db.brevoCalls.length = 0;
  state.db.brevoResponses.length = 0;
  state.db.dispatched.length = 0;
  state.db.recordEmailSent.mockClear();
  state.db.workspaces.push({ id: 'ws1', ownerId: 'u1', name: 'Test workspace' });
  state.db.projects.push({
    id: 'proj_default',
    workspaceId: 'ws1',
    slug: 'default',
    name: 'Default project',
    defaultFromEmail: 'alerts@mail.jays.test',
    defaultFromName: "Jay's Bistro",
    allowedFromDomains: ['mail.jays.test'],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  state.db.domains.push({
    id: 'dom1',
    userId: 'u1',
    domainName: 'mail.jays.test',
    brevoApiKeyEncrypted: encrypt('brevo-test-key-123'),
    brevoWebhookTokenEncrypted: encrypt(TOKEN),
    brevoSenderEmail: 'alerts@mail.jays.test',
    brevoVerifiedAt: new Date(),
    bounceCount: 0,
  });
  for (const def of STARTER_TEMPLATES) {
    state.db.templates.push({
      id: `tpl_${def.slug}`,
      workspaceId: 'ws1',
      projectId: 'proj_default',
      slug: def.slug,
      name: def.name,
      description: def.description,
      category: def.category,
      subject: def.subject,
      htmlBody: def.htmlBody,
      textBody: null,
      layout: def.layout,
      fromName: null,
      replyTo: null,
      variablesJson: def.variablesJson,
      version: 1,
      isActive: true,
      versions: [{ id: `ver_${def.slug}`, version: 1, subject: def.subject, htmlBody: def.htmlBody, layout: def.layout, variablesJson: def.variablesJson, createdAt: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
}

beforeEach(() => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  reset();
});

describe('transactional send pipeline', () => {
  it('dry-runs a stored template with escaped variables and persists DRY_RUN without a provider call', async () => {
    const res = await transactionalService.send('u1', {
      to: 'alex@example.test',
      template: 'shopping-request',
      variables: { urgent: true, item: 'Olive oil <b>extra</b>', quantity: 6, unit: 'bottles', requestedBy: 'Maya', note: 'Cold-pressed', link: 'https://example.com/console/1' },
      dryRun: true,
      correlationId: 'req-1',
    });
    expect(res.status).toBe('dry_run');
    expect(res.dryRun.subject).toBe('[Urgent] Shopping request: Olive oil <b>extra</b> (6 bottles)');
    expect(res.dryRun.html).toContain('Olive oil &lt;b&gt;extra&lt;/b&gt;');
    expect(res.dryRun.html).toContain('href="https://example.com/console/1"');
    expect(res.template).toEqual({ slug: 'shopping-request', version: 1 });
    expect(state.db.brevoCalls).toHaveLength(0);
    expect(state.db.messages[0].status).toBe('DRY_RUN');
  });

  it('rejects marketing categories, oversized recipient lists, invalid emails, missing template variables and unknown templates', async () => {
    await expect(transactionalService.send('u1', { to: 'a@b.test', category: 'marketing', subject: 'Hi', html: '<p>Hi</p>' })).rejects.toMatchObject({ status: 422, code: 'marketing_use_campaigns' });
    const many = Array.from({ length: 21 }, (_, i) => `u${i}@example.test`);
    await expect(transactionalService.send('u1', { to: many, subject: 'Hi', html: '<p>Hi</p>', dryRun: true })).rejects.toMatchObject({ status: 422, code: 'validation_failed' });
    await expect(transactionalService.send('u1', { to: 'not-an-email', subject: 'Hi', html: '<p>Hi</p>', dryRun: true })).rejects.toMatchObject({ status: 422 });
    await expect(transactionalService.send('u1', { to: 'a@b.test', template: 'shopping-request', variables: { item: 'Oil' }, dryRun: true })).rejects.toMatchObject({ status: 422 });
    await expect(transactionalService.send('u1', { to: 'a@b.test', template: 'nope', dryRun: true })).rejects.toMatchObject({ status: 404, code: 'template_not_found' });
    await expect(transactionalService.send('u1', { to: 'a@b.test', subject: 'Bad\nHeader', html: '<p>x</p>', dryRun: true })).rejects.toMatchObject({ status: 422 });
  });

  it('sends individual provider messages per recipient, tracks idempotency and replays duplicates without resending', async () => {
    const payload = {
      to: ['Alex@Example.test', 'alex@example.test', 'sam@example.test'],
      template: 'order-alert',
      variables: { orderCode: 'JB-1042', customer: 'Alex', total: '$42.50', items: ['2x Flat white', '1x Croissant'], link: 'https://example.com/orders/1042' },
      idempotencyKey: 'order-1042',
      correlationId: 'order-1042',
    };
    const first = await transactionalService.send('u1', payload);
    expect(first.status).toBe('sent');
    expect(first.results).toHaveLength(2);
    expect(first.results.every((r: any) => r.status === 'sent')).toBe(true);
    expect(state.db.brevoCalls).toHaveLength(2);
    expect(state.db.brevoCalls.map((c: any) => c.to)).toEqual(['alex@example.test', 'sam@example.test']);
    expect(state.db.brevoCalls[0].disableTracking).toBe(true);
    expect(state.db.brevoCalls[0].replyTo).toBeNull();
    expect(state.db.recordEmailSent).toHaveBeenCalledWith('u1', 2);

    const replay = await transactionalService.send('u1', { ...payload, idempotencyKey: undefined }, { headerIdempotencyKey: 'order-1042' });
    expect(replay.status).toBe('duplicate');
    expect(replay.id).toBe(first.id);
    expect(replay.results.every((r: any) => r.status === 'duplicate')).toBe(true);
    expect(state.db.brevoCalls).toHaveLength(2);
  });

  it('applies class-aware suppression: marketing blocks do not suppress transactional, all-scope blocks and bounced leads do', async () => {
    state.db.blocklists.push({ id: 'b1', userId: 'u1', pattern: 'alex@example.test', scope: 'newsletter', reason: 'unsub' });
    state.db.blocklists.push({ id: 'b2', userId: 'u1', pattern: 'bob@example.test', scope: 'all', reason: 'manual' });
    state.db.leads.push({ id: 'l1', userId: 'u1', email: 'bounce@example.test', status: 'BOUNCED' });

    const res = await transactionalService.send('u1', { to: ['alex@example.test', 'bob@example.test'], template: 'fine-notice', variables: { name: 'Sam', amount: '$25', reason: 'Late', date: '2026-12-30' } });
    expect(res.status).toBe('sent');
    expect(res.results.map((r: any) => r.status)).toEqual(['sent', 'suppressed']);
    expect(state.db.brevoCalls).toHaveLength(1);
    expect(state.db.brevoCalls[0].to).toBe('alex@example.test');
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.suppressed')).toBe(true);

    const onlySuppressed = await transactionalService.send('u1', { to: 'bounce@example.test', template: 'fine-notice', variables: { name: 'Sam', amount: '$25', reason: 'Late', date: '2026-12-30' } });
    expect(onlySuppressed.status).toBe('suppressed');
    expect(state.db.brevoCalls).toHaveLength(1);
  });

  it('simulates without calling the provider and returns the rendered preview', async () => {
    const res = await transactionalService.send('u1', {
      to: 'alex@example.test',
      template: 'feedback-notice',
      variables: { staffName: 'Sam', kind: 'Complaint', rating: 3, message: 'Long wait' },
      simulate: true,
    });
    expect(res.status).toBe('simulated');
    expect(res.dryRun.subject).toContain('Complaint feedback for Sam');
    expect(state.db.brevoCalls).toHaveLength(0);
    expect(state.db.messages.every((m: any) => m.status === 'SIMULATED')).toBe(true);
  });

  it('fails a send after bounded retries and records the error taxonomy', async () => {
    state.db.brevoResponses.push({ success: false, error: 'provider_error: upstream unavailable' }, { success: false, error: 'provider_error: upstream unavailable' }, { success: false, error: 'provider_error: upstream unavailable' });
    const res = await transactionalService.send('u1', { to: 'alex@example.test', subject: 'Alert', html: '<p>Alert</p>', from: 'alerts@mail.jays.test' });
    expect(res.status).toBe('failed');
    expect(res.results[0]).toMatchObject({ status: 'failed', errorCode: 'provider_error', attempts: 3 });
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.failed')).toBe(true);
  });

  it('lists logs with filters and summary, retries failed messages and handles Brevo webhooks with dedupe', async () => {
    const sent = await transactionalService.send('u1', { to: 'alex@example.test', subject: 'Hello', html: '<p>Hello</p>', from: 'alerts@mail.jays.test', correlationId: 'corr-1' });
    const msgId = sent.id;
    state.db.messages.find((m: any) => m.id === msgId).providerMessageId = 'brevo-webhook-1';

    const list = await transactionalService.listLogs(await transactionalService.resolveContext('u1'), { to: 'alex@example.test', limit: 10 });
    expect(list.messages).toHaveLength(1);
    expect(list.summary.sent).toBe(1);

    const detail = await transactionalService.getLog(await transactionalService.resolveContext('u1'), msgId);
    expect(detail.id).toBe(msgId);

    // Failed message can be retried
    const failedRow = state.db.messages.find((m: any) => m.id === msgId);
    failedRow.status = 'FAILED';
    failedRow.lastError = 'temporary';
    const retried = await transactionalService.retryMessage(await transactionalService.resolveContext('u1'), msgId);
    expect(retried.status).toBe('sent');
    state.db.messages.find((m: any) => m.id === msgId).providerMessageId = 'brevo-webhook-1';

    // Brevo webhook: delivered then hard bounce on another message
    const bounced = await transactionalService.send('u1', { to: 'bounce@example.test', subject: 'Bounce me', html: '<p>Bounce</p>', from: 'alerts@mail.jays.test' });
    const bounceRow = state.db.messages.find((m: any) => m.id === bounced.id);
    bounceRow.providerMessageId = 'brevo-webhook-2';

    await expect(transactionalService.handleBrevoWebhook([{ event: 'delivered', email: 'alex@example.test', 'message-id': 'brevo-webhook-1' }], 'wrong-token')).rejects.toMatchObject({ status: 401 });

    const delivered = await transactionalService.handleBrevoWebhook([{ event: 'delivered', email: 'alex@example.test', 'message-id': 'brevo-webhook-1', ts: 1001 }], TOKEN);
    expect(delivered.results[0].status).toBe('delivered');
    expect(state.db.messages.find((m: any) => m.id === msgId).status).toBe('DELIVERED');

    const duplicate = await transactionalService.handleBrevoWebhook([{ event: 'delivered', email: 'alex@example.test', 'message-id': 'brevo-webhook-1', ts: 1001 }], TOKEN);
    expect(duplicate.results[0].status).toBe('duplicate');

    const hardBounce = await transactionalService.handleBrevoWebhook([{ event: 'hard_bounce', email: 'bounce@example.test', 'message-id': 'brevo-webhook-2', ts: 1002 }], TOKEN);
    expect(hardBounce.results[0].status).toBe('bounced');
    expect(state.db.messages.find((m: any) => m.id === bounced.id).status).toBe('BOUNCED');
    expect(state.db.blocklists.find((b: any) => b.pattern === 'bounce@example.test' && b.scope === 'all')).toBeTruthy();
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.bounced')).toBe(true);
  });
});

describe('transactional templates, groups and sender verification', () => {
  it('versions templates, seeds starters, previews with samples and manages recipient groups', async () => {
    const ctx = await transactionalService.resolveContext('u1');
    const created = await transactionalService.createTemplate(ctx, {
      slug: 'welcome-note',
      name: 'Welcome note',
      subject: 'Welcome {{name}}',
      htmlBody: '<p>Hi {{name}}</p>',
      variables: [{ key: 'name', type: 'string', required: true, sample: 'Alex' }],
    });
    expect(created.version).toBe(1);
    const updated = await transactionalService.updateTemplate(ctx, 'welcome-note', { subject: 'Welcome aboard {{name}}' });
    expect(updated.version).toBe(2);
    const fetched = await transactionalService.getTemplate(ctx, 'welcome-note');
    expect(fetched.versions).toHaveLength(2);

    const preview = await transactionalService.previewTemplate(ctx, 'order-alert', {});
    expect(preview.subject).toContain('JB-1042');
    expect(preview.html).toContain('Flat white');

    const group = await transactionalService.createGroup(ctx, { slug: 'managers', name: 'Managers', emails: ['Jay@example.test', 'ops@example.test'] });
    expect(group.emails).toEqual(['jay@example.test', 'ops@example.test']);
    const dry = await transactionalService.send('u1', { to: '@managers', subject: 'Hi team', html: '<p>Hi</p>', dryRun: true });
    expect(dry.to).toEqual(['jay@example.test', 'ops@example.test']);
    await transactionalService.deleteGroup(ctx, 'managers');
    expect(await transactionalService.listGroups(ctx)).toHaveLength(0);
    await expect(transactionalService.send('u1', { to: '@managers', subject: 'Hi', html: '<p>Hi</p>', dryRun: true })).rejects.toMatchObject({ status: 422 });
  });

  it('isolates projects and rejects templates from another project', async () => {
    const ctx = await transactionalService.resolveContext('u1');
    await transactionalService.createTemplate(ctx, { slug: 'only-default', subject: 'Hi', htmlBody: '<p>Hi</p>' });
    const b = await transactionalService.createProject('u1', { slug: 'pyro', name: 'Pyro' });
    const ctxB = await transactionalService.resolveContext('u1', { projectSlug: 'pyro' });
    expect(b.slug).toBe('pyro');
    await expect(transactionalService.listTemplates(ctxB)).resolves.toHaveLength(6); // seeded starters only
    await expect(transactionalService.send('u1', { to: 'a@b.test', template: 'only-default', dryRun: true, projectSlug: 'pyro' })).rejects.toMatchObject({ status: 404, code: 'template_not_found' });
  });

  it('binds project-scoped API keys so one project cannot see or send another project templates', async () => {
    const b = await transactionalService.createProject('u1', { slug: 'pyro', name: 'Pyro' });
    state.db.apiKeys.push({ id: 'key_pyro', userId: 'u1', projectId: b.id });
    state.db.templates.push({
      id: 'tpl_default_only',
      workspaceId: 'ws1',
      projectId: 'proj_default',
      slug: 'default-only',
      name: 'Default only',
      category: 'operational',
      subject: 'Default only',
      htmlBody: '<p>Default</p>',
      layout: 'card',
      variablesJson: [],
      version: 1,
      isActive: true,
      versions: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const ctx = await transactionalService.resolveContext('u1', { keyId: 'key_pyro' });
    expect(ctx.project.id).toBe(b.id);
    await expect(transactionalService.listTemplates(ctx)).resolves.toHaveLength(6);
    await expect(transactionalService.send('u1', { to: 'a@b.test', template: 'default-only', dryRun: true }, { keyId: 'key_pyro' })).rejects.toMatchObject({ status: 404, code: 'template_not_found' });
    await expect(transactionalService.resolveContext('u1', { keyId: 'key_pyro', projectSlug: 'default' })).rejects.toMatchObject({ status: 403, code: 'project_scope_denied' });
  });

  it('encrypts Brevo connection details and returns a usable webhook URL without exposing keys', async () => {
    const connected = await transactionalService.connectBrevo('u1', { domainName: 'mail.newbrand.test', apiKey: 'xkeysib-secret-key-123', senderEmail: 'alerts@mail.newbrand.test', webhookToken: TOKEN });
    expect(connected.webhookUrl).toContain('/api/transactional/webhooks/brevo?token=');
    const domain = state.db.domains.find((d: any) => d.domainName === 'mail.newbrand.test');
    expect(domain.brevoApiKeyEncrypted).toMatch(/^v1:/);
    expect(domain.brevoApiKeyEncrypted).not.toContain('xkeysib-secret-key-123');
    const status = await transactionalService.getBrevoStatus('u1', 'mail.newbrand.test');
    expect(status).toMatchObject({ connected: true, verified: false, senderEmail: 'alerts@mail.newbrand.test' });
  });

  it('verifies Brevo senders via the Brevo senders API and rejects unlisted senders honestly', async () => {
    const connected = await transactionalService.connectBrevo('u1', { domainName: 'mail.verify.test', apiKey: 'xkeysib-verify-key', senderEmail: 'alerts@mail.verify.test' });
    expect(connected.verified).toBe(false);
    const prevFetch = global.fetch;
    try {
      (global as any).fetch = vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ senders: [{ id: 7, email: 'alerts@mail.verify.test', name: "Jay's Bistro", active: true }] }),
      }));
      const verified = await transactionalService.verifyBrevo('u1', { domainName: 'mail.verify.test', senderEmail: 'alerts@mail.verify.test' });
      expect(verified).toMatchObject({ verified: true, senderId: '7', senderEmail: 'alerts@mail.verify.test' });
      expect(state.db.domains.find((d: any) => d.domainName === 'mail.verify.test').brevoVerifiedAt).toBeTruthy();

      (global as any).fetch = vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ senders: [{ id: 8, email: 'other@mail.verify.test', active: true }] }),
      }));
      const pending = await transactionalService.verifyBrevo('u1', { domainName: 'mail.verify.test', senderEmail: 'alerts@mail.verify.test' });
      expect(pending.verified).toBe(false);
      expect(pending.message).toMatch(/not present in Brevo/i);
    } finally {
      (global as any).fetch = prevFetch;
    }
  });

  it('rejects a TxError type is exported for controllers', () => {
    const err = new TxError(422, 'validation_failed', 'Bad');
    expect(err).toBeInstanceOf(Error);
    expect(err.status).toBe(422);
  });
});

describe('transactional skipped-item completion (relay, attachments, roles, audit)', () => {
  it('connects Brevo SMTP relay without an API key, verifies the relay and sends through SMTP', async () => {
    const connected = await transactionalService.connectBrevo('u1', {
      domainName: 'mail.relay.test',
      smtpLogin: 'relay-login@smtp-brevo.com',
      smtpKey: 'xsmtpsib-relay-secret-key',
      senderEmail: 'alerts@mail.relay.test',
    });
    expect(connected).toMatchObject({ transport: 'smtp', smtpRelayConfigured: true, verified: false });
    expect(connected.webhookToken).toBeTruthy();
    const domain = state.db.domains.find((d: any) => d.domainName === 'mail.relay.test');
    expect(domain.smtpConfigEncrypted).toMatch(/^v1:/);
    expect(domain.smtpConfigEncrypted).not.toContain('xsmtpsib-relay-secret-key');
    expect(domain.brevoApiKeyEncrypted).toBeUndefined();

    const status = await transactionalService.getBrevoStatus('u1', 'mail.relay.test');
    expect(status).toMatchObject({ connected: true, transport: 'smtp', smtpRelayConfigured: true });

    const verified = await transactionalService.verifyBrevo('u1', { domainName: 'mail.relay.test', senderEmail: 'alerts@mail.relay.test' });
    expect(verified).toMatchObject({ verified: true, senderEmail: 'alerts@mail.relay.test' });
    expect(verified.message).toMatch(/SMTP relay/i);
    expect(state.db.audit.some((a: any) => a.action === 'brevo.connected')).toBe(true);
    expect(state.db.audit.some((a: any) => a.action === 'brevo.verified')).toBe(true);

    const { SmtpProvider } = await import('../server/services/esp/smtp.provider');
    const sendSpy = vi.spyOn(SmtpProvider.prototype, 'send').mockResolvedValue({ success: true, messageId: '<relay-1@brevo>' } as any);
    try {
      const sent = await transactionalService.send('u1', {
        to: 'alex@example.test',
        subject: 'Relay alert',
        html: '<p>Relay</p>',
        from: 'alerts@mail.relay.test',
      });
      expect(sent.status).toBe('sent');
      expect(sent.results[0].providerMessageId).toBe('<relay-1@brevo>');
      expect(state.db.brevoCalls).toHaveLength(0);
      expect(sendSpy).toHaveBeenCalledTimes(1);
      const payload = sendSpy.mock.calls[0][0] as any;
      expect(payload.fromHeader).toBe("Jay's Bistro <alerts@mail.relay.test>");
      expect(payload.disableTracking).toBe(true);
    } finally {
      sendSpy.mockRestore();
    }
  });

  it('requires attachments to be enabled on the project and validates attachment input', async () => {
    await expect(
      transactionalService.send('u1', {
        to: 'alex@example.test',
        subject: 'With file',
        html: '<p>Hi</p>',
        dryRun: true,
        attachments: [{ filename: 'invoice.pdf', url: 'https://files.example.test/invoice.pdf' }],
      })
    ).rejects.toMatchObject({ status: 422, code: 'attachments_disabled' });

    await transactionalService.updateProject('u1', 'default', { attachmentsEnabled: true });
    expect(state.db.projects.find((p: any) => p.id === 'proj_default').attachmentsEnabled).toBe(true);

    const attachments = [
      { filename: '../../secret/invoice.pdf', url: 'https://files.example.test/invoice.pdf', contentType: 'application/pdf' },
      { filename: 'terms.txt', url: 'https://files.example.test/terms.txt' },
    ];
    const dry = await transactionalService.send('u1', {
      to: 'alex@example.test',
      subject: 'With files',
      html: '<p>Hi</p>',
      dryRun: true,
      attachments,
    });
    expect(dry.status).toBe('dry_run');
    const stored = state.db.messages[0].metadata._tx.attachments;
    expect(stored).toHaveLength(2);
    expect(stored[0].filename).toBe('_.._secret_invoice.pdf');

    await expect(
      transactionalService.send('u1', { to: 'alex@example.test', subject: 'Bad', html: '<p>x</p>', dryRun: true, attachments: [{ filename: 'x.txt', url: 'javascript:alert(1)' }] })
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      transactionalService.send('u1', {
        to: 'alex@example.test',
        subject: 'Too many',
        html: '<p>x</p>',
        dryRun: true,
        attachments: Array.from({ length: 6 }, (_, i) => ({ filename: `f${i}.txt`, url: `https://files.example.test/${i}.txt` })),
      })
    ).rejects.toMatchObject({ status: 422 });

    const live = await transactionalService.send('u1', {
      to: 'alex@example.test',
      subject: 'Live with file',
      html: '<p>Hi</p>',
      from: 'alerts@mail.jays.test',
      attachments: [{ filename: 'invoice.pdf', url: 'https://files.example.test/invoice.pdf', contentType: 'application/pdf' }],
    });
    expect(live.status).toBe('sent');
    expect(state.db.brevoCalls[0].attachments).toEqual([
      { filename: 'invoice.pdf', url: 'https://files.example.test/invoice.pdf', contentType: 'application/pdf' },
    ]);
    const log = await transactionalService.getLog(await transactionalService.resolveContext('u1'), live.id);
    expect(log.attachments).toEqual([{ filename: 'invoice.pdf', contentType: 'application/pdf' }]);
    expect(JSON.stringify(log)).not.toContain('files.example.test');
  });

  it('enforces team roles, manages members and records audit logs', async () => {
    state.db.workspaces.push({ id: 'ws2', ownerId: 'u_owner', name: 'Team workspace', createdAt: new Date(), updatedAt: new Date() });
    state.db.projects.push({
      id: 'proj_team',
      workspaceId: 'ws2',
      slug: 'default',
      name: 'Default project',
      defaultFromEmail: 'alerts@team.test',
      defaultFromName: 'Team',
      allowedFromDomains: ['team.test'],
      attachmentsEnabled: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.db.members.push({ id: 'wm_dev', workspaceId: 'ws2', userId: 'u_member', role: 'DEVELOPER', createdAt: new Date(), updatedAt: new Date() });

    const ownerCtx = await transactionalService.resolveContext('u_owner');
    const devCtx = await transactionalService.resolveContext('u_member');
    expect(ownerCtx.role).toBe('OWNER');
    expect(devCtx.role).toBe('DEVELOPER');
    expect(devCtx.workspaceId).toBe('ws2');

    const members = await transactionalService.listMembers(ownerCtx);
    expect(members.members.map((m: any) => [m.email, m.role])).toEqual([
      ['owner@other.test', 'OWNER'],
      ['dev@jays.test', 'DEVELOPER'],
    ]);

    const dry = await transactionalService.send('u_member', {
      to: 'alex@example.test',
      subject: 'From dev',
      html: '<p>hi</p>',
      dryRun: true,
    });
    expect(dry.status).toBe('dry_run');
    await expect(transactionalService.createTemplate(devCtx, { slug: 'dev-tpl', subject: 'Hi', htmlBody: '<p>Hi</p>' })).rejects.toMatchObject({ status: 403, code: 'insufficient_role' });
    await expect(transactionalService.listAuditLogs(devCtx)).rejects.toMatchObject({ status: 403, code: 'insufficient_role' });

    state.db.domains.push({
      id: 'dom_team',
      userId: 'u_owner',
      domainName: 'mail.team.test',
      brevoApiKeyEncrypted: encrypt('team-brevo-key-123'),
      brevoWebhookTokenEncrypted: encrypt('team-token-1234567890'),
      brevoSenderEmail: 'alerts@mail.team.test',
      brevoVerifiedAt: new Date(),
      bounceCount: 0,
    });
    state.db.projects.find((p: any) => p.id === 'proj_team').allowedFromDomains = ['mail.team.test'];
    const devLive = await transactionalService.send('u_member', {
      to: 'alex@example.test',
      subject: 'Live from developer',
      html: '<p>hi</p>',
      from: 'alerts@mail.team.test',
    });
    expect(devLive.status).toBe('sent');
    expect(state.db.brevoCalls[state.db.brevoCalls.length - 1].to).toBe('alex@example.test');

    const added = await transactionalService.addMember(ownerCtx, { email: 'VIEWER@jays.test', role: 'VIEWER' });
    expect(added.role).toBe('VIEWER');
    await expect(transactionalService.addMember(ownerCtx, { email: 'dev@jays.test', role: 'ADMIN' })).rejects.toMatchObject({ status: 409, code: 'member_exists' });
    await expect(transactionalService.addMember(ownerCtx, { email: 'nobody@example.test', role: 'DEVELOPER' })).rejects.toMatchObject({ status: 404, code: 'user_not_found' });
    await expect(transactionalService.addMember(ownerCtx, { email: 'viewer@jays.test', role: 'OWNER' })).rejects.toMatchObject({ status: 422 });

    const viewerCtx = await transactionalService.resolveContext('u_viewer');
    expect(viewerCtx.role).toBe('VIEWER');
    await expect(
      transactionalService.send('u_viewer', { to: 'alex@example.test', subject: 'No', html: '<p>x</p>', dryRun: true })
    ).rejects.toMatchObject({ status: 403, code: 'insufficient_role' });

    const promoted = await transactionalService.updateMember(ownerCtx, 'wm_dev', { role: 'ADMIN' });
    expect(promoted.role).toBe('ADMIN');
    await transactionalService.updateProject('u_owner', 'default', { attachmentsEnabled: true });
    await transactionalService.createGroup(ownerCtx, { slug: 'team', name: 'Team', emails: ['ops@team.test'] });
    const audit = await transactionalService.listAuditLogs(ownerCtx);
    const actions = audit.logs.map((l: any) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['member.added', 'member.updated', 'project.updated', 'group.created']));

    await transactionalService.removeMember(ownerCtx, added.id);
    await expect(transactionalService.removeMember(ownerCtx, 'owner')).rejects.toMatchObject({ status: 404 });
    expect((await transactionalService.listMembers(ownerCtx)).members).toHaveLength(2);
  });
});

describe('MIDAS managed transactional delivery (no Brevo required)', () => {
  it('sends and retries through the MIDAS managed sender without connecting any provider or domain', async () => {
    process.env.AUTH_EMAIL_DOMAIN = 'mg.midas.test';
    process.env.AUTH_EMAIL_MAILGUN_KEY = 'mg-managed-key';
    state.db.domains.length = 0;
    const project = state.db.projects.find((p: any) => p.id === 'proj_default');
    project.defaultFromEmail = null;
    project.allowedFromDomains = [];
    const calls: any[] = [];
    const prevFetch = global.fetch;
    (global as any).fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return { ok: true, status: 200, json: async () => ({ id: '<mg-msg-1@mg.midas.test>' }), text: async () => JSON.stringify({ id: '<mg-msg-1@mg.midas.test>' }) };
    });
    try {
      const status = await transactionalService.getBrevoStatus('u1');
      expect(status).toMatchObject({ connected: false, managedSender: { configured: true, fromEmail: 'notifications@mg.midas.test' } });

      const dry = await transactionalService.send('u1', {
        to: 'alex@example.test',
        subject: 'Dry managed',
        html: '<p>Hi</p>',
        from: { email: 'alerts@jaysbistro.test', name: "Jay's Bistro" },
        dryRun: true,
      });
      expect(dry.status).toBe('dry_run');
      expect(dry.provider).toBe('midas');
      expect(dry.warnings.join(' ')).toMatch(/MIDAS managed sender/);

      const sent = await transactionalService.send('u1', {
        to: 'alex@example.test',
        subject: 'Managed hello',
        html: '<p>Hi</p>',
        from: { email: 'alerts@jaysbistro.test', name: "Jay's Bistro" },
      });
      expect(sent.status).toBe('sent');
      expect(sent.provider).toBe('midas');
      expect(sent.results[0]).toMatchObject({ status: 'sent', provider: 'midas', providerMessageId: 'mg-msg-1@mg.midas.test' });
      expect(state.db.brevoCalls).toHaveLength(0);
      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://api.mailgun.net/v3/mg.midas.test/messages');
      expect(calls[0].init.headers.Authorization).toMatch(/^Basic /);
      const form = new URLSearchParams(String(calls[0].init.body));
      expect(form.get('from')).toBe("Jay's Bistro <notifications@mg.midas.test>");
      expect(form.get('h:Reply-To')).toBe('alerts@jaysbistro.test');
      expect(form.get('subject')).toBe('Managed hello');
      expect(form.get('o:tracking')).toBe('no');

      const row = state.db.messages.find((m: any) => m.id === sent.id);
      row.status = 'FAILED';
      const ctx = await transactionalService.resolveContext('u1');
      const retried = await transactionalService.retryMessage(ctx, sent.id);
      expect(retried.status).toBe('sent');
      expect(calls).toHaveLength(2);
      expect(calls[1].url).toBe('https://api.mailgun.net/v3/mg.midas.test/messages');

      const noSender = await transactionalService.send('u1', { to: 'alex@example.test', subject: 'No from', html: '<p>Hi</p>', dryRun: true });
      expect(noSender.status).toBe('dry_run');
      expect(noSender.to).toEqual(['alex@example.test']);
    } finally {
      (global as any).fetch = prevFetch;
      delete process.env.AUTH_EMAIL_DOMAIN;
      delete process.env.AUTH_EMAIL_MAILGUN_KEY;
    }
  });
});

describe('provider delivery webhooks update transactional logs', () => {
  it('marks delivered, bounced and complained transactional messages from Mailgun and Resend events', async () => {
    const sent = await transactionalService.send('u1', { to: 'alex@example.test', subject: 'Tracked', html: '<p>Tracked</p>', from: 'alerts@mail.jays.test' });
    const row = state.db.messages.find((m: any) => m.id === sent.id);
    row.providerMessageId = 'mg-msg-123@mail.jays.test';

    const delivered = await transactionalService.handleProviderDeliveryEvent({
      provider: 'mailgun',
      event: 'delivered',
      messageId: '<mg-msg-123@mail.jays.test>',
      recipient: 'alex@example.test',
      occurredAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    expect(delivered).toBe(true);
    expect(state.db.messages.find((m: any) => m.id === sent.id)).toMatchObject({ status: 'DELIVERED' });
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.delivered')).toBe(true);

    const bouncedMsg = await transactionalService.send('u1', { to: 'bounce@example.test', subject: 'Bounced', html: '<p>Bounced</p>', from: 'alerts@mail.jays.test' });
    const brow = state.db.messages.find((m: any) => m.id === bouncedMsg.id);
    brow.provider = 'midas';
    brow.providerMessageId = 'resend-bounce-1';
    const bounced = await transactionalService.handleProviderDeliveryEvent({
      provider: 'resend',
      event: 'bounced',
      messageId: 'resend-bounce-1',
      recipient: 'bounce@example.test',
      error: 'Mailbox does not exist',
    });
    expect(bounced).toBe(true);
    expect(state.db.messages.find((m: any) => m.id === bouncedMsg.id).status).toBe('BOUNCED');
    expect(state.db.blocklists.find((b: any) => b.pattern === 'bounce@example.test' && b.scope === 'all')).toBeTruthy();
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.bounced')).toBe(true);

    const managedMsg = await transactionalService.send('u1', { to: 'complain@example.test', subject: 'Managed', html: '<p>Managed</p>', from: 'alerts@mail.jays.test' });
    const mrow = state.db.messages.find((m: any) => m.id === managedMsg.id);
    mrow.provider = 'midas';
    const complained = await transactionalService.handleProviderDeliveryEvent({
      provider: 'mailgun',
      event: 'complained',
      outboundId: managedMsg.id,
      recipient: 'complain@example.test',
      error: 'spam complaint',
    });
    expect(complained).toBe(true);
    expect(state.db.messages.find((m: any) => m.id === managedMsg.id).status).toBe('COMPLAINED');
    expect(state.db.blocklists.find((b: any) => b.pattern === 'complain@example.test' && b.scope === 'all')).toBeTruthy();
    expect(state.db.dispatched.some((d: any) => d.event === 'transactional.complained')).toBe(true);

    expect(await transactionalService.handleProviderDeliveryEvent({ provider: 'mailgun', event: 'delivered', messageId: 'unknown-id' })).toBe(false);
  });
});
