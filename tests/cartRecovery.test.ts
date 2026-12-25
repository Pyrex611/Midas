import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    captureSession: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    blocklist: { findMany: vi.fn() },
    newsletterRecipient: { findUnique: vi.fn(), upsert: vi.fn() },
    lead: { findUnique: vi.fn() },
    gongSubscription: { upsert: vi.fn() },
    sender: { findFirst: vi.fn() },
    userSettings: { findUnique: vi.fn() },
  },
  sendEmailNow: vi.fn(),
  assertSubscriberCapacity: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/email.service', () => ({ emailService: { sendEmailNow: mocks.sendEmailNow } }));
vi.mock('../server/services/billing/planGuard.service', () => ({
  planGuardService: { assertSubscriberCapacity: mocks.assertSubscriberCapacity },
}));
vi.mock('../server/services/personalisation.service', () => ({
  personalisationService: { personalise: vi.fn((_l, s, b) => ({ subject: s, body: b })) },
}));
vi.mock('../server/services/sender.service', () => ({
  senderService: { ensureSenderDailyReset: vi.fn(async (id: string) => ({ id })) },
}));
vi.mock('../server/services/artifact.service', () => ({ artifactService: { getArtifactMapForUser: vi.fn(async () => ({})) } }));
vi.mock('../server/services/webhookDispatch.service', () => ({ webhookDispatchService: { dispatch: vi.fn(async () => {}) } }));

import { CaptureRecoveryService } from '../server/services/captureRecovery.service';

function session(overrides: Record<string, any> = {}) {
  return {
    id: 'sess_1',
    userId: 'u1',
    gongId: 'g1',
    email: 'shopper@example.com',
    partialData: { name: 'Sam' },
    status: 'RECOVERY_SENT',
    clientToken: 'ct_1',
    gong: {
      id: 'g1',
      slug: 'deals',
      name: 'Deals',
      cadence: 'weekly',
      tags: ['shop'],
      doubleOptInEnabled: false,
      dedicatedSender: null,
      ...(overrides.gong || {}),
    },
    ...overrides,
  };
}

