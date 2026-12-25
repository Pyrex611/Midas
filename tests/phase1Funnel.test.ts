import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    productEvent: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    user: { count: vi.fn() },
  },
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/config/logger', () => ({ logger: m.logger }));

import { getActivationFunnel } from '../server/controllers/admin.controller';
import { trackEvent, trackFirstEvent } from '../server/lib/track';

const res = () => {
  const r: any = { statusCode: 200 };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  return r;
};
const req = (query: any = {}) => ({ query, params: {}, user: { id: 'admin1' } }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.productEvent.create.mockResolvedValue({ id: 'ev1' });
});

describe('product funnel events (ADR-11 / A7)', () => {
  it('counts distinct users per event and computes activation rate from own data', async () => {
    m.prisma.productEvent.findMany.mockResolvedValue([
      { userId: 'u1', event: 'signup_completed' },
      { userId: 'u2', event: 'signup_completed' },
      { userId: 'u3', event: 'signup_completed' },
      { userId: 'u4', event: 'signup_completed' },
      // u1 reaches first email (multiple events deduped)
      { userId: 'u1', event: 'campaign_created' },
      { userId: 'u1', event: 'leads_added' },
      { userId: 'u1', event: 'leads_added' },
      { userId: 'u1', event: 'mailbox_connected' },
      { userId: 'u1', event: 'first_email_sent' },
      // u2 only creates a campaign and adds leads
      { userId: 'u2', event: 'campaign_created' },
      { userId: 'u2', event: 'leads_added' },
      // u4 upgrades without sending
      { userId: 'u4', event: 'plan_upgraded' },
    ]);
    m.prisma.user.count.mockResolvedValue(10);

    const r = res();
    await getActivationFunnel(req({ days: '7' }), r, vi.fn() as any);

    expect(r.statusCode).toBe(200);
    expect(r.body.days).toBe(7);
    expect(r.body.signupUsers).toBe(4);
    expect(r.body.firstEmailUsers).toBe(1);
    expect(r.body.activationRate).toBe(25);
    expect(r.body.trackedUsers).toBe(4);

    const byEvent = Object.fromEntries(r.body.steps.map((s: any) => [s.event, s]));
    expect(byEvent.signup_completed.users).toBe(4);
    expect(byEvent.campaign_created.users).toBe(2);
    expect(byEvent.leads_added.users).toBe(2);
    expect(byEvent.mailbox_connected.users).toBe(1);
    expect(byEvent.first_email_sent.users).toBe(1);
    expect(byEvent.first_email_sent.percentOfSignups).toBe(25);
    expect(byEvent.first_reply_received.users).toBe(0);
    expect(byEvent.plan_upgraded.users).toBe(1);
    expect(byEvent.plan_upgraded.percentOfPrevious).toBe(0);
    expect(r.body.steps.map((s: any) => s.label)).toContain('Connected a mailbox');

    // Window query uses the requested number of days.
    const where = m.prisma.productEvent.findMany.mock.calls[0][0].where;
    const windowDays = Math.round((Date.now() - where.createdAt.gte.getTime()) / (24 * 60 * 60 * 1000));
    expect(windowDays).toBe(7);
  });

  it('falls back to new user accounts when no signup events are recorded yet', async () => {
    m.prisma.productEvent.findMany.mockResolvedValue([
      { userId: 'u1', event: 'first_email_sent' },
    ]);
    m.prisma.user.count.mockResolvedValue(8);

    const r = res();
    await getActivationFunnel(req(), r, vi.fn() as any);
    expect(r.body.days).toBe(30);
    expect(r.body.signupUsers).toBe(0);
    expect(r.body.newUsers).toBe(8);
    expect(r.body.activationRate).toBe(12.5);
  });

  it('clamps invalid day ranges', async () => {
    m.prisma.productEvent.findMany.mockResolvedValue([]);
    m.prisma.user.count.mockResolvedValue(0);
    const r = res();
    await getActivationFunnel(req({ days: '9999' }), r, vi.fn() as any);
    expect(r.body.days).toBe(365);
    expect(r.body.activationRate).toBe(0);
  });

  it('records events best-effort and never throws into the caller', async () => {
    await trackEvent({ userId: 'u1', event: 'campaign_created', source: 'dashboard', properties: { campaignId: 'c1' } });
    expect(m.prisma.productEvent.create).toHaveBeenCalledWith({
      data: { userId: 'u1', event: 'campaign_created', source: 'dashboard', properties: { campaignId: 'c1' } },
    });

    m.prisma.productEvent.create.mockRejectedValueOnce(new Error('db down'));
    await expect(trackEvent({ userId: 'u1', event: 'leads_added' })).resolves.toBeUndefined();
    expect(m.logger.warn).toHaveBeenCalled();
  });

  it('trackFirstEvent only records once per user and event', async () => {
    m.prisma.productEvent.findFirst.mockResolvedValueOnce({ id: 'existing' });
    await trackFirstEvent({ userId: 'u1', event: 'first_email_sent' });
    expect(m.prisma.productEvent.create).not.toHaveBeenCalled();

    m.prisma.productEvent.findFirst.mockResolvedValueOnce(null);
    await trackFirstEvent({ userId: 'u1', event: 'first_email_sent', source: 'email_queue' });
    expect(m.prisma.productEvent.create).toHaveBeenCalledWith({
      data: { userId: 'u1', event: 'first_email_sent', source: 'email_queue' },
    });
  });
});
