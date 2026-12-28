import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkColdSendPreflight, checkColdSendProvider } from '../server/services/compliance.service';
import { MailgunProvider } from '../server/services/esp/mailgun.provider';
import { ResendProvider } from '../server/services/esp/resend.provider';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    pendingEmail: { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    userSettings: { findUnique: vi.fn() },
    outboundEmail: { count: vi.fn(), create: vi.fn(), update: vi.fn() },
    campaign: { update: vi.fn() },
    lead: { update: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    draft: { update: vi.fn() },
    sender: { update: vi.fn() },
    user: { findUnique: vi.fn() },
    subscription: { upsert: vi.fn(), update: vi.fn() },
    blocklist: { findMany: vi.fn().mockResolvedValue([]) },
  },
  sendEmailNowMock: vi.fn(),
  ensureResetMock: vi.fn(),
  getArtifactMapMock: vi.fn(),
  processDueEventsMock: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));
vi.mock('../server/services/email.service', () => ({ emailService: { sendEmailNow: mocks.sendEmailNowMock } }));
vi.mock('../server/services/sender.service', () => ({ senderService: { ensureSenderDailyReset: mocks.ensureResetMock } }));
vi.mock('../server/services/artifact.service', () => ({ artifactService: { getArtifactMapForUser: mocks.getArtifactMapMock } }));
vi.mock('../server/services/eventTrigger.service', () => ({ eventTriggerService: { processDueEventDispatches: mocks.processDueEventsMock } }));

import { EmailQueueService } from '../server/services/emailQueue.service';

function pendingRow(espProvider: string) {
  return {
    id: 'pe_1',
    userId: '00000000-0000-0000-0000-000000000001',
    campaignId: 'camp_1',
    leadId: 'lead_1',
    draftId: 'draft_1',
    subject: 'Hi {{name}}',
    body: 'Body for {{name}}',
    inReplyTo: null,
    priority: 2,
    error: null,
    campaign: {
      id: 'camp_1',
      status: 'ACTIVE',
      lastDomainIndex: 0,
      timezone: 'UTC',
      activeStartHour: null,
      activeEndHour: null,
      useRecipientTimezone: false,
      senderName: 'Team',
      reference: null,
      drafts: [],
      senderLinks: [{
        sender: {
          id: 'sender_1', domainId: 'dom_1', localPart: 'alex', displayName: 'Alex', status: 'active',
          dailyLimit: 30, sentCountToday: 0, lastDispatchedAt: null,
          domain: { id: 'dom_1', domainName: 'a.io', status: 'active', espProvider },
        },
      }],
    },
    lead: { id: 'lead_1', email: 'l1@test.com', name: 'Lead 1', status: 'NEW', unsubscribeToken: 'tok1', timezone: null, enrichedData: null },
    preferredSender: null,
  };
}

