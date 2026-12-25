import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Server } from 'node:http';
import prismaDefault from '../../server/lib/prisma';
import { probeIntegrationDatabase, createTestUser, createTestApiKey, inboundTokenFor, waitFor } from './helpers';

const db = await probeIntegrationDatabase();
const describeDb = db.ready ? describe : describe.skip;

let server: Server | undefined;
let baseUrl = '';
const createdUserIds: string[] = [];

beforeAll(async () => {
  if (!db.ready) return;
  process.env.CRON_SECRET = process.env.CRON_SECRET || 'integration-cron-secret';
  const { default: app } = await import('../../server/app');
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Integration server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  if (createdUserIds.length) {
    await prismaDefault.outboundEmail.deleteMany({ where: { userId: { in: createdUserIds }, isIncoming: true } }).catch(() => {});
    await prismaDefault.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
  }
});

async function trackUser(prefix: string) {
  const created = await createTestUser(prismaDefault, prefix);
  createdUserIds.push(created.user.id);
  return created;
}

describeDb('database-backed integration', () => {
  it('creates a campaign over HTTP and isolates it across workspaces and key scopes', async () => {
    const owner = await trackUser('camp_owner');
    const other = await trackUser('camp_other');
    const ownerKey = await createTestApiKey(prismaDefault, owner.user.id, ['campaigns:read', 'campaigns:write']);
    const otherKey = await createTestApiKey(prismaDefault, other.user.id, ['campaigns:read', 'campaigns:write']);
    const readOnlyKey = await createTestApiKey(prismaDefault, owner.user.id, ['leads:read']);

    const createRes = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${ownerKey.plaintextKey}`,
      },
      body: JSON.stringify({ name: 'Integration Launch', description: 'DB-backed campaign create' }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(typeof created.campaignId).toBe('string');

    const stored = await prismaDefault.campaign.findUnique({
      where: { id: created.campaignId },
      include: { members: true, drafts: true },
    });
    expect(stored?.userId).toBe(owner.user.id);
    expect(stored?.members.some((m) => m.userId === owner.user.id && m.role === 'OWNER')).toBe(true);
    expect(stored?.drafts.length).toBeGreaterThanOrEqual(1);

    const ownerList = await fetch(`${baseUrl}/api/campaigns`, {
      headers: { authorization: `Bearer ${ownerKey.plaintextKey}` },
    });
    expect(ownerList.status).toBe(200);
    expect((await ownerList.json()).some((c: any) => c.id === created.campaignId)).toBe(true);

    const otherList = await fetch(`${baseUrl}/api/campaigns`, {
      headers: { authorization: `Bearer ${otherKey.plaintextKey}` },
    });
    expect(otherList.status).toBe(200);
    expect((await otherList.json()).some((c: any) => c.id === created.campaignId)).toBe(false);

    const crossTenant = await fetch(`${baseUrl}/api/campaigns/${created.campaignId}`, {
      headers: { authorization: `Bearer ${otherKey.plaintextKey}` },
    });
    expect([403, 404]).toContain(crossTenant.status);

    const missingScope = await fetch(`${baseUrl}/api/campaigns`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${readOnlyKey.plaintextKey}`,
      },
      body: JSON.stringify({ name: 'Should Be Blocked' }),
    });
    expect(missingScope.status).toBe(403);
    expect((await missingScope.json()).requiredScope).toBe('campaigns:write');
  });

  it('rejects unsigned custom inbound webhooks and records a signed reply against the outbound email', async () => {
    const { user, suffix, email } = await trackUser('webhook');
    const domainName = `${suffix}.example.test`;
    const domain = await prismaDefault.domain.create({
      data: { userId: user.id, domainName, status: 'active', espProvider: 'smtp' },
    });
    const lead = await prismaDefault.lead.create({
      data: { userId: user.id, name: 'Webhook Lead', email: `lead_${suffix}@example.test`, status: 'CONTACTED' },
    });
    const sentMessageId = `<sent_${suffix}@example.test>`;
    const original = await prismaDefault.outboundEmail.create({
      data: {
        userId: user.id,
        domainId: domain.id,
        leadId: lead.id,
        subject: 'Quick question',
        body: 'Hello there',
        status: 'SENT',
        messageId: sentMessageId,
        fromAddress: `alex@${domainName}`,
        toAddress: lead.email,
      },
    });

    const payload = {
      messageId: `<reply_${suffix}@example.test>`,
      inReplyTo: sentMessageId,
      from: `Webhook Lead <${lead.email}>`,
      to: `alex@${domainName}`,
      subject: 'Re: Quick question',
      text: 'Yes, I am interested. Tell me more.',
    };

    const unsigned = await fetch(`${baseUrl}/api/webhooks/inbound/custom/${domain.id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    expect(unsigned.status).toBe(401);

    const signed = await fetch(`${baseUrl}/api/webhooks/inbound/custom/${domain.id}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-midas-inbound-token': inboundTokenFor(domain.id),
      },
      body: JSON.stringify(payload),
    });
    expect(signed.status).toBe(200);
    expect(await signed.json()).toEqual({ received: true });

    const reply = await waitFor(() =>
      prismaDefault.outboundEmail.findFirst({
        where: { userId: user.id, isIncoming: true, replyToId: original.id },
      })
    );
    expect(reply.subject).toBe('Re: Quick question');
    expect(reply.fromAddress).toContain(lead.email);

    const refreshed = await prismaDefault.outboundEmail.findUnique({ where: { id: original.id } });
    expect(refreshed?.repliedAt).not.toBeNull();
    expect(email).toContain('@example.test');
  });

  it('stores approvals in PostgreSQL with tenant isolation and single-use consumption', async () => {
    const { approvalService } = await import('../../server/services/approval.service');
    const owner = await trackUser('approval_owner');
    const other = await trackUser('approval_other');
    const args = { campaignId: 'camp_integration', action: 'pause' };

    const opened = await approvalService.check(owner.user.id, 'midas_control_campaign', args, 'Pause integration campaign');
    expect(opened.ok).toBe(false);
    if (opened.ok) throw new Error('Expected pending approval');
    expect(opened.approvalId).toBeTruthy();

    const listed = await approvalService.list(owner.user.id);
    expect(listed.some((a) => a.id === opened.approvalId && a.status === 'PENDING')).toBe(true);
    expect(await approvalService.list(other.user.id)).toEqual([]);

    expect(await approvalService.decide(other.user.id, opened.approvalId, true)).toBe(false);
    expect(await approvalService.decide(owner.user.id, opened.approvalId, true)).toBe(true);

    const consumed = await approvalService.check(owner.user.id, 'midas_control_campaign', { ...args, approvalId: opened.approvalId }, 'Pause integration campaign');
    expect(consumed.ok).toBe(true);

    const replay = await approvalService.check(owner.user.id, 'midas_control_campaign', { ...args, approvalId: opened.approvalId }, 'Pause integration campaign');
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.approvalId).not.toBe(opened.approvalId);
  });
});
