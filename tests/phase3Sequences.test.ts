import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => {
  const prisma: any = {
    gong: { findFirst: vi.fn(), findMany: vi.fn() },
    gongSubscription: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn() },
    gongSequenceStep: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      aggregate: vi.fn(),
    },
    sequenceDelivery: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      createMany: vi.fn(),
      groupBy: vi.fn(),
    },
    artifact: { findFirst: vi.fn() },
    userSettings: { findUnique: vi.fn() },
    lead: { findUnique: vi.fn() },
    blocklist: { findMany: vi.fn() },
    sender: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    newsletterRecipient: { update: vi.fn() },
    outboundEmail: { findUnique: vi.fn(), update: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    $executeRawUnsafe: vi.fn(),
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
  return {
    prisma,
    waits: [] as Promise<any>[],
    email: { sendEmailNow: vi.fn() },
    sender: { ensureSenderDailyReset: vi.fn() },
    artifact: { getArtifactMapForUser: vi.fn(), trackArtifactMap: vi.fn() },
    planGuard: { isOverMonthlyEmailLimit: vi.fn(), recordEmailSent: vi.fn() },
    sandbox: { sendSandboxTest: vi.fn() },
    webhook: { dispatch: vi.fn() },
  };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/lib/waitUntil', () => ({
  safeWaitUntil: (promise: Promise<any>) => {
    mocks.waits.push(promise);
  },
}));
vi.mock('../server/services/email.service', () => ({ emailService: mocks.email }));
vi.mock('../server/services/sender.service', () => ({ senderService: mocks.sender }));
vi.mock('../server/services/artifact.service', () => ({ artifactService: mocks.artifact }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: mocks.planGuard }));
vi.mock('../server/services/sandbox.service', () => ({ sandboxService: mocks.sandbox }));
vi.mock('../server/services/webhookDispatch.service', () => ({ webhookDispatchService: mocks.webhook }));

import { sequenceService, getLocalHour, isQuietHours, nextOutsideQuietHours } from '../server/services/sequence.service';
import { encodeOpenToken, encodeClickToken } from '../server/lib/tracking';
import { trackOpen, trackClick } from '../server/controllers/track.controller';

const prisma = mocks.prisma;

const activeSender = {
  id: 'sender1',
  status: 'active',
  localPart: 'hello',
  displayName: 'Acme Team',
  domain: { domainName: 'acme.test', status: 'active' },
  dailyLimit: 20,
  sentCountToday: 0,
  lastDispatchedAt: null,
};

