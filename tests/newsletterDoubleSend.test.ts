import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    newsletterQueueItem: { updateMany: vi.fn() },
  };
  return {
    tx,
    prisma: {
      newsletterBroadcast: { findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
      newsletterRecipient: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
      newsletterQueueItem: { createMany: vi.fn(), updateMany: vi.fn(), update: vi.fn(), count: vi.fn(), findMany: vi.fn() },
      sender: { findMany: vi.fn(), update: vi.fn() },
      blocklist: { findMany: vi.fn() },
      userSettings: { findUnique: vi.fn() },
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
    },
    withCronLock: vi.fn(),
    sendEmailNow: vi.fn(),
    ensureSenderDailyReset: vi.fn(),
    personalise: vi.fn(),
  };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/lib/cronLock', () => ({ withCronLock: mocks.withCronLock }));
vi.mock('../server/services/email.service', () => ({ emailService: { sendEmailNow: mocks.sendEmailNow } }));
vi.mock('../server/services/personalisation.service', () => ({ personalisationService: { personalise: mocks.personalise } }));
vi.mock('../server/services/sender.service', () => ({ senderService: { ensureSenderDailyReset: mocks.ensureSenderDailyReset } }));
vi.mock('../server/services/notification.service', () => ({ notificationService: { create: vi.fn(async () => ({})) } }));
vi.mock('../server/services/artifact.service', () => ({
  artifactService: {
    getArtifactMapForUser: vi.fn(async () => ({})),
    resolveMimeAttachmentsForScope: vi.fn(async () => []),
    trackArtifactMap: vi.fn(() => ({})),
  },
}));
vi.mock('../server/services/billing/planGuard.service', () => ({
  planGuardService: {
    recordEmailSent: vi.fn(async () => {}),
    isOverMonthlyEmailLimit: vi.fn(async () => false),
  },
}));
vi.mock('../server/services/captureRecovery.service', () => ({
  captureRecoveryService: {
    processDueRecoveries: vi.fn(async () => ({ claimed: 0, sent: 0, suppressed: 0, deferred: 0 })),
  },
}));

import { NewsletterQueueService } from '../server/services/newsletterQueue.service';

describe('Newsletter queue double-send protection', () => {
  let service: NewsletterQueueService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new NewsletterQueueService();
    mocks.prisma.$executeRaw.mockResolvedValue(undefined);
    mocks.prisma.blocklist.findMany.mockResolvedValue([]);
    mocks.prisma.$queryRaw.mockResolvedValue([{ id: 'sender_1' }]);
    mocks.prisma.$transaction.mockImplementation(async (cb: any) => cb(mocks.tx));
    mocks.prisma.newsletterBroadcast.findMany.mockResolvedValue([]);
    mocks.prisma.newsletterQueueItem.findMany.mockResolvedValue([]);
    mocks.prisma.newsletterQueueItem.createMany.mockResolvedValue(undefined);
    mocks.prisma.newsletterQueueItem.update.mockResolvedValue(undefined);
    mocks.prisma.newsletterQueueItem.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.newsletterBroadcast.update.mockResolvedValue(undefined);
    mocks.prisma.sender.update.mockResolvedValue(undefined);
    mocks.withCronLock.mockResolvedValue(undefined);
    mocks.ensureSenderDailyReset.mockImplementation(async () => ({ id: 'sender_1' }));
    mocks.personalise.mockReturnValue({ subject: 'Hello', body: 'Body' });
    mocks.sendEmailNow.mockResolvedValue({ success: true, messageId: 'msg_1' });
  });

  it('does not re-queue a broadcast that is already queued, sending, completed or failed', async () => {
    for (const status of ['QUEUED', 'SENDING', 'COMPLETED', 'FAILED']) {
      mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValueOnce({ id: 'b1', userId: 'u1', status, tagFilter: null, gongId: null });
      const result = await service.queueBroadcast('b1', 'u1');
      expect(result).toEqual({ queuedCount: 0, alreadyQueued: true });
    }
    expect(mocks.prisma.newsletterRecipient.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(mocks.prisma.newsletterQueueItem.createMany).not.toHaveBeenCalled();
    expect(mocks.withCronLock).not.toHaveBeenCalled();
  });

  it('claims a DRAFT broadcast atomically before inserting queue items', async () => {
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue({ id: 'b1', userId: 'u1', status: 'DRAFT', tagFilter: null, gongId: null });
    mocks.prisma.newsletterRecipient.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
    // The interactive transaction receives a tx with broadcast.updateMany + queueItem.createMany.
    (mocks.tx as any).newsletterBroadcast = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    (mocks.tx as any).newsletterQueueItem = { createMany: vi.fn().mockResolvedValue(undefined), updateMany: vi.fn() };

    const result = await service.queueBroadcast('b1', 'u1', { triggerSweep: false });

    expect(result).toEqual({ queuedCount: 2 });
    expect((mocks.tx as any).newsletterBroadcast.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', userId: 'u1', status: { in: ['DRAFT', 'SCHEDULED'] } },
      data: { status: 'QUEUED', queuedAt: expect.any(Date) },
    });
    expect((mocks.tx as any).newsletterQueueItem.createMany).toHaveBeenCalledWith({
      data: [
        { broadcastId: 'b1', recipientId: 'r1', userId: 'u1', status: 'PENDING' },
        { broadcastId: 'b1', recipientId: 'r2', userId: 'u1', status: 'PENDING' },
      ],
    });
    expect(mocks.withCronLock).not.toHaveBeenCalled();
  });

  it('loses a concurrent queue race cleanly without inserting rows', async () => {
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue({ id: 'b1', userId: 'u1', status: 'DRAFT', tagFilter: null, gongId: null });
    mocks.prisma.newsletterRecipient.findMany.mockResolvedValue([{ id: 'r1' }]);
    (mocks.tx as any).newsletterBroadcast = { updateMany: vi.fn().mockResolvedValue({ count: 0 }) };
    (mocks.tx as any).newsletterQueueItem = { createMany: vi.fn(), updateMany: vi.fn() };

    const result = await service.queueBroadcast('b1', 'u1', { triggerSweep: false });

    expect(result).toEqual({ queuedCount: 0, alreadyQueued: true });
    expect((mocks.tx as any).newsletterQueueItem.createMany).not.toHaveBeenCalled();
  });

  it('marks items DISPATCHING with an idempotency key and passes it to the ESP', async () => {
    const item = {
      id: 'q1',
      broadcastId: 'b1',
      recipientId: 'r1',
      userId: 'u1',
      broadcast: {
        id: 'b1',
        userId: 'u1',
        gongId: null,
        subject: 'Issue 1',
        body: 'Hello',
        templateStyle: 'card',
        gong: null,
      },
    };
    const recipient = { id: 'r1', status: 'SUBSCRIBED', email: 'reader@example.com', name: 'Reader', unsubscribeToken: 'tok' };
    const sender = {
      id: 'sender_1',
      localPart: 'news',
      displayName: 'News',
      dailyLimit: 10,
      sentCountToday: 0,
      lastDispatchedAt: null,
      domainId: 'dom_1',
      domain: { domainName: 'example.com', status: 'active' },
    };
    mocks.tx.$queryRaw.mockResolvedValue([{ id: 'q1' }]);
    mocks.tx.newsletterQueueItem.updateMany.mockResolvedValue(undefined);
    mocks.prisma.newsletterQueueItem.findMany.mockResolvedValue([item]);
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue(recipient);
    mocks.prisma.userSettings.findUnique.mockResolvedValue({ dedicatedNewsletterSender: null, companyName: 'Co' });
    mocks.prisma.sender.findMany.mockResolvedValue([sender]);
    mocks.ensureSenderDailyReset.mockResolvedValue(sender);
    mocks.prisma.newsletterQueueItem.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const summary = await service.processNewsletterQueue();

    expect(summary.sent).toBe(1);
    expect(mocks.prisma.newsletterQueueItem.updateMany).toHaveBeenCalledWith({
      where: { id: 'q1', status: 'PROCESSING' },
      data: { status: 'DISPATCHING', idempotencyKey: 'q1' },
    });
    const sendArgs = mocks.sendEmailNow.mock.calls[0];
    expect(sendArgs[5]).toBe('tc_q1');
    expect(sendArgs[9]).toEqual({ idempotencyKey: 'q1' });
    expect(mocks.prisma.newsletterBroadcast.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
      data: { status: 'COMPLETED' },
    });
  });

  it('never requeues a stale DISPATCHING item', async () => {
    mocks.tx.$queryRaw.mockResolvedValue([]);
    await service.processNewsletterQueue();

    const sql = mocks.prisma.$executeRaw.mock.calls.map((c) => String(c[0]?.join?.(' ') ?? c[0])).join('\n');
    expect(sql).toMatch(/SET status = 'PENDING'/);
    expect(sql).toMatch(/status = 'PROCESSING'[\s\S]*updated_at/);
    expect(sql).toMatch(/SET status = 'FAILED'/);
    expect(sql).toMatch(/status = 'DISPATCHING'/);
  });
});
