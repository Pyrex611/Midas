import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const mocks = vi.hoisted(() => {
  const prisma: any = {
    webhookSubscription: { findMany: vi.fn(), count: vi.fn(), create: vi.fn(), deleteMany: vi.fn(), findFirst: vi.fn() },
    webhookDelivery: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    blocklist: { findMany: vi.fn() },
    newsletterRecipient: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    gongSubscription: { updateMany: vi.fn() },
    captureSession: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    sequenceDelivery: { findUnique: vi.fn() },
    newsletterQueueItem: { findUnique: vi.fn(), deleteMany: vi.fn() },
    outboundEmail: { findUnique: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
    domain: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    lead: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    draft: { update: vi.fn() },
    pendingEmail: { deleteMany: vi.fn() },
  };
  return { prisma, webhook: { dispatch: vi.fn(), deliverToSubscription: vi.fn() } };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/webhookDispatch.service', () => ({ webhookDispatchService: mocks.webhook }));
vi.mock('../server/lib/ssrfGuard', () => ({ assertSafePublicUrl: async (url: string) => new URL(url) }));
vi.mock('../server/services/email.service', () => ({ emailService: { sendEmailNow: vi.fn() } }));
vi.mock('../server/services/personalisation.service', () => ({
  personalisationService: { personalise: (_r: any, s: string, b: string) => ({ subject: s, body: b }) },
}));
vi.mock('../server/services/sender.service', () => ({ senderService: { ensureSenderDailyReset: vi.fn() } }));
vi.mock('../server/services/artifact.service', () => ({ artifactService: {} }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: {} }));
vi.mock('../server/services/sequence.service', () => ({
  sequenceService: { enrolForGongRecipient: vi.fn(), cancelPendingForRecipient: vi.fn(), cancelPendingForGong: vi.fn() },
}));
vi.mock('../server/services/sequenceAgent.service', () => ({
  sequenceAgentService: { processInboundTransition: vi.fn() },
}));
vi.mock('../server/services/notification.service', () => ({
  notificationService: { create: vi.fn() },
}));

import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_NAMES,
  WEBHOOK_SIGNATURE_HEADER,
  buildWebhookExampleEnvelope,
} from '../server/registry';
import {
  WEBHOOK_EVENTS as CLIENT_WEBHOOK_EVENTS,
  buildWebhookExampleEnvelope as buildClientWebhookExampleEnvelope,
} from '../src/generated/events';
import { seoRendererService } from '../server/services/seoRenderer.service';
import { createSubscription } from '../server/controllers/webhookSubscription.controller';
import { captureRecoveryService } from '../server/services/captureRecovery.service';
import { WebhooksService } from '../server/services/webhooks.service';
import { transactionalService } from '../server/services/transactional.service';

const root = path.resolve(__dirname, '..');

const mockResponse = () => {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  return { res: { status, json } as any, status, json };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.webhook.dispatch.mockResolvedValue(undefined);
  mocks.prisma.webhookSubscription.count.mockResolvedValue(0);
  mocks.prisma.webhookSubscription.create.mockImplementation(async ({ data }: any) => ({ id: 'sub1', ...data }));
  mocks.prisma.blocklist.findMany.mockResolvedValue([]);
  mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue(null);
  mocks.prisma.captureSession.findUnique.mockResolvedValue(null);
  mocks.prisma.outboundEmail.updateMany.mockResolvedValue({ count: 1 });
});