function makeDelivery(over: any = {}) {
  return {
    id: 'd1',
    userId: 'u1',
    subscriptionId: 'sub1',
    stepId: 's1',
    recipientId: 'r1',
    dueAt: new Date('2026-01-15T11:00:00Z'),
    status: 'PROCESSING',
    skipReason: null,
    error: null,
    idempotencyKey: 'seq_sub1_s1',
    openedAt: null,
    clickedAt: null,
    clickCount: 0,
    unsubscribedAt: null,
    recipient: {
      id: 'r1',
      email: 'ada@example.com',
      name: 'Ada',
      status: 'SUBSCRIBED',
      unsubscribeToken: 'unsubtok',
      metadata: { timezone: 'UTC' },
    },
    step: {
      id: 's1',
      enabled: true,
      delayHours: 24,
      subject: 'Hello {{name|there}}',
      body: 'Hi {{name|there}}, check this out.',
      templateStyle: null,
      artifact: null,
    },
    subscription: {
      id: 'sub1',
      status: 'SUBSCRIBED',
      gongId: 'g1',
      gong: {
        id: 'g1',
        name: 'Weekly Brief',
        templateStyle: 'card',
        dedicatedSender: activeSender,
      },
    },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.waits.length = 0;
  mocks.email.sendEmailNow.mockResolvedValue({ success: true, messageId: 'm1' });
  mocks.sender.ensureSenderDailyReset.mockImplementation(async (id: string) => ({ ...activeSender, id }));
  mocks.artifact.getArtifactMapForUser.mockResolvedValue({});
  mocks.artifact.trackArtifactMap.mockImplementation((map: any) => map);
  mocks.planGuard.isOverMonthlyEmailLimit.mockResolvedValue(false);
  mocks.planGuard.recordEmailSent.mockResolvedValue(undefined);
  mocks.sandbox.sendSandboxTest.mockResolvedValue({ sandboxDomain: 'sandbox.test' });

  prisma.$executeRaw.mockResolvedValue(0);
  prisma.$executeRawUnsafe.mockResolvedValue(0);
  prisma.$transaction.mockImplementation(async (cb: any) => cb(prisma));
  prisma.$queryRaw.mockImplementation(async (strings: any) => {
    const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
    if (sql.includes('SELECT d.id')) return [{ id: 'd1' }];
    if (sql.includes('UPDATE "Sender"')) return [{ id: 'sender1' }];
    return [];
  });
  prisma.sequenceDelivery.findMany.mockResolvedValue([]);
  prisma.sequenceDelivery.findFirst.mockResolvedValue(null);
  prisma.sequenceDelivery.findUnique.mockResolvedValue(null);
  prisma.sequenceDelivery.update.mockResolvedValue({});
  prisma.sequenceDelivery.updateMany.mockResolvedValue({ count: 1 });
  prisma.sequenceDelivery.createMany.mockResolvedValue({ count: 0 });
  prisma.sequenceDelivery.groupBy.mockResolvedValue([]);
  prisma.blocklist.findMany.mockResolvedValue([]);
  prisma.lead.findUnique.mockResolvedValue(null);
  prisma.userSettings.findUnique.mockResolvedValue(null);
  prisma.sender.findMany.mockResolvedValue([]);
  prisma.sender.update.mockResolvedValue({});
  prisma.newsletterRecipient.update.mockResolvedValue({});
  prisma.gongSequenceStep.findMany.mockResolvedValue([]);
  prisma.gongSubscription.findMany.mockResolvedValue([]);
  prisma.outboundEmail.findUnique.mockResolvedValue(null);
  prisma.outboundEmail.update.mockResolvedValue({});
  prisma.leadActivityEvent.create.mockResolvedValue({ id: 'act1' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S2 — sequence enrolment', () => {
  it('creates cumulative due deliveries with deterministic idempotency keys and is idempotent', async () => {
    prisma.gongSubscription.findUnique.mockResolvedValue({
      id: 'sub1',
      gongId: 'g1',
      recipientId: 'r1',
      status: 'SUBSCRIBED',
      recipient: { id: 'r1', status: 'SUBSCRIBED' },
    });
    prisma.gongSequenceStep.findMany.mockResolvedValue([
      { id: 's1', order: 0, delayHours: 24 },
      { id: 's2', order: 1, delayHours: 48 },
    ]);
    prisma.sequenceDelivery.findMany.mockResolvedValue([]);
    prisma.sequenceDelivery.createMany.mockResolvedValue({ count: 2 });

    const startAt = new Date('2026-01-01T00:00:00Z');
    const first = await sequenceService.enrolForGongRecipient('u1', 'g1', 'r1', startAt);
    expect(first).toEqual({ enrolled: 2, reset: 0 });
    expect(prisma.sequenceDelivery.createMany).toHaveBeenCalledTimes(1);
    const rows = prisma.sequenceDelivery.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => r.stepId)).toEqual(['s1', 's2']);
    expect(rows[0].dueAt.toISOString()).toBe('2026-01-02T00:00:00.000Z');
    expect(rows[1].dueAt.toISOString()).toBe('2026-01-04T00:00:00.000Z');
    expect(rows[0].idempotencyKey).toBe('seq_sub1_s1');
    expect(rows[1].idempotencyKey).toBe('seq_sub1_s2');

    prisma.sequenceDelivery.findMany.mockResolvedValue([
      { id: 'sd1', stepId: 's1', status: 'PENDING', skipReason: null },
      { id: 'sd2', stepId: 's2', status: 'PENDING', skipReason: null },
    ]);
    prisma.sequenceDelivery.createMany.mockClear();
    const second = await sequenceService.enrolForGongRecipient('u1', 'g1', 'r1', startAt);
    expect(second).toEqual({ enrolled: 0, reset: 0 });
    expect(prisma.sequenceDelivery.createMany).not.toHaveBeenCalled();
  });

  it('does not enrol double opt-in pending recipients until they confirm', async () => {
    prisma.gongSubscription.findUnique.mockResolvedValue({
      id: 'sub1',
      gongId: 'g1',
      recipientId: 'r1',
      status: 'SUBSCRIBED',
      recipient: { id: 'r1', status: 'PENDING_CONFIRMATION' },
    });
    const result = await sequenceService.enrolForGongRecipient('u1', 'g1', 'r1');
    expect(result).toEqual({ enrolled: 0, reset: 0 });
    expect(prisma.gongSequenceStep.findMany).not.toHaveBeenCalled();
  });

  it('reactivates only skipped unsubscribed deliveries on resubscribe', async () => {
    prisma.gongSubscription.findUnique.mockResolvedValue({
      id: 'sub1',
      gongId: 'g1',
      recipientId: 'r1',
      status: 'SUBSCRIBED',
      recipient: { id: 'r1', status: 'SUBSCRIBED' },
    });
    prisma.gongSequenceStep.findMany.mockResolvedValue([
      { id: 's1', order: 0, delayHours: 24 },
      { id: 's2', order: 1, delayHours: 48 },
    ]);
    prisma.sequenceDelivery.findMany.mockResolvedValue([
      { id: 'sd1', stepId: 's1', status: 'SKIPPED', skipReason: 'unsubscribed' },
    ]);
    prisma.sequenceDelivery.createMany.mockResolvedValue({ count: 1 });

    const result = await sequenceService.enrolForGongRecipient('u1', 'g1', 'r1', new Date('2026-02-01T00:00:00Z'));
    expect(result).toEqual({ enrolled: 2, reset: 1 });
    expect(prisma.sequenceDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sd1' },
        data: expect.objectContaining({ status: 'PENDING', skipReason: null, unsubscribedAt: null }),
      })
    );
    expect(prisma.sequenceDelivery.createMany.mock.calls[0][0].data.map((r: any) => r.stepId)).toEqual(['s2']);
  });
});

