import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    pendingEmail: { findFirst: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
    lead: { findFirst: vi.fn(), update: vi.fn() },
    campaign: { findUnique: vi.fn() },
    userSettings: { findUnique: vi.fn() },
    outboundEmail: { create: vi.fn(), update: vi.fn() },
    sender: { update: vi.fn() },
    draft: { update: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    $queryRaw: vi.fn(),
  },
  cronLock: { acquireCronLock: vi.fn(), releaseCronLock: vi.fn() },
  email: { sendEmailNow: vi.fn() },
  sender: { ensureSenderDailyReset: vi.fn() },
  artifacts: { getArtifactMapForUser: vi.fn() },
  planGuard: { isOverMonthlyEmailLimit: vi.fn(), recordEmailSent: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/lib/cronLock', () => m.cronLock);
vi.mock('../server/services/email.service', () => ({ emailService: m.email }));
vi.mock('../server/services/sender.service', () => ({ senderService: m.sender }));
vi.mock('../server/services/artifact.service', () => ({ artifactService: m.artifacts }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: m.planGuard }));

import { sendLeadEmail, sendScheduledEmailNow } from '../server/controllers/campaign/campaign.leads.controller';

const sender = {
  id: 'sender_1',
  domainId: 'dom_1',
  localPart: 'alex',
  displayName: 'Alex',
  status: 'active',
  sentCountToday: 0,
  dailyLimit: 30,
  domain: { id: 'dom_1', domainName: 'a.io', status: 'active', espProvider: 'smtp' },
};

function mockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = vi.fn((c: number) => { res.statusCode = c; return res; });
  res.json = vi.fn((b: any) => { res.body = b; return res; });
  return res;
}

const req = (campaignId: string, extra: Record<string, string> = {}) =>
  ({ params: { campaignId, ...extra }, campaign: { userId: 'u1' }, user: { id: 'u1' } } as any);

describe('direct send atomic claims', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.cronLock.acquireCronLock.mockResolvedValue(true);
    m.cronLock.releaseCronLock.mockResolvedValue(undefined);
    m.prisma.userSettings.findUnique.mockResolvedValue({ physicalAddress: '100 Market St, San Francisco, CA' });
    m.prisma.$queryRaw.mockResolvedValue([{ id: 'sender_1' }]);
    m.sender.ensureSenderDailyReset.mockResolvedValue(sender);
    m.prisma.outboundEmail.create.mockResolvedValue({ id: 'oe_1' });
    m.prisma.sender.update.mockResolvedValue({});
    m.email.sendEmailNow.mockResolvedValue({ success: true, messageId: 'm1' });
    m.planGuard.isOverMonthlyEmailLimit.mockResolvedValue(false);
  });

  it('rejects a second concurrent send-now click on the same pending row', async () => {
    m.prisma.pendingEmail.findFirst.mockResolvedValue({
      id: 'pe_1', campaignId: 'c1', leadId: 'l1', draftId: 'd1', subject: 'Hi', body: 'Hello', inReplyTo: null,
      lead: { id: 'l1', email: 'lead@example.com', status: 'NEW', unsubscribeToken: 'tok' },
      campaign: { id: 'c1', senderName: 'Team', reference: null, senderLinks: [{ sender }] },
    });
    m.prisma.pendingEmail.updateMany.mockResolvedValue({ count: 0 });

    const res = mockRes();
    await sendScheduledEmailNow(req('c1', { pendingId: 'pe_1' }), res);

    expect(res.statusCode).toBe(409);
    expect(m.prisma.pendingEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'pe_1', campaignId: 'c1', status: 'PENDING' },
      data: { status: 'PROCESSING', idempotencyKey: 'pe_1' },
    });
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
  });

  it('claims the row, dispatches once and deletes it', async () => {
    m.prisma.pendingEmail.findFirst.mockResolvedValue({
      id: 'pe_1', campaignId: 'c1', leadId: 'l1', draftId: 'd1', subject: 'Hi', body: 'Hello', inReplyTo: null,
      lead: { id: 'l1', email: 'lead@example.com', status: 'NEW', unsubscribeToken: 'tok' },
      campaign: { id: 'c1', senderName: 'Team', reference: null, senderLinks: [{ sender }] },
    });
    m.prisma.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
    m.prisma.outboundEmail.update.mockResolvedValue({});
    m.prisma.lead.update.mockResolvedValue({});
    m.prisma.leadActivityEvent.create.mockResolvedValue({});
    m.prisma.draft.update.mockResolvedValue({});
    m.prisma.pendingEmail.delete.mockResolvedValue({});

    const res = mockRes();
    await sendScheduledEmailNow(req('c1', { pendingId: 'pe_1' }), res);

    expect(res.statusCode).toBe(200);
    expect(m.email.sendEmailNow).toHaveBeenCalledTimes(1);
    expect(m.email.sendEmailNow.mock.calls[0][9]).toMatchObject({ idempotencyKey: 'pe_1' });
    expect(m.prisma.pendingEmail.delete).toHaveBeenCalledWith({ where: { id: 'pe_1' } });
  });

  it('blocks concurrent direct sends for the same lead', async () => {
    m.cronLock.acquireCronLock.mockResolvedValue(false);
    const res = mockRes();
    await sendLeadEmail(req('c1', { leadId: 'l1' }), res, vi.fn());
    expect(res.statusCode).toBe(409);
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
  });

  it('holds a direct send with unresolved variables without spending sender quota', async () => {
    m.prisma.campaign.findUnique.mockResolvedValue({
      id: 'c1', senderName: 'Team', reference: null,
      drafts: [{ id: 'd1', subject: 'Hi {{unknown_field}}', body: 'Body' }],
      senderLinks: [{ sender }],
    });
    m.prisma.lead.findFirst.mockResolvedValue({ id: 'l1', email: 'lead@example.com', status: 'NEW', unsubscribeToken: 'tok' });
    m.artifacts.getArtifactMapForUser.mockResolvedValue({});

    const res = mockRes();
    const next = vi.fn();
    await sendLeadEmail(req('c1', { leadId: 'l1' }), res, next);
    if (next.mock.calls.length) throw new Error(String(next.mock.calls[0][0]?.stack || next.mock.calls[0][0]));

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Held for review/);
    expect(m.prisma.sender.update).toHaveBeenCalledWith({ where: { id: 'sender_1' }, data: { sentCountToday: { decrement: 1 } } });
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
    expect(m.cronLock.releaseCronLock).toHaveBeenCalled();
  });
});
