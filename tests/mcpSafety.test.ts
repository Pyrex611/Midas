import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    campaign: { findFirst: vi.fn(), update: vi.fn() },
    lead: { upsert: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
    domain: { findFirst: vi.fn() },
    outboundEmail: { create: vi.fn(), update: vi.fn() },
    sender: { update: vi.fn() },
    $queryRaw: vi.fn(),
  },
  approval: { check: vi.fn() },
  sender: { ensureSenderDailyReset: vi.fn() },
  email: { sendEmailNow: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/services/approval.service', () => ({ approvalService: m.approval }));
vi.mock('../server/services/sender.service', () => ({ senderService: m.sender }));
vi.mock('../server/services/email.service', () => ({ emailService: m.email }));
vi.mock('../server/services/queueReconciliation.service', () => ({ reconcileCampaignQueue: vi.fn() }));

import { mcpService } from '../server/services/mcp.service';

const actor = { userId: 'u1', userEmail: 'owner@example.com', scopes: ['campaigns:write'], baseUrl: 'https://midas.pyrexxai.com' };
const humanActor = { ...actor, scopes: ['campaigns:write', 'inbox:write'], humanConfirmed: true };

describe('MCP send safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.approval.check.mockResolvedValue({ ok: false, approvalId: 'ap_1', message: 'APPROVAL REQUIRED' });
    m.prisma.sender.update.mockResolvedValue({});
    m.prisma.outboundEmail.update.mockResolvedValue({});
  });

  it('requires confirmSend before enrolling leads', async () => {
    const res = await mcpService.callTool('midas_enroll_leads', { campaignId: 'c1', leadIds: ['l1'] }, actor);
    expect(res.structuredContent).toMatchObject({ requiresConfirmation: true });
    expect(m.prisma.campaign.findFirst).not.toHaveBeenCalled();
    expect(m.prisma.campaign.update).not.toHaveBeenCalled();
  });

  it('asks a person to approve lead enrollment before it runs', async () => {
    const res = await mcpService.callTool('midas_enroll_leads', { campaignId: 'c1', leadIds: ['l1'], confirmSend: true }, actor);
    expect(res.structuredContent).toMatchObject({ requiresApproval: true, approvalId: 'ap_1' });
    expect(m.approval.check).toHaveBeenCalledWith('u1', 'midas_enroll_leads', expect.objectContaining({ campaignId: 'c1' }), expect.stringContaining('enroll'));
    expect(m.prisma.campaign.findFirst).not.toHaveBeenCalled();
  });

  it('refuses an MCP reply when the sender has no daily quota left', async () => {
    m.prisma.lead.findFirst.mockResolvedValue({
      id: 'l1',
      email: 'lead@example.com',
      campaignId: 'c1',
      sentEmails: [{ id: 'oe_old', domainId: 'd1', senderId: 's1', subject: 'Hi', messageId: 'm1' }],
    });
    m.prisma.domain.findFirst.mockResolvedValue({
      id: 'd1',
      domainName: 'a.io',
      senders: [{ id: 's1', localPart: 'alex', status: 'active', displayName: 'Alex' }],
    });
    m.sender.ensureSenderDailyReset.mockResolvedValue({ id: 's1', localPart: 'alex', displayName: 'Alex' });
    m.prisma.$queryRaw.mockResolvedValue([]);

    const res = await mcpService.callTool(
      'midas_reply_inbox_thread',
      { leadId: 'l1', body: 'Thanks', confirmSend: true },
      humanActor
    );

    expect(res.isError).toBe(true);
    expect(res.content?.[0]?.text).toContain('daily quota');
    expect(m.prisma.outboundEmail.create).not.toHaveBeenCalled();
    expect(m.email.sendEmailNow).not.toHaveBeenCalled();
  });
});