describe('S2 — sequence step editing and deletion', () => {
  it('shifts pending deliveries when a step delay changes without touching sent rows', async () => {
    prisma.gongSequenceStep.findFirst.mockResolvedValue({
      id: 's1',
      gongId: 'g1',
      userId: 'u1',
      delayHours: 24,
      enabled: true,
    });
    prisma.gongSequenceStep.findMany
      .mockResolvedValueOnce([
        { id: 's1', order: 0, delayHours: 24, enabled: true },
        { id: 's2', order: 1, delayHours: 48, enabled: true },
      ])
      .mockResolvedValueOnce([
        { id: 's1', order: 0, delayHours: 72, enabled: true },
        { id: 's2', order: 1, delayHours: 48, enabled: true },
      ]);
    prisma.gongSequenceStep.update.mockResolvedValue({ id: 's1', delayHours: 72 });

    await sequenceService.updateStep('u1', 's1', { delayHours: 72 });

    expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(2);
    for (const call of prisma.$executeRawUnsafe.mock.calls) {
      expect(call[0]).toContain(`status = 'PENDING'`);
      expect(call[1]).toBe(48);
      expect(call[2]).toBe('u1');
    }
    expect(prisma.$executeRawUnsafe.mock.calls.map((c: any) => c[3])).toEqual(['s1', 's2']);
  });

  it('marks pending deliveries skipped when a step is disabled', async () => {
    prisma.gongSequenceStep.findFirst.mockResolvedValue({
      id: 's1',
      gongId: 'g1',
      userId: 'u1',
      delayHours: 24,
      enabled: true,
    });
    prisma.gongSequenceStep.findMany.mockResolvedValue([
      { id: 's1', order: 0, delayHours: 24, enabled: false },
    ]);
    prisma.gongSequenceStep.update.mockResolvedValue({ id: 's1', enabled: false });

    await sequenceService.updateStep('u1', 's1', { enabled: false });
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { stepId: 's1', status: 'PENDING' },
      data: { status: 'SKIPPED', skipReason: 'step_disabled' },
    });
  });

  it('deleting a step skips pending deliveries and shifts later steps', async () => {
    prisma.gongSequenceStep.findFirst.mockResolvedValue({ id: 's1', gongId: 'g1' });
    prisma.gongSequenceStep.findMany.mockResolvedValue([
      { id: 's1', order: 0, delayHours: 24, enabled: true },
      { id: 's2', order: 1, delayHours: 48, enabled: true },
    ]);
    prisma.gongSequenceStep.delete.mockResolvedValue({ id: 's1' });

    await sequenceService.deleteStep('u1', 's1');
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { stepId: 's1', status: 'PENDING' },
      data: { status: 'SKIPPED', skipReason: 'step_deleted' },
    });
    expect(prisma.gongSequenceStep.delete).toHaveBeenCalledWith({ where: { id: 's1' } });
    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(expect.stringContaining('status = \'PENDING\''), -24, 'u1', 's2');
  });
});

