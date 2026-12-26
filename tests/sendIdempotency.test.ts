import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    pendingEmail: {
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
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

const sender = {
  id: 'sender_1',
  domainId: 'dom_1',
  localPart: 'alex',
  displayName: 'Alex',
  status: 'active',
  dailyLimit: 30,
  sentCountToday: 0,
  lastDispatchedAt: null,
  domain: { id: 'dom_1', domainName: 'a.io', status: 'active', espProvider: 'smtp' },
};

function pendingRow() {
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
      senderLinks: [{ sender }],
    },
    lead: { id: 'lead_1', email: 'l1@test.com', name: 'Lead 1', status: 'NEW', unsubscribeToken: 'tok1', timezone: null, enrichedData: null },
    preferredSender: null,
  };
}

function primeHappyPath() {
  mocks.prismaMock.$executeRaw.mockResolvedValue(0);
  mocks.prismaMock.$transaction.mockResolvedValue(['pe_1']);
  mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([pendingRow()]);
  mocks.prismaMock.pendingEmail.update.mockResolvedValue({});
  mocks.prismaMock.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
  mocks.prismaMock.pendingEmail.delete.mockResolvedValue({});
  mocks.prismaMock.blocklist.findMany.mockResolvedValue([]);
  mocks.ensureResetMock.mockResolvedValue({ ...sender });
  mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
  mocks.prismaMock.subscription.upsert.mockResolvedValue({
    plan: 'SCOUT', status: 'ACTIVE', emailsSentThisMonth: 0, aiCreditsUsed: 0, periodResetAt: new Date(),
  });
  mocks.prismaMock.subscription.update.mockResolvedValue({});
  mocks.prismaMock.userSettings.findUnique.mockResolvedValue({ sendLimit: null, sendPeriod: null, physicalAddress: '100 Market St, San Francisco, CA' });
  mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
  mocks.prismaMock.outboundEmail.create.mockResolvedValue({ id: 'oe_1' });
  mocks.prismaMock.outboundEmail.update.mockResolvedValue({});
  mocks.prismaMock.$queryRaw.mockResolvedValue([{ id: 'sender_1' }]);
  mocks.getArtifactMapMock.mockResolvedValue({});
  mocks.sendEmailNowMock.mockResolvedValue({ success: true, messageId: 'mg_1' });
  mocks.processDueEventsMock.mockResolvedValue({ claimed: 0, sent: 0, failed: 0 });
}