describe('S5 — webhook event catalogue', () => {
  it('lists required catalogue events with unique names and example payloads', () => {
    expect(WEBHOOK_SIGNATURE_HEADER).toBe('X-Midas-Signature');
    expect(new Set(WEBHOOK_EVENT_NAMES).size).toBe(WEBHOOK_EVENT_NAMES.length);
    expect(WEBHOOK_EVENT_NAMES).toEqual(
      expect.arrayContaining([
        'magnet.captured',
        'magnet.completed',
        'email.delivered',
        'lead.replied',
        'gong.subscribed',
        'gong.unsubscribed',
        'gong.abandoned',
      ])
    );
    for (const event of WEBHOOK_EVENTS) {
      expect(event.name).toMatch(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/);
      expect(event.description.length).toBeGreaterThan(10);
      expect(Object.keys(event.example).length).toBeGreaterThan(0);
      const envelope = buildWebhookExampleEnvelope(event.name);
      expect(envelope).toMatchObject({ event: event.name, timestamp: expect.any(Number), data: event.example });
      expect(envelope?.id).toMatch(/^evt_\d+_[a-f0-9]{8}$/);
    }
  });

  it('keeps the generated client module, generated docs and public docs in sync', () => {
    expect(CLIENT_WEBHOOK_EVENTS.map((event) => event.name)).toEqual(WEBHOOK_EVENT_NAMES);
    for (const event of WEBHOOK_EVENTS) {
      expect(buildClientWebhookExampleEnvelope(event.name)).toEqual(buildWebhookExampleEnvelope(event.name));
    }

    const eventsDoc = fs.readFileSync(path.join(root, 'docs', 'EVENTS.md'), 'utf8');
    const registryDoc = fs.readFileSync(path.join(root, 'docs', 'REGISTRY.md'), 'utf8');
    const docsMarkdown = seoRendererService.buildDocsMarkdown('https://midas.example.test');
    expect(registryDoc).toContain('## Webhook events');
    for (const event of WEBHOOK_EVENTS) {
      expect(eventsDoc).toContain(`\`${event.name}\``);
      expect(eventsDoc).toContain(`"event": "${event.name}"`);
      expect(registryDoc).toContain(`\`${event.name}\``);
      expect(docsMarkdown).toContain(event.name);
    }
    expect(docsMarkdown).toContain('"event": "magnet.captured"');
    expect(docsMarkdown).toContain('X-Midas-Signature');
  });
});

describe('S5 — webhook subscription validation', () => {
  it('accepts catalogue events, de-duplicates them and defaults empty selections to wildcard', async () => {
    const { res, status } = mockResponse();
    await createSubscription(
      {
        user: { id: 'u1' },
        body: { targetUrl: 'https://hooks.example.com/midas', events: ['magnet.completed', 'lead.replied', 'lead.replied'] },
      } as any,
      res
    );
    expect(status).toHaveBeenCalledWith(201);
    expect(mocks.prisma.webhookSubscription.create.mock.calls[0][0].data.events).toEqual(['magnet.completed', 'lead.replied']);

    const wildcard = mockResponse();
    await createSubscription(
      {
        user: { id: 'u1' },
        body: { targetUrl: 'https://hooks.example.com/midas', events: ['*', 'lead.replied'] },
      } as any,
      wildcard.res
    );
    expect(mocks.prisma.webhookSubscription.create.mock.calls[1][0].data.events).toEqual(['*']);

    const empty = mockResponse();
    await createSubscription(
      { user: { id: 'u1' }, body: { targetUrl: 'https://hooks.example.com/midas', events: ['  '] } } as any,
      empty.res
    );
    expect(mocks.prisma.webhookSubscription.create.mock.calls[2][0].data.events).toEqual(['*']);
  });

  it('rejects unknown events with a catalogue hint', async () => {
    const { res, status, json } = mockResponse();
    await createSubscription(
      {
        user: { id: 'u1' },
        body: { targetUrl: 'https://hooks.example.com/midas', events: ['magnet.completed', 'not.a.real.event'] },
      } as any,
      res
    );
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({ error: expect.stringContaining('Unknown webhook event(s): not.a.real.event') });
    expect(mocks.prisma.webhookSubscription.create).not.toHaveBeenCalled();
  });
});