describe('S2 — quiet hours and bounded sweep', () => {
  it('computes quiet hours in the subscriber timezone and returns the next allowed hour', () => {
    expect(getLocalHour('America/New_York', new Date('2026-01-15T14:00:00Z'))).toBe(9);
    expect(isQuietHours('America/New_York', new Date('2026-01-15T02:00:00Z'))).toBe(true);
    expect(isQuietHours('America/New_York', new Date('2026-01-15T14:00:00Z'))).toBe(false);
    const next = nextOutsideQuietHours('UTC', new Date('2026-01-15T23:00:00Z'));
    expect(next.toISOString()).toBe('2026-01-16T08:00:00.000Z');
  });

  it('defers due deliveries during the recipient quiet window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T23:00:00Z'));
    prisma.sequenceDelivery.findMany.mockResolvedValue([makeDelivery()]);

    const summary = await sequenceService.processDueSequences(1);
    expect(summary).toEqual({ claimed: 1, sent: 0, deferred: 1, skipped: 0, failed: 0 });
    expect(mocks.email.sendEmailNow).not.toHaveBeenCalled();
    const deferCall = prisma.sequenceDelivery.updateMany.mock.calls.find((call: any) => call[0]?.data?.status === 'PENDING');
    expect(deferCall).toBeTruthy();
    expect(deferCall[0].data.dueAt.toISOString()).toBe('2026-01-16T08:00:00.000Z');
  });

  it('sends a due step with idempotency, sequence tracking, and marks it SENT', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
    prisma.sequenceDelivery.findMany.mockResolvedValue([makeDelivery()]);

    const summary = await sequenceService.processDueSequences(1);
    expect(summary).toEqual({ claimed: 1, sent: 1, deferred: 0, skipped: 0, failed: 0 });
    expect(mocks.email.sendEmailNow).toHaveBeenCalledTimes(1);
    const args = mocks.email.sendEmailNow.mock.calls[0];
    expect(args[1]).toBe('ada@example.com');
    expect(args[2]).toBe('Hello Ada');
    expect(args[4]).toContain('Hi Ada, check this out.');
    expect(args[4]).toContain('Manage Preferences:');
    expect(args[5]).toBe('tc_seq_d1');
    expect(args[8]).toMatch(/\/api\/public\/town-crier\/recipients\/unsubscribe\/unsubtok$/);
    expect(args[9]).toMatchObject({
      deliveryId: 'd1',
      recipientId: 'r1',
      userId: 'u1',
      idempotencyKey: 'seq_sub1_s1',
    });
    expect(prisma.sequenceDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: expect.objectContaining({ status: 'SENT', sentAt: expect.any(Date), error: null }),
    });
    expect(mocks.planGuard.recordEmailSent).toHaveBeenCalledWith('u1', 1);
  });

  it('stops a sequence when the lead has replied and skips all pending steps', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
    prisma.sequenceDelivery.findMany.mockResolvedValue([makeDelivery()]);
    prisma.lead.findUnique.mockResolvedValue({ status: 'REPLIED', outreachStatus: 'REPLIED', timezone: null });

    const summary = await sequenceService.processDueSequences(1);
    expect(summary.skipped).toBe(1);
    expect(mocks.email.sendEmailNow).not.toHaveBeenCalled();
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { id: 'd1', status: 'PROCESSING' },
      data: { status: 'SKIPPED', skipReason: 'replied' },
    });
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { subscriptionId: 'sub1', status: 'PENDING' },
      data: { status: 'SKIPPED', skipReason: 'replied' },
    });
  });

  it('skips unsubscribed recipients and cancels their remaining pending deliveries', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T12:00:00Z'));
    prisma.sequenceDelivery.findMany.mockResolvedValue([
      makeDelivery({
        recipient: {
          id: 'r1',
          email: 'ada@example.com',
          name: 'Ada',
          status: 'UNSUBSCRIBED',
          unsubscribeToken: 'unsubtok',
          metadata: { timezone: 'UTC' },
        },
      }),
    ]);

    const summary = await sequenceService.processDueSequences(1);
    expect(summary.skipped).toBe(1);
    expect(mocks.email.sendEmailNow).not.toHaveBeenCalled();
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { recipientId: 'r1', status: 'PENDING' },
      data: expect.objectContaining({ status: 'SKIPPED', skipReason: 'unsubscribed', unsubscribedAt: expect.any(Date) }),
    });
  });

  it('cancels pending deliveries and attributes unsubscribe to the latest sent step', async () => {
    prisma.sequenceDelivery.findFirst.mockResolvedValue({ id: 'sent-latest' });
    const count = await sequenceService.cancelPendingForRecipient('r1', 'unsubscribed');
    expect(count).toBe(1);
    expect(prisma.sequenceDelivery.updateMany).toHaveBeenCalledWith({
      where: { recipientId: 'r1', status: 'PENDING' },
      data: expect.objectContaining({ status: 'SKIPPED', skipReason: 'unsubscribed', unsubscribedAt: expect.any(Date) }),
    });
    expect(prisma.sequenceDelivery.update).toHaveBeenCalledWith({
      where: { id: 'sent-latest' },
      data: { unsubscribedAt: expect.any(Date) },
    });
  });
});