describe('Cold outreach pre-flight (ADR-08)', () => {
  it('allows Custom SMTP and blocks Resend and Mailgun with a fix', () => {
    expect(checkColdSendProvider('smtp').ok).toBe(true);
    for (const provider of ['resend', 'mailgun', undefined, null]) {
      const result = checkColdSendProvider(provider);
      expect(result.ok).toBe(false);
      expect((result as any).error).toMatch(/Custom SMTP/);
      expect((result as any).error).toMatch(/not switch providers/i);
    }
    expect((checkColdSendProvider('resend') as any).error).toMatch(/^Resend/);
    expect((checkColdSendProvider('mailgun') as any).error).toMatch(/^Mailgun/);
  });

  it('requires a postal address and an opt-out before launch', () => {
    expect(checkColdSendPreflight({ providers: ['smtp'], physicalAddress: '', hasOptOut: true }).ok).toBe(false);
    expect(checkColdSendPreflight({ providers: ['smtp'], physicalAddress: '1 Main St', hasOptOut: false }).ok).toBe(false);
    expect(checkColdSendPreflight({ providers: ['smtp'], physicalAddress: '1 Main St', hasOptOut: true }).ok).toBe(true);
  });

  it('refuses provider-level cold sends even if a caller bypasses pre-flight', async () => {
    const mailgun = new MailgunProvider();
    const resend = new ResendProvider();
    await expect(mailgun.send({ to: 'a@b.com', from: 'c@d.com', subject: 'Hi', html: 'Hi', isColdOutreach: true } as any))
      .rejects.toThrow(/Mailgun does not allow unscheduled cold outreach/);
    await expect(resend.send({ to: 'a@b.com', from: 'c@d.com', subject: 'Hi', html: 'Hi', isColdOutreach: true } as any))
      .rejects.toThrow(/Resend does not allow unscheduled cold outreach/);
  });

  it('fails a queued item on Mailgun without sending and records the fix', async () => {
    mocks.prismaMock.$executeRaw.mockResolvedValue(0);
    mocks.prismaMock.$transaction.mockResolvedValue(['pe_1']);
    mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([pendingRow('mailgun')]);
    mocks.prismaMock.pendingEmail.update.mockResolvedValue({});
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.pendingEmail.delete.mockResolvedValue({});
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({ plan: 'SCOUT', status: 'ACTIVE', emailsSentThisMonth: 0, aiCreditsUsed: 0, periodResetAt: new Date() });
    mocks.prismaMock.userSettings.findUnique.mockResolvedValue({ sendLimit: null, sendPeriod: null, physicalAddress: '100 Market St, San Francisco, CA' });
    mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
    mocks.getArtifactMapMock.mockResolvedValue({});
    mocks.processDueEventsMock.mockResolvedValue({ claimed: 0, sent: 0, failed: 0 });

    const summary = await new EmailQueueService().processQueue();

    expect(summary.sent).toBe(0);
    expect(summary.failed).toBe(1);
    expect(mocks.sendEmailNowMock).not.toHaveBeenCalled();
    expect(mocks.prismaMock.sender.update).not.toHaveBeenCalled();
    expect(mocks.prismaMock.pendingEmail.update).toHaveBeenCalledWith({
      where: { id: 'pe_1' },
      data: { status: 'FAILED', error: expect.stringMatching(/Mailgun does not allow unscheduled cold outreach/) },
    });
  });

  it('still sends cold queued mail through Custom SMTP with a postal address', async () => {
    mocks.prismaMock.$executeRaw.mockResolvedValue(0);
    mocks.prismaMock.$transaction.mockResolvedValue(['pe_1']);
    mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([pendingRow('smtp')]);
    mocks.prismaMock.pendingEmail.update.mockResolvedValue({});
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.pendingEmail.delete.mockResolvedValue({});
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({ plan: 'SCOUT', status: 'ACTIVE', emailsSentThisMonth: 0, aiCreditsUsed: 0, periodResetAt: new Date() });
    mocks.prismaMock.userSettings.findUnique.mockResolvedValue({ sendLimit: null, sendPeriod: null, physicalAddress: '100 Market St, San Francisco, CA' });
    mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
    mocks.prismaMock.outboundEmail.create.mockResolvedValue({ id: 'oe_1' });
    mocks.prismaMock.outboundEmail.update.mockResolvedValue({});
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ id: 'sender_1' }]);
    mocks.ensureResetMock.mockResolvedValue({ ...pendingRow('smtp').campaign.senderLinks[0].sender });
    mocks.getArtifactMapMock.mockResolvedValue({});
    mocks.sendEmailNowMock.mockResolvedValue({ success: true, messageId: 'smtp_1' });
    mocks.processDueEventsMock.mockResolvedValue({ claimed: 0, sent: 0, failed: 0 });

    const summary = await new EmailQueueService().processQueue();

    expect(summary.sent).toBe(1);
    expect(mocks.sendEmailNowMock).toHaveBeenCalled();
  });

  it('sends a mixed-provider campaign through its eligible SMTP sender', async () => {
    const row = pendingRow('smtp');
    row.campaign.senderLinks.push({
      sender: {
        id: 'sender_2', domainId: 'dom_2', localPart: 'news', displayName: 'News', status: 'active',
        dailyLimit: 30, sentCountToday: 0, lastDispatchedAt: null,
        domain: { id: 'dom_2', domainName: 'b.io', status: 'active', espProvider: 'mailgun' },
      },
    } as any);
    mocks.prismaMock.$executeRaw.mockResolvedValue(0);
    mocks.prismaMock.$transaction.mockResolvedValue(['pe_1']);
    mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([row]);
    mocks.prismaMock.pendingEmail.update.mockResolvedValue({});
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.pendingEmail.delete.mockResolvedValue({});
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({ plan: 'SCOUT', status: 'ACTIVE', emailsSentThisMonth: 0, aiCreditsUsed: 0, periodResetAt: new Date() });
    mocks.prismaMock.userSettings.findUnique.mockResolvedValue({ sendLimit: null, sendPeriod: null, physicalAddress: '100 Market St, San Francisco, CA' });
    mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
    mocks.prismaMock.outboundEmail.create.mockResolvedValue({ id: 'oe_1' });
    mocks.prismaMock.outboundEmail.update.mockResolvedValue({});
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ id: 'sender_1' }]);
    mocks.ensureResetMock.mockResolvedValue({ ...row.campaign.senderLinks[0].sender });
    mocks.getArtifactMapMock.mockResolvedValue({});
    mocks.sendEmailNowMock.mockResolvedValue({ success: true, messageId: 'smtp_1' });
    mocks.processDueEventsMock.mockResolvedValue({ claimed: 0, sent: 0, failed: 0 });

    const summary = await new EmailQueueService().processQueue();

    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(0);
    expect(mocks.sendEmailNowMock).toHaveBeenCalledTimes(1);
    expect(mocks.sendEmailNowMock.mock.calls[0][0]).toMatchObject({ domainName: 'a.io' });
  });
});