describe('Send idempotency (emailQueue)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    primeHappyPath();
  });

  it('never requeues rows that reached DISPATCHING; marks them FAILED for review', async () => {
    await new EmailQueueService().processQueue();

    const sql = mocks.prismaMock.$executeRaw.mock.calls.map((c: any[]) => String(c[0]?.join?.('') ?? c[0]));
    const requeue = sql.find((s: string) => s.includes("SET status = 'PENDING'"));
    const hold = sql.find((s: string) => s.includes("SET status = 'FAILED'"));
    expect(requeue).toContain("status = 'PROCESSING'");
    expect(requeue).not.toContain('DISPATCHING');
    expect(hold).toContain("status = 'DISPATCHING'");
  });

  it('stamps the stable idempotency key when claiming and before dispatch', async () => {
    await new EmailQueueService().processQueue();

    expect(mocks.prismaMock.pendingEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'pe_1', status: 'PROCESSING' },
      data: { status: 'DISPATCHING', idempotencyKey: 'pe_1' },
    });
    expect(mocks.prismaMock.outboundEmail.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ idempotencyKey: 'pe_1' }) })
    );
    expect(mocks.sendEmailNowMock).toHaveBeenCalledWith(
      expect.anything(), 'l1@test.com', expect.any(String), expect.any(String), expect.any(String),
      'oe_1', expect.any(String), null, expect.any(String),
      expect.objectContaining({ leadId: 'lead_1', campaignId: 'camp_1', idempotencyKey: 'pe_1' }),
      expect.any(Object)
    );
  });

  it('falls through to the rotation loop when the preferred sender is full or cooling down', async () => {
    const row = pendingRow();
    const fullPreferred = { ...sender, id: 'sender_pref', localPart: 'full', dailyLimit: 10, sentCountToday: 10 };
    const freeOther = { ...sender, id: 'sender_other', localPart: 'other', dailyLimit: 10, sentCountToday: 0 };
    row.preferredSender = fullPreferred as any;
    (row.campaign as any).senderLinks = [{ sender: fullPreferred }, { sender: freeOther }];
    mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([row]);
    mocks.ensureResetMock.mockImplementation(async (id: string) => (id === 'sender_pref' ? fullPreferred : freeOther));
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ id: 'sender_other' }]);

    const res = await new EmailQueueService().processQueue();

    expect(res.sent).toBe(1);
    expect(mocks.ensureResetMock).toHaveBeenCalledWith('sender_pref');
    expect(mocks.ensureResetMock).toHaveBeenCalledWith('sender_other');
    expect(mocks.sendEmailNowMock).toHaveBeenCalledWith(
      expect.objectContaining({ senderLocalPart: 'other' }),
      'l1@test.com', expect.any(String), expect.any(String), expect.any(String),
      'oe_1', expect.any(String), null, expect.any(String), expect.any(Object), expect.any(Object)
    );
  });

  it('releases the sender slot when the pending row was already moved out of PROCESSING', async () => {
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValueOnce({ count: 0 });

    const res = await new EmailQueueService().processQueue();

    expect(res.sent).toBe(0);
    expect(mocks.sendEmailNowMock).not.toHaveBeenCalled();
    expect(mocks.prismaMock.sender.update).toHaveBeenCalledWith({
      where: { id: 'sender_1' },
      data: { sentCountToday: { decrement: 1 } },
    });
  });

  it('releases the sender slot exactly once when the ESP rejects the send', async () => {
    mocks.sendEmailNowMock.mockResolvedValue({ success: false, error: 'ESP rejected the message' });

    const res = await new EmailQueueService().processQueue();

    expect(res.failed).toBe(1);
    expect(mocks.prismaMock.sender.update).toHaveBeenCalledTimes(1);
    expect(mocks.prismaMock.sender.update).toHaveBeenCalledWith({
      where: { id: 'sender_1' },
      data: { sentCountToday: { decrement: 1 } },
    });
  });

  it('writes the claim key inside the claim transaction', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'pe_1' }]),
      pendingEmail: { update: vi.fn().mockResolvedValue({}) },
    };
    mocks.prismaMock.$transaction.mockImplementationOnce(async (arg: any) => {
      if (typeof arg === 'function') return arg(tx);
      return arg;
    });

    await new EmailQueueService().processQueue();

    expect(tx.pendingEmail.update).toHaveBeenCalledWith({
      where: { id: 'pe_1' },
      data: { status: 'PROCESSING', idempotencyKey: 'pe_1' },
    });
  });

  it('commits post-send bookkeeping in one transaction and never sends if the row was already dispatched', async () => {
    await new EmailQueueService().processQueue();

    const txCalls = mocks.prismaMock.$transaction.mock.calls.filter((c: any[]) => Array.isArray(c[0]));
    expect(txCalls).toHaveLength(1);
    // outbound update, campaign update, lead update, activity event, draft update, pending delete
    expect(txCalls[0][0]).toHaveLength(6);
    expect(mocks.prismaMock.pendingEmail.delete).toHaveBeenCalledWith({ where: { id: 'pe_1' } });

    vi.clearAllMocks();
    primeHappyPath();
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValueOnce({ count: 0 });
    const res = await new EmailQueueService().processQueue();
    expect(mocks.sendEmailNowMock).not.toHaveBeenCalled();
    expect(res.sent).toBe(0);
  });
});