describe('S2 — sequence open and click tracking', () => {
  it('records sequence opens without touching legacy outbound email or lead activity rows', async () => {
    const token = encodeOpenToken({
      outboundEmailId: 'tc_seq_d1',
      deliveryId: 'd1',
      recipientId: 'r1',
      userId: 'u1',
    });
    prisma.sequenceDelivery.findUnique.mockResolvedValue({
      id: 'd1',
      sentAt: new Date(Date.now() - 60_000),
      openedAt: null,
    });
    const res: any = { setHeader: vi.fn(), end: vi.fn() };
    await trackOpen({ params: { token }, headers: { 'user-agent': 'Mozilla/5.0 (iPhone)' }, socket: {} } as any, res);
    await Promise.all(mocks.waits.splice(0));

    expect(prisma.sequenceDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { openedAt: expect.any(Date) },
    });
    expect(prisma.outboundEmail.findUnique).not.toHaveBeenCalled();
    expect(prisma.leadActivityEvent.create).not.toHaveBeenCalled();
  });

  it('records sequence clicks with click count and does not require an outbound email row', async () => {
    const token = encodeClickToken({
      outboundEmailId: 'tc_seq_d1',
      deliveryId: 'd1',
      recipientId: 'r1',
      userId: 'u1',
      targetUrl: 'https://example.com/offer',
    });
    prisma.sequenceDelivery.findUnique.mockResolvedValue({
      id: 'd1',
      userId: 'u1',
      recipientId: 'r1',
      sentAt: new Date(Date.now() - 60_000),
      clickedAt: null,
    });
    const res: any = { redirect: vi.fn() };
    await trackClick(
      { params: { token }, headers: { 'user-agent': 'Mozilla/5.0 (iPhone)' }, socket: {} } as any,
      res
    );
    expect(res.redirect).toHaveBeenCalledWith(302, 'https://example.com/offer');
    await Promise.all(mocks.waits.splice(0));
    expect(prisma.sequenceDelivery.update).toHaveBeenCalledWith({
      where: { id: 'd1' },
      data: { clickedAt: expect.any(Date), clickCount: { increment: 1 } },
    });
    expect(prisma.outboundEmail.findUnique).not.toHaveBeenCalled();
    expect(prisma.leadActivityEvent.create).not.toHaveBeenCalled();
  });
});