describe('Cart recovery completion (F10)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.blocklist.findMany.mockResolvedValue([]);
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue(null);
    mocks.prisma.lead.findUnique.mockResolvedValue(null);
    mocks.prisma.newsletterRecipient.upsert.mockImplementation(async ({ where, create }) => ({ id: 'rec_1', ...create }));
    mocks.prisma.gongSubscription.upsert.mockResolvedValue({});
    mocks.prisma.captureSession.update.mockResolvedValue({});
    mocks.prisma.captureSession.updateMany.mockResolvedValue({ count: 1 });
    mocks.sendEmailNow.mockResolvedValue({ success: true });
    mocks.assertSubscriberCapacity.mockResolvedValue(undefined);
  });

  it('suppresses a blocklisted address without subscribing', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session());
    mocks.prisma.blocklist.findMany.mockResolvedValue([{ pattern: 'shopper@example.com', matchType: 'EMAIL' }]);

    const outcome = await new CaptureRecoveryService().completeRecoveryByToken('tok_1');

    expect(outcome).toMatchObject({ completed: false, suppressed: true });
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.gongSubscription.upsert).not.toHaveBeenCalled();
  });

  it('never resubscribes an unsubscribed recipient or bounced lead', async () => {
    const svc = new CaptureRecoveryService();
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session());
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue({
      id: 'rec_1', unsubscribeToken: 'tok', status: 'UNSUBSCRIBED', tags: [],
    });

    let outcome: any = await svc.completeRecoveryByToken('tok_1');
    expect(outcome).toMatchObject({ completed: false, suppressed: true });
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();

    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue(null);
    mocks.prisma.lead.findUnique.mockResolvedValue({ status: 'BOUNCED' });
    outcome = await svc.completeRecoveryByToken('tok_1');
    expect(outcome).toMatchObject({ completed: false, suppressed: true });
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
  });

  it('subscribes a valid shopper and marks the session recovered', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session());

    const outcome = await new CaptureRecoveryService().completeRecoveryByToken('tok_1', { name: 'Alex' });

    expect(outcome).toMatchObject({ completed: true, needsConfirmation: false });
    expect(mocks.prisma.captureSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'sess_1', status: 'RECOVERY_SENT' },
      data: expect.objectContaining({ status: 'COMPLETING' }),
    });
    expect(mocks.prisma.newsletterRecipient.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_email: { userId: 'u1', email: 'shopper@example.com' } },
        create: expect.objectContaining({ name: 'Alex', status: 'SUBSCRIBED', source: 'cart_recovery' }),
      })
    );
    expect(mocks.prisma.captureSession.update).toHaveBeenCalledWith({
      where: { id: 'sess_1' },
      data: expect.objectContaining({ status: 'RECOVERED' }),
    });
  });

  it('honours double opt-in: stores PENDING_CONFIRMATION and sends the confirm link', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(
      session({
        gong: {
          doubleOptInEnabled: true,
          dedicatedSender: {
            id: 'sender_1', localPart: 'news', displayName: 'News', status: 'active',
            domain: { domainName: 'news.example', status: 'active' },
          },
        },
      })
    );

    const outcome = await new CaptureRecoveryService().completeRecoveryByToken('tok_1');

    expect(outcome).toMatchObject({ completed: true, needsConfirmation: true });
    const upsertArg = mocks.prisma.newsletterRecipient.upsert.mock.calls[0][0];
    expect(upsertArg.create.status).toBe('PENDING_CONFIRMATION');
    expect(upsertArg.create.confirmationToken).toBeTruthy();
    expect(mocks.sendEmailNow).toHaveBeenCalledWith(
      expect.objectContaining({ domainName: 'news.example' }),
      'shopper@example.com',
      expect.stringContaining('Confirm your subscription'),
      expect.stringContaining('/api/public/town-crier/confirm/'),
      expect.any(String),
      'tc_doi_rec_1',
      'News'
    );
  });

  it('treats repeated completion of an already recovered session as idempotent', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session({ status: 'RECOVERED' }));

    const outcome: any = await new CaptureRecoveryService().completeRecoveryByToken('tok_1');

    expect(outcome).toMatchObject({ completed: true, alreadyCompleted: true });
    expect(mocks.prisma.captureSession.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.gongSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.captureSession.update).not.toHaveBeenCalled();
    expect(mocks.sendEmailNow).not.toHaveBeenCalled();
  });

  it('does not re-run side effects while another request is completing the session', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session({ status: 'COMPLETING' }));

    const outcome: any = await new CaptureRecoveryService().completeRecoveryByToken('tok_1');

    expect(outcome).toMatchObject({ completed: true, alreadyCompleted: true });
    expect(mocks.prisma.captureSession.updateMany).not.toHaveBeenCalled();
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
    expect(mocks.sendEmailNow).not.toHaveBeenCalled();
  });

  it('stops when a concurrent request wins the completion claim', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(
      session({ gong: { doubleOptInEnabled: true } })
    );
    mocks.prisma.captureSession.updateMany.mockResolvedValue({ count: 0 });

    const outcome: any = await new CaptureRecoveryService().completeRecoveryByToken('tok_1');

    expect(outcome).toMatchObject({ completed: true, alreadyCompleted: true });
    expect(mocks.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
    expect(mocks.prisma.gongSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.sendEmailNow).not.toHaveBeenCalled();
  });

  it('reverts the completion claim when a side effect fails', async () => {
    mocks.prisma.captureSession.findUnique.mockResolvedValue(session());
    mocks.prisma.newsletterRecipient.upsert.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(new CaptureRecoveryService().completeRecoveryByToken('tok_1')).rejects.toThrow('database unavailable');

    const revertCall = mocks.prisma.captureSession.updateMany.mock.calls.at(-1)?.[0];
    expect(revertCall).toEqual({
      where: { id: 'sess_1', status: 'COMPLETING' },
      data: { status: 'RECOVERY_SENT' },
    });
  });
});
