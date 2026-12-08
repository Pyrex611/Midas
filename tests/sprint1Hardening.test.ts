import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn() },
    subscription: {
      upsert: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    domain: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    outboundEmail: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    newsletterQueueItem: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({}),
      count: vi.fn(),
    },
    newsletterRecipient: {
      findUnique: vi.fn().mockResolvedValue({ id: 'rec_123' }),
      update: vi.fn().mockResolvedValue({ id: 'rec_123' }),
      updateMany: vi.fn().mockResolvedValue({}),
      findMany: vi.fn(),
    },
    gongSubscription: {
      updateMany: vi.fn().mockResolvedValue({}),
    },
    captureSession: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    lead: {
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn(),
    },
    pendingEmail: { deleteMany: vi.fn().mockResolvedValue({}) },
    leadActivityEvent: { create: vi.fn().mockResolvedValue({}) },
    draft: { update: vi.fn().mockResolvedValue({}) },
  },
  processInboundTransitionMock: vi.fn().mockResolvedValue(undefined),
  notificationCreateMock: vi.fn().mockResolvedValue(null),
  webhookDispatchMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));
vi.mock('../server/services/sequenceAgent.service', () => ({
  sequenceAgentService: { processInboundTransition: mocks.processInboundTransitionMock },
}));
vi.mock('../server/services/notification.service', () => ({
  notificationService: { create: mocks.notificationCreateMock },
}));
vi.mock('../server/services/webhookDispatch.service', () => ({
  webhookDispatchService: { dispatch: mocks.webhookDispatchMock },
}));

import { WebhooksService } from '../server/services/webhooks.service';
import { PlanGuardService } from '../server/services/billing/planGuard.service';
import { createMidasProxyHandlers } from '../packages/client/src/next';

describe('Sprint 1 Hardening: Non-Broadcast tc_* Bounces & Multi-Hop Inbound', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.newsletterRecipient.findUnique.mockResolvedValue({ id: 'rec_123' });
    mocks.prismaMock.newsletterRecipient.updateMany.mockResolvedValue({});
    mocks.prismaMock.gongSubscription.updateMany.mockResolvedValue({});
    mocks.prismaMock.newsletterQueueItem.deleteMany.mockResolvedValue({});
    mocks.prismaMock.domain.update.mockResolvedValue({});
    mocks.processInboundTransitionMock.mockResolvedValue(undefined);
    mocks.notificationCreateMock.mockResolvedValue(null);
    mocks.webhookDispatchMock.mockResolvedValue(undefined);
  });

  it('suppresses recipient and updates domain health on tc_welcome_ bounce', async () => {
    mocks.prismaMock.domain.findUnique.mockResolvedValue({
      id: 'dom_1',
      userId: '00000000-0000-0000-0000-000000000001',
      domainName: 'news.acme.com',
      status: 'active',
      bounceCount: 0,
    });
    mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
    mocks.prismaMock.newsletterQueueItem.count.mockResolvedValue(10);

    const svc = new WebhooksService();
    await svc.processDeliverabilityEvent({
      'event-data': {
        event: 'bounced',
        recipient: 'bad@acme.com',
        'user-variables': {
          outbound_email_id: 'tc_welcome_rec_123',
          domain_id: 'dom_1',
        },
      },
    });

    expect(mocks.prismaMock.newsletterRecipient.updateMany).toHaveBeenCalledWith({
      where: { id: 'rec_123' },
      data: { status: 'BOUNCED' },
    });
    expect(mocks.prismaMock.gongSubscription.updateMany).toHaveBeenCalledWith({
      where: { recipientId: 'rec_123' },
      data: { status: 'UNSUBSCRIBED' },
    });
    expect(mocks.prismaMock.domain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'dom_1' },
        data: expect.objectContaining({
          bounceCount: 1,
          status: 'paused_health_risk',
        }),
      })
    );
  });

  it('matches multi-hop References headers and avoids firing lead.replied on OUT_OF_OFFICE', async () => {
    mocks.prismaMock.outboundEmail.findFirst.mockResolvedValue({
      id: 'oe_orig_1',
      leadId: 'lead_9',
      campaignId: 'camp_9',
      userId: '00000000-0000-0000-0000-000000000001',
      domainId: 'dom_1',
      senderId: 'sender_1',
      draftId: 'draft_1',
    });
    mocks.prismaMock.outboundEmail.create.mockResolvedValue({
      id: 'oe_in_1',
      sentAt: new Date(),
    });
    mocks.prismaMock.outboundEmail.findUnique.mockResolvedValue({
      intent: 'OUT_OF_OFFICE',
    });
    mocks.prismaMock.lead.findUnique.mockResolvedValue({
      id: 'lead_9',
      name: 'Taylor',
      email: 'taylor@acme.com',
    });

    const svc = new WebhooksService();
    await svc.processInboundEmail({
      'Message-Id': '<reply-3@acme.com>',
      References: '<msg-1@midas.io> <msg-2@midas.io>',
      from: 'taylor@acme.com',
      to: 'alex@outreach.io',
      subject: 'Auto: Out of Office',
      'stripped-text': 'I am out of office until next Monday.',
    });

    expect(mocks.prismaMock.outboundEmail.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isIncoming: false,
          messageId: {
            in: expect.arrayContaining(['msg-1@midas.io', 'msg-2@midas.io', '<msg-1@midas.io>', '<msg-2@midas.io>']),
          },
        },
      })
    );
    expect(mocks.processInboundTransitionMock).toHaveBeenCalledTimes(1);
    expect(mocks.webhookDispatchMock).not.toHaveBeenCalled();
  });
});

describe('Sprint 1 Hardening: PlanGuard Atomic Upsert & Next.js Proxy GET/POST', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('initializes Subscription atomically via upsert', async () => {
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });

    const guard = new PlanGuardService();
    const res = await guard.getOrInitSubscription('00000000-0000-0000-0000-000000000099');

    expect(mocks.prismaMock.subscription.upsert).toHaveBeenCalledTimes(1);
    expect(res.config.tier).toBe('SCOUT');
  });

  it('proxies GET config and POST capture-partial via @midas-aem/client/next without exposing API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ slug: 'weekly-alpha', themeMode: 'match-host' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { GET, POST } = createMidasProxyHandlers({
      apiKey: 'midas_live_secret_123',
      baseUrl: 'https://midas.pyrexxai.com',
      defaultGongId: 'weekly-alpha',
    });

    const getRes = await GET(new Request('https://myapp.com/api/midas/subscribe?action=config'));
    expect(getRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://midas.pyrexxai.com/api/public/town-crier/gongs/weekly-alpha/config',
      { headers: { Authorization: 'Bearer midas_live_secret_123' } }
    );

    const postRes = await POST(
      new Request('https://myapp.com/api/midas/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          _action: 'capture-partial',
          email: 'lead@acme.com',
          clientToken: 'cs_123',
        }),
      })
    );
    expect(postRes.status).toBe(200);
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://midas.pyrexxai.com/api/public/town-crier/capture-partial',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer midas_live_secret_123' }),
      })
    );
  });
});