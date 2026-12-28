import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    lead: { findFirst: vi.fn(), update: vi.fn() },
    domain: { findFirst: vi.fn() },
    userSettings: { findUnique: vi.fn() },
    outboundEmail: { create: vi.fn(), update: vi.fn() },
    sender: { update: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    $queryRaw: vi.fn(),
  },
  sender: { ensureSenderDailyReset: vi.fn() },
  email: { sendEmailNow: vi.fn() },
  planGuard: { isOverMonthlyEmailLimit: vi.fn(), recordEmailSent: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/services/sender.service', () => ({ senderService: m.sender }));
vi.mock('../server/services/email.service', () => ({ emailService: m.email }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: m.planGuard }));

import { sendManualReply } from '../server/controllers/inbox.controller';

function mockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = vi.fn((c: number) => { res.statusCode = c; return res; });
  res.json = vi.fn((b: any) => { res.body = b; return res; });
  return res;
}

const req = { user: { id: 'u1' }, params: { leadId: 'l1' }, body: { body: 'Thanks for the note' } } as any;

const leadWithThread = {
  id: 'l1',
  email: 'lead@example.com',
  campaignId: 'c1',
  campaign: { senderName: 'Team' },
  sentEmails: [{ id: 'oe_old', domainId: 'd1', senderId: 's1', subject: 'Hi', messageId: 'm1' }],
};

describe('manual reply sender safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.planGuard.isOverMonthlyEmailLimit.mockResolvedValue(false);
    m.prisma.lead.findFirst.mockResolvedValue(leadWithThread);
    m.prisma.userSettings.findUnique.mockResolvedValue({});
    m.prisma.outboundEmail.create.mockResolvedValue({ id: 'oe_new' });
    m.prisma.outboundEmail.update.mockResolvedValue({});
    m.prisma.sender.update.mockResolvedValue({});
    m.sender.ensureSenderDailyReset.mockResolvedValue({ id: 's1', localPart: 'alex', displayName: 'Alex' });
  });

  it('refuses to reply from a paused mailbox', async () => {
    m.prisma.domain.findFirst.mockResolvedValue({
      id: 'd1',
      domainName: 'a.io',
      senders: [{ id: 's1', localPart: 'alex', status: 'paused', displayName: 'Alex' }],
    });
    const res = mockRes();
    await sendManualReply(req, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/No active sending mailbox/);
    expect(m.prisma.outboundEmail.create).not.toHaveBeenCalled();
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
  });

  it('refuses to reply when the sender has no daily quota left', async () => {
    m.prisma.domain.findFirst.mockResolvedValue({
      id: 'd1',
      domainName: 'a.io',
      senders: [{ id: 's1', localPart: 'alex', status: 'active', displayName: 'Alex' }],
    });
    m.prisma.$queryRaw.mockResolvedValue([]);
    const res = mockRes();
    await sendManualReply(req, res, vi.fn());
    expect(res.statusCode).toBe(429);
    expect(m.prisma.outboundEmail.create).not.toHaveBeenCalled();
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
  });

  it('marks the outbound row failed and returns the sender slot when dispatch fails', async () => {
    m.prisma.domain.findFirst.mockResolvedValue({
      id: 'd1',
      domainName: 'a.io',
      senders: [{ id: 's1', localPart: 'alex', status: 'active', displayName: 'Alex' }],
    });
    m.prisma.$queryRaw.mockResolvedValue([{ id: 's1' }]);
    m.email.sendEmailNow.mockResolvedValue({ success: false, error: 'SMTP rejected' });
    const res = mockRes();
    await sendManualReply(req, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(m.prisma.outboundEmail.update).toHaveBeenCalledWith({
      where: { id: 'oe_new' },
      data: { status: 'FAILED', error: 'SMTP rejected' },
    });
    expect(m.prisma.sender.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { sentCountToday: { decrement: 1 } } });
    expect(m.planGuard.recordEmailSent).not.toHaveBeenCalled();
  });
});
