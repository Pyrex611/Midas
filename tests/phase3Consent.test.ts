import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => {
  const prisma: any = {
    blocklist: { findMany: vi.fn() },
    newsletterRecipient: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn(), update: vi.fn(), findMany: vi.fn() },
    newsletterQueueItem: { deleteMany: vi.fn() },
    gongSubscription: { upsert: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    gong: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    consentRecord: { create: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    lead: { findUnique: vi.fn(), update: vi.fn() },
    pendingEmail: { deleteMany: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    sender: { findMany: vi.fn(), findFirst: vi.fn() },
    $executeRaw: vi.fn(),
  };
  return {
    prisma,
    pending: [] as Promise<any>[],
    apiUser: { current: null as any },
    sequence: { enrolForGongRecipient: vi.fn(), cancelPendingForRecipient: vi.fn(), cancelPendingForGong: vi.fn() },
    captureRecovery: { markCompletedForSubscription: vi.fn(), completeRecoveryByToken: vi.fn(), recoverByToken: vi.fn() },
    email: { sendEmailNow: vi.fn() },
    webhook: { dispatch: vi.fn() },
    notification: { create: vi.fn(), notifyNewSubscriber: vi.fn() },
    planGuard: { assertSubscriberCapacity: vi.fn(), getOrInitSubscription: vi.fn(), isOverMonthlyEmailLimit: vi.fn() },
    sender: { ensureSenderDailyReset: vi.fn() },
    newsletter: { triggerSweep: vi.fn() },
  };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/lib/waitUntil', () => ({
  safeWaitUntil: (promise: Promise<any>) => {
    mocks.pending.push(Promise.resolve(promise).catch(() => {}));
  },
}));
vi.mock('../server/middleware/apiKeyAuth.middleware', () => ({
  requirePublishableOrApiKey: (req: any, _res: any, next: any) => {
    req.apiUser = mocks.apiUser.current;
    next();
  },
  requireApiKey: (req: any, _res: any, next: any) => {
    req.apiUser = mocks.apiUser.current;
    next();
  },
  requireApiKeyScope: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../server/services/sequence.service', () => ({ sequenceService: mocks.sequence }));
vi.mock('../server/services/captureRecovery.service', () => ({
  captureRecoveryService: mocks.captureRecovery,
  extractEnrichedContext: (_req: any, raw: any) => ({ ...(raw && typeof raw === 'object' ? raw : {}), deviceType: 'Desktop' }),
}));
vi.mock('../server/services/email.service', () => ({ emailService: mocks.email }));
vi.mock('../server/services/webhookDispatch.service', () => ({ webhookDispatchService: mocks.webhook }));
vi.mock('../server/services/notification.service', () => ({ notificationService: mocks.notification }));
vi.mock('../server/services/queueReconciliation.service', () => ({ reconcileCampaignQueue: vi.fn() }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: mocks.planGuard }));
vi.mock('../server/services/sender.service', () => ({ senderService: mocks.sender }));
vi.mock('../server/services/newsletterQueue.service', () => ({ newsletterQueueService: mocks.newsletter }));
vi.mock('../server/services/artifact.service', () => ({
  artifactService: {
    getArtifactMapForUser: vi.fn().mockResolvedValue({}),
    resolveMimeAttachmentsForScope: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('../server/services/personalisation.service', () => ({
  personalisationService: { personalise: (_r: any, s: string, b: string) => ({ subject: s, body: b }) },
}));

import townCrierPublicRoutes from '../server/routes/public/townCrier.public.routes';
import { updateGong } from '../server/controllers/townCrier.controller';
import { consentService, hashIp, resolveConsentText, buildConsentFormFields } from '../server/services/consent.service';

const publishableGong = {
  id: 'g1',
  name: 'Weekly Brief',
  slug: 'weekly-brief',
  cadence: 'weekly',
  tags: [],
  doubleOptInEnabled: false,
  welcomeEmailEnabled: false,
  consentText: 'I agree to receive the Weekly Brief. I can unsubscribe at any time.',
};

let server: Server | undefined;

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use('/api/public/town-crier', townCrierPublicRoutes);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server!.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind');
  return `http://127.0.0.1:${address.port}`;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pending.length = 0;
  mocks.apiUser.current = {
    id: 'u1',
    isPublishableKey: true,
    pinnedGong: publishableGong,
  };

  mocks.prisma.blocklist.findMany.mockResolvedValue([]);
  mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue(null);
  mocks.prisma.newsletterRecipient.findFirst.mockResolvedValue(null);
  mocks.prisma.newsletterQueueItem.deleteMany.mockResolvedValue({ count: 0 });
  mocks.prisma.newsletterRecipient.findMany.mockResolvedValue([]);
  mocks.prisma.newsletterRecipient.update.mockResolvedValue({});
  mocks.prisma.newsletterRecipient.upsert.mockImplementation(async ({ create }: any) => ({
    id: 'r1',
    ...create,
  }));
  mocks.prisma.gongSubscription.upsert.mockResolvedValue({});
  mocks.prisma.gong.updateMany.mockResolvedValue({ count: 1 });
  mocks.prisma.gong.findUnique.mockResolvedValue({ id: 'g1', consentText: 'Stored consent wording' });
  mocks.prisma.consentRecord.create.mockImplementation(async ({ data }: any) => ({ id: 'cr1', ...data }));
  mocks.prisma.consentRecord.findMany.mockResolvedValue([]);
  mocks.prisma.consentRecord.count.mockResolvedValue(0);
  mocks.prisma.lead.findUnique.mockResolvedValue(null);
  mocks.prisma.$executeRaw.mockResolvedValue(1);

  mocks.sequence.enrolForGongRecipient.mockResolvedValue({ enrolled: 0, reset: 0 });
  mocks.sequence.cancelPendingForRecipient.mockResolvedValue(0);
  mocks.captureRecovery.markCompletedForSubscription.mockResolvedValue(undefined);
  mocks.webhook.dispatch.mockResolvedValue(undefined);
  mocks.notification.notifyNewSubscriber.mockResolvedValue(undefined);
  mocks.notification.create.mockResolvedValue(undefined);
  mocks.planGuard.assertSubscriberCapacity.mockResolvedValue(undefined);
  mocks.planGuard.isOverMonthlyEmailLimit.mockResolvedValue(false);
  mocks.email.sendEmailNow.mockResolvedValue({ success: true });
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
  vi.restoreAllMocks();
});

describe('S4 — consent audit helpers', () => {
  it('hashes IP addresses and does not keep the plaintext value', () => {
    const digest = hashIp('203.0.113.9');
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toContain('203.0.113.9');
    expect(digest).toBe(hashIp(' 203.0.113.9 '));
    expect(hashIp('')).toBeNull();
  });

  it('resolves the consent wording shown to subscribers', () => {
    expect(resolveConsentText(publishableGong)).toBe(publishableGong.consentText);
    expect(resolveConsentText({ name: 'Dental Digest', consentText: null })).toContain('Dental Digest');
    expect(resolveConsentText(null)).toContain('unsubscribe');
  });

  it('collects phone and form fields while dropping internal or oversized payloads', () => {
    const fields = buildConsentFormFields({
      name: 'Ada Lovelace',
      phone: '+44 20 7946 0958',
      metadata: {
        company: 'Analytical Engines',
        role: 'x'.repeat(900),
        utm_source: 'newsletter',
        _hp: 'bot',
      },
      captureSessionToken: 'secret-token',
      campaignId: 'camp-1',
    });
    expect(fields).toMatchObject({
      name: 'Ada Lovelace',
      phone: '+44 20 7946 0958',
      company: 'Analytical Engines',
      utm_source: 'newsletter',
    });
    expect(fields?.role.length).toBe(500);
    expect(fields).not.toHaveProperty('_hp');
    expect(fields).not.toHaveProperty('captureSessionToken');
    expect(fields).not.toHaveProperty('campaignId');
  });

  it('stores a hashed IP, text shown, source, phone, and form fields in the audit trail', async () => {
    const created = await consentService.recordConsent({
      userId: 'u1',
      gongId: 'g1',
      recipientId: 'r1',
      email: 'ADA@Example.com ',
      phone: '+1 555 0100',
      consentText: 'Custom consent text',
      source: 'publishable_embed',
      formFields: { company: 'Acme' },
      ip: '198.51.100.7',
      userAgent: 'Vitest Agent',
    });
    expect(created.id).toBe('cr1');
    const data = mocks.prisma.consentRecord.create.mock.calls[0][0].data;
    expect(data.email).toBe('ada@example.com');
    expect(data.consentText).toBe('Custom consent text');
    expect(data.source).toBe('publishable_embed');
    expect(data.phone).toBe('+1 555 0100');
    expect(data.formFields).toEqual({ company: 'Acme' });
    expect(data.ipHash).toBe(hashIp('198.51.100.7'));
    expect(JSON.stringify(data)).not.toContain('198.51.100.7');
    expect(data.userAgent).toBe('Vitest Agent');
  });

  it('lists audit records scoped to the user with filters and bounded pagination', async () => {
    mocks.prisma.consentRecord.findMany.mockResolvedValue([{ id: 'cr1', email: 'ada@example.com' }]);
    mocks.prisma.consentRecord.count.mockResolvedValue(1);

    const result = await consentService.listConsentRecords('u1', {
      email: 'ADA@example.com',
      gongId: 'g1',
      limit: 500,
      offset: -5,
    });
    expect(result.records).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.limit).toBe(100);
    expect(result.offset).toBe(0);
    expect(mocks.prisma.consentRecord.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1', email: 'ada@example.com', gongId: 'g1' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      skip: 0,
    });
  });
});

describe('S4 — public consent capture', () => {
  it('records what the subscriber saw and submitted on public subscribe', async () => {
    const base = await startServer();
    const res = await fetch(`${base}/api/public/town-crier/subscribe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer midas_pk_test',
        'x-real-ip': '203.0.113.9',
        'user-agent': 'Mozilla/5.0 Consent Test',
      },
      body: JSON.stringify({
        email: 'ada@example.com',
        name: 'Ada Lovelace',
        phone: '+44 20 7946 0958',
        cadence: 'weekly',
        metadata: { company: 'Analytical Engines', utm_source: 'homepage' },
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.subscriber).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('unsubscribeToken');
    expect(JSON.stringify(body)).not.toContain('confirmationToken');
    expect(mocks.prisma.consentRecord.create).toHaveBeenCalledTimes(1);
    const data = mocks.prisma.consentRecord.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: 'u1',
      gongId: 'g1',
      recipientId: 'r1',
      email: 'ada@example.com',
      phone: '+44 20 7946 0958',
      consentText: publishableGong.consentText,
      source: 'publishable_embed',
      ipHash: hashIp('203.0.113.9'),
      userAgent: 'Mozilla/5.0 Consent Test',
    });
    expect(data.formFields).toMatchObject({
      name: 'Ada Lovelace',
      phone: '+44 20 7946 0958',
      company: 'Analytical Engines',
      utm_source: 'homepage',
    });

    await Promise.all(mocks.pending.splice(0));
    const completed = mocks.webhook.dispatch.mock.calls.find(([input]: any) => input.event === 'magnet.completed')?.[0];
    expect(completed).toMatchObject({
      userId: 'u1',
      event: 'magnet.completed',
      payload: {
        recipientId: 'r1',
        email: 'ada@example.com',
        name: 'Ada Lovelace',
        cadence: 'weekly',
        gongId: 'g1',
        gongSlug: 'weekly-brief',
        source: 'publishable_embed',
        status: 'SUBSCRIBED',
      },
    });
  });

  it('records confirmed double opt-in consent with confirmation source', async () => {
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue({
      id: 'r1',
      userId: 'u1',
      gongId: 'g1',
      email: 'ada@example.com',
      name: 'Ada',
      cadence: 'weekly',
      metadata: { phone: '+1 555 0100', company: 'Acme' },
      gong: { ...publishableGong, consentText: 'Confirm to receive emails.' },
    });
    const base = await startServer();
    const preview = await fetch(`${base}/api/public/town-crier/confirm/tok_123`, {
      headers: { 'x-real-ip': '198.51.100.8', 'user-agent': 'Confirm Browser' },
    });
    expect(preview.status).toBe(200);
    expect(await preview.text()).toContain('<form method="POST">');
    expect(mocks.prisma.newsletterRecipient.update).not.toHaveBeenCalled();
    expect(mocks.prisma.consentRecord.create).not.toHaveBeenCalled();

    const res = await fetch(`${base}/api/public/town-crier/confirm/tok_123`, {
      method: 'POST',
      headers: { 'x-real-ip': '198.51.100.8', 'user-agent': 'Confirm Browser' },
    });
    expect(res.status).toBe(200);
    const data = mocks.prisma.consentRecord.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: 'u1',
      gongId: 'g1',
      recipientId: 'r1',
      email: 'ada@example.com',
      phone: '+1 555 0100',
      consentText: 'Confirm to receive emails.',
      source: 'double_opt_in_confirmed',
      ipHash: hashIp('198.51.100.8'),
    });
    expect(data.formFields).toMatchObject({ phone: '+1 555 0100', company: 'Acme', name: 'Ada' });

    await Promise.all(mocks.pending.splice(0));
    const completed = mocks.webhook.dispatch.mock.calls.find(([input]: any) => input.event === 'magnet.completed')?.[0];
    expect(completed).toMatchObject({
      userId: 'u1',
      event: 'magnet.completed',
      payload: {
        recipientId: 'r1',
        email: 'ada@example.com',
        name: 'Ada',
        cadence: 'weekly',
        gongId: 'g1',
        gongSlug: 'weekly-brief',
        source: 'double_opt_in_confirmed',
        status: 'SUBSCRIBED',
      },
    });
  });

  it('never revives an unsubscribed address from a public subscribe', async () => {
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue({ id: 'r1', tags: [], status: 'UNSUBSCRIBED' });
    const base = await startServer();
    const res = await fetch(`${base}/api/public/town-crier/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer midas_pk_test' },
      body: JSON.stringify({ email: 'ada@example.com' }),
    });
    expect(res.status).toBe(201);
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
    expect(mocks.webhook.dispatch).not.toHaveBeenCalled();
  });

  it('does not downgrade an already subscribed reader when double opt-in is enabled', async () => {
    mocks.apiUser.current = {
      id: 'u1',
      isPublishableKey: true,
      pinnedGong: { ...publishableGong, doubleOptInEnabled: true },
    };
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue({ id: 'r1', tags: [], status: 'SUBSCRIBED' });
    const base = await startServer();
    const res = await fetch(`${base}/api/public/town-crier/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer midas_pk_test' },
      body: JSON.stringify({ email: 'ada@example.com' }),
    });
    expect(res.status).toBe(201);
    const upsertArg = mocks.prisma.newsletterRecipient.upsert.mock.calls[0][0];
    expect(upsertArg.update.status).toBe('SUBSCRIBED');
    expect(upsertArg.update.confirmationToken).toBeUndefined();
    expect(mocks.email.sendEmailNow).not.toHaveBeenCalled();
  });

  it('renders a public unsubscribe confirmation on GET and only unsubscribes on POST', async () => {
    mocks.prisma.newsletterRecipient.findFirst.mockResolvedValue({
      id: 'r1',
      userId: 'u1',
      email: 'ada@example.com',
      status: 'SUBSCRIBED',
      gongId: 'g1',
      unsubscribeToken: 'tok_u',
    });
    const base = await startServer();

    const byId = await fetch(`${base}/api/public/town-crier/recipients/r1/unsubscribe`);
    expect(byId.status).toBe(404);

    const getRes = await fetch(`${base}/api/public/town-crier/recipients/unsubscribe/tok_u`);
    expect(getRes.status).toBe(200);
    expect(await getRes.text()).toContain('<form method="POST">');
    expect(mocks.prisma.newsletterRecipient.update).not.toHaveBeenCalled();

    const postRes = await fetch(`${base}/api/public/town-crier/recipients/unsubscribe/tok_u`, { method: 'POST' });
    expect(postRes.status).toBe(200);
    expect(mocks.prisma.newsletterRecipient.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { status: 'UNSUBSCRIBED' },
    });
  });

  it('records consent when a cart recovery completes', async () => {
    mocks.captureRecovery.completeRecoveryByToken.mockResolvedValue({
      completed: true,
      needsConfirmation: false,
      session: {
        userId: 'u1',
        partialData: { name: 'Ada', phone: '+1 555 0100', company: 'Acme' },
      },
      gong: { id: 'g1', name: 'Weekly Brief', consentText: 'Recovery form consent text', welcomeEmailEnabled: false },
      recipient: { id: 'r1', email: 'ada@example.com', name: 'Ada', cadence: 'weekly' },
    });
    const base = await startServer();
    const res = await fetch(`${base}/api/public/town-crier/recover/resume_123/complete`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '192.0.2.44, 10.0.0.1',
        'user-agent': 'Recovery Browser',
      },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const data = mocks.prisma.consentRecord.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      userId: 'u1',
      gongId: 'g1',
      recipientId: 'r1',
      email: 'ada@example.com',
      phone: '+1 555 0100',
      consentText: 'Recovery form consent text',
      source: 'cart_recovery',
      ipHash: hashIp('192.0.2.44'),
    });
    expect(data.formFields).toMatchObject({ name: 'Ada', phone: '+1 555 0100', company: 'Acme' });

    await Promise.all(mocks.pending.splice(0));
    const completed = mocks.webhook.dispatch.mock.calls.find(([input]: any) => input.event === 'magnet.completed')?.[0];
    expect(completed).toMatchObject({
      userId: 'u1',
      event: 'magnet.completed',
      payload: {
        recipientId: 'r1',
        email: 'ada@example.com',
        name: 'Ada',
        cadence: 'weekly',
        gongId: 'g1',
        gongSlug: null,
        source: 'cart_recovery',
      },
    });
  });

  it('accepts consentText when updating a Gong channel', async () => {
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const next = vi.fn();
    await updateGong(
      {
        user: { id: 'u1' },
        params: { id: 'g1' },
        body: { consentText: 'Stored consent wording' },
      } as any,
      { status, json } as any,
      next
    );
    expect(next).not.toHaveBeenCalled();
    expect(mocks.prisma.gong.updateMany).toHaveBeenCalledWith({
      where: { id: 'g1', userId: 'u1' },
      data: { consentText: 'Stored consent wording' },
    });
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
});
