import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import crypto from 'crypto';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    processedWebhookEvent: {
      create: vi.fn(),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    subscription: { upsert: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    domain: { findUnique: vi.fn().mockResolvedValue(null) },
    outboundEmail: { findUnique: vi.fn().mockResolvedValue(null) },
    newsletterRecipient: { upsert: vi.fn() },
    gongSubscription: { upsert: vi.fn() },
    referralProfile: { findUnique: vi.fn() },
    referralConversion: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    partnerPayoutLedger: { create: vi.fn(), updateMany: vi.fn() },
    productEvent: { create: vi.fn().mockResolvedValue({}) },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import webhookRoutes from '../server/routes/webhooks.routes';
import { DodoService } from '../server/services/billing/dodo.service';
import { webhooksService } from '../server/services/webhooks.service';

const DODO_SECRET_BYTES = Buffer.from('super-secret-dodo-key-32-bytes!!');
const DODO_SECRET = `whsec_${DODO_SECRET_BYTES.toString('base64')}`;

function signDodo(body: string, id: string, ts: string) {
  const sig = crypto
    .createHmac('sha256', DODO_SECRET_BYTES)
    .update(`${id}.${ts}.${body}`)
    .digest('base64');
  return {
    'content-type': 'application/json',
    'webhook-id': id,
    'webhook-timestamp': ts,
    'webhook-signature': `v1,${sig}`,
  };
}

function mailgunBody(ts: string, token = 'randomtoken') {
  const signature = crypto.createHmac('sha256', 'mg-global-key').update(ts + token).digest('hex');
  return JSON.stringify({
    signature: { timestamp: ts, token, signature },
    'event-data': { event: 'delivered', 'user-variables': { outbound_email_id: 'outbound_1' } },
  });
}

describe('P0-5 webhook trust and billing', () => {
  let server: Server | undefined;
  let baseUrl = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
    app.use('/api/webhooks', webhookRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.processedWebhookEvent.create.mockResolvedValue({});
    mocks.prismaMock.processedWebhookEvent.deleteMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not grant a paid plan for an unknown Dodo product', async () => {
    vi.stubEnv('DODO_PRODUCT_CHIEF_MONTHLY', 'prod_chief_monthly');
    vi.stubEnv('DODO_PRODUCT_SYNDICATE_MONTHLY', 'prod_syndicate_monthly');

    const dodo = new DodoService();
    await dodo.processWebhook({
      type: 'subscription.active',
      data: { metadata: { userId: 'u1' }, product_id: 'prod_someone_elses_product' },
    });

    expect(mocks.prismaMock.subscription.upsert).not.toHaveBeenCalled();
  });

  it('still grants a configured Dodo product plan', async () => {
    vi.stubEnv('DODO_PRODUCT_CHIEF_MONTHLY', 'prod_chief_monthly');
    vi.stubEnv('DODO_PRODUCT_SYNDICATE_MONTHLY', 'prod_syndicate_monthly');

    const dodo = new DodoService();
    await dodo.processWebhook({
      type: 'subscription.active',
      data: { metadata: { userId: 'u1' }, product_id: 'prod_chief_monthly' },
    });

    expect(mocks.prismaMock.subscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ plan: 'CHIEF', status: 'ACTIVE' }) })
    );
  });

  it('returns 5xx when Dodo processing fails and releases the event claim for retry', async () => {
    vi.stubEnv('DODO_PAYMENTS_WEBHOOK_SECRET', DODO_SECRET);
    vi.stubEnv('DODO_PRODUCT_CHIEF_MONTHLY', 'prod_chief_monthly');
    mocks.prismaMock.subscription.upsert.mockRejectedValue(new Error('database unavailable'));

    const body = JSON.stringify({
      type: 'subscription.active',
      data: { metadata: { userId: 'u1' }, product_id: 'prod_chief_monthly' },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await fetch(`${baseUrl}/api/webhooks/dodo`, {
      method: 'POST',
      headers: signDodo(body, 'msg_fail', ts),
      body,
    });

    expect(res.status).toBe(500);
    expect(mocks.prismaMock.processedWebhookEvent.deleteMany).toHaveBeenCalledWith({
      where: { provider: 'dodo', eventId: 'msg_fail' },
    });
  });

  it('acks a replayed Dodo event without processing it again', async () => {
    vi.stubEnv('DODO_PAYMENTS_WEBHOOK_SECRET', DODO_SECRET);
    vi.stubEnv('DODO_PRODUCT_CHIEF_MONTHLY', 'prod_chief_monthly');
    mocks.prismaMock.processedWebhookEvent.create.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    );

    const body = JSON.stringify({
      type: 'subscription.active',
      data: { metadata: { userId: 'u1' }, product_id: 'prod_chief_monthly' },
    });
    const ts = String(Math.floor(Date.now() / 1000));
    const res = await fetch(`${baseUrl}/api/webhooks/dodo`, {
      method: 'POST',
      headers: signDodo(body, 'msg_dup', ts),
      body,
    });

    expect(res.status).toBe(200);
    expect(mocks.prismaMock.subscription.upsert).not.toHaveBeenCalled();
  });

  it('rejects stale Mailgun signatures and ignores replayed event signatures', async () => {
    vi.stubEnv('MAILGUN_WEBHOOK_KEY', 'mg-global-key');
    const now = Math.floor(Date.now() / 1000);

    const staleRes = await fetch(`${baseUrl}/api/webhooks/mailgun`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: mailgunBody(String(now - 16 * 60)),
    });
    expect(staleRes.status).toBe(403);
    expect(mocks.prismaMock.processedWebhookEvent.create).not.toHaveBeenCalled();

    const processSpy = vi.spyOn(webhooksService, 'processDeliverabilityEvent').mockResolvedValue(undefined);
    const freshBody = mailgunBody(String(now));
    const first = await fetch(`${baseUrl}/api/webhooks/mailgun`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: freshBody,
    });
    expect(first.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(processSpy).toHaveBeenCalledTimes(1);

    mocks.prismaMock.processedWebhookEvent.create.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
    );
    const replay = await fetch(`${baseUrl}/api/webhooks/mailgun`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: freshBody,
    });
    expect(replay.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(processSpy).toHaveBeenCalledTimes(1);
  });
});