describe('S5 — event dispatch payloads', () => {
  it('dispatches magnet.captured with the saved capture session and partial data', async () => {
    mocks.prisma.captureSession.upsert.mockImplementation(async ({ create }: any) => ({
      id: 'cap1',
      status: 'INCOMPLETE',
      ...create,
    }));

    const result = await captureRecoveryService.capturePartial({
      userId: 'u1',
      gongId: 'g1',
      clientToken: 'client-token',
      email: 'ALEX@Example.com',
      partialData: { name: 'Alex', utm_source: 'newsletter' },
    });

    expect(result).toMatchObject({ status: 'INCOMPLETE', sessionId: 'cap1', clientToken: 'client-token' });
    expect(mocks.webhook.dispatch).toHaveBeenCalledWith({
      userId: 'u1',
      event: 'magnet.captured',
      payload: expect.objectContaining({
        captureSessionId: 'cap1',
        email: 'alex@example.com',
        gongId: 'g1',
        status: 'INCOMPLETE',
        partialData: { name: 'Alex', utm_source: 'newsletter' },
        capturedAt: expect.any(String),
      }),
    });
  });

  it('dispatches email.delivered for sequence deliveries', async () => {
    mocks.prisma.sequenceDelivery.findUnique.mockResolvedValue({
      id: 'd1',
      userId: 'u1',
      recipientId: 'r1',
      stepId: 's1',
      subscriptionId: 'sub1',
    });
    const svc = new WebhooksService();
    await svc.processDeliverabilityEvent({
      'event-data': {
        event: 'delivered',
        recipient: 'Ada@Example.com',
        timestamp: 1768478400,
        'user-variables': { outbound_email_id: 'tc_seq_d1' },
      },
    });

    expect(mocks.prisma.sequenceDelivery.findUnique).toHaveBeenCalledWith({
      where: { id: 'd1' },
      select: { id: true, userId: true, recipientId: true, stepId: true, subscriptionId: true },
    });
    expect(mocks.webhook.dispatch).toHaveBeenCalledWith({
      userId: 'u1',
      event: 'email.delivered',
      payload: {
        outboundEmailId: 'tc_seq_d1',
        recipient: 'ada@example.com',
        deliveredAt: new Date(1768478400 * 1000).toISOString(),
        messageType: 'sequence',
        recipientId: 'r1',
        sequenceDeliveryId: 'd1',
        stepId: 's1',
        subscriptionId: 'sub1',
      },
    });
  });

  it('routes Mailgun and Resend events for transactional messages to the transactional status handler', async () => {
    const spy = vi.spyOn(transactionalService, 'handleProviderDeliveryEvent').mockResolvedValue(true);
    const svc = new WebhooksService();

    await svc.processDeliverabilityEvent({
      'event-data': {
        event: 'delivered',
        recipient: 'Alex@Example.com',
        timestamp: 1768478400,
        'user-variables': { outbound_email_id: 'txm_1' },
        message: { headers: { 'message-id': '<mg-1@mail.test>' } },
      },
    });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'mailgun', event: 'delivered', outboundId: 'txm_1', messageId: '<mg-1@mail.test>', recipient: 'alex@example.com' })
    );
    expect(mocks.prisma.outboundEmail.findUnique).not.toHaveBeenCalled();

    spy.mockClear();
    await svc.processResendWebhook({
      type: 'email.delivered',
      created_at: '2027-01-01T00:00:00.000Z',
      data: { email_id: 're_1', to: ['Alex@Example.com'], tags: [{ name: 'outbound_email_id', value: 'txm_2' }] },
    });
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'resend', event: 'delivered', outboundId: 'txm_2', messageId: 're_1', recipient: 'alex@example.com' })
    );
    spy.mockRestore();
  });

  it('dispatches email.delivered for cold outreach messages after recording deliveredAt', async () => {
    mocks.prisma.outboundEmail.findUnique.mockResolvedValue({
      userId: 'u1',
      leadId: 'l1',
      campaignId: 'c1',
      toAddress: 'lead@acme.com',
    });
    const svc = new WebhooksService();
    await svc.processDeliverabilityEvent({
      'event-data': {
        event: 'delivered',
        recipient: 'Lead@Acme.com',
        timestamp: 1768478405,
        'user-variables': { outbound_email_id: 'oe1' },
      },
    });

    expect(mocks.prisma.outboundEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'oe1', deliveredAt: null },
      data: { deliveredAt: new Date(1768478405 * 1000) },
    });
    expect(mocks.webhook.dispatch).toHaveBeenCalledWith({
      userId: 'u1',
      event: 'email.delivered',
      payload: {
        outboundEmailId: 'oe1',
        recipient: 'lead@acme.com',
        deliveredAt: new Date(1768478405 * 1000).toISOString(),
        messageType: 'outbound',
        leadId: 'l1',
        campaignId: 'c1',
      },
    });
  });
});
