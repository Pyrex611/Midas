import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import prisma from '../../server/lib/prisma';
import { probeIntegrationDatabase, createTestUser, uniqueSuffix } from './helpers';

const sendEmailNowMock = vi.hoisted(() => vi.fn());

vi.mock('../../server/services/email.service', () => ({
  emailService: { sendEmailNow: sendEmailNowMock },
}));

const db = await probeIntegrationDatabase();
const describeDb = db.ready ? describe : describe.skip;

let userId = '';
let pendingId = '';

beforeAll(async () => {
  if (!db.ready) return;
  sendEmailNowMock.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return { success: true, messageId: 'smtp_integration_1' };
  });
});

afterAll(async () => {
  if (userId) {
    await prisma.user.delete({ where: { id: userId } }).catch(() => {});
  }
});

describeDb('database-backed send claiming', () => {
  it('claims a pending email once under concurrent sweeps and records a single outbound send', async () => {
    const created = await createTestUser(prisma, 'queue');
    userId = created.user.id;
    const suffix = uniqueSuffix('queue');
    const domainName = `${suffix}.example.test`;

    await prisma.userSettings.create({
      data: { userId, physicalAddress: '100 Market Street, San Francisco, CA 94105' },
    });
    await prisma.subscription.create({
      data: { userId, plan: 'SCOUT', status: 'ACTIVE' },
    });
    const domain = await prisma.domain.create({
      data: { userId, domainName, status: 'active', espProvider: 'smtp' },
    });
    const sender = await prisma.sender.create({
      data: {
        userId,
        domainId: domain.id,
        localPart: 'alex',
        displayName: 'Alex',
        status: 'active',
        dailyLimit: 30,
        sentCountToday: 0,
      },
    });
    const campaign = await prisma.campaign.create({
      data: { userId, name: 'Queue Integration Campaign', status: 'ACTIVE', senderName: 'Alex' },
    });
    await prisma.campaignSender.create({ data: { campaignId: campaign.id, senderId: sender.id } });
    const lead = await prisma.lead.create({
      data: {
        userId,
        name: 'Queue Lead',
        email: `${suffix}@example.test`,
        status: 'NEW',
        outreachStatus: 'PENDING',
        campaignId: campaign.id,
      },
    });
    const draft = await prisma.draft.create({
      data: {
        userId,
        campaignId: campaign.id,
        subject: 'Quick question for {{name}}',
        body: 'Hi {{name}}, would this be useful?',
        tone: 'professional',
        useCase: 'initial',
      },
    });
    const pending = await prisma.pendingEmail.create({
      data: {
        userId,
        campaignId: campaign.id,
        leadId: lead.id,
        draftId: draft.id,
        subject: draft.subject,
        body: draft.body,
        status: 'PENDING',
        priority: 1,
        scheduledAt: new Date(),
      },
    });
    pendingId = pending.id;

    const { EmailQueueService } = await import('../../server/services/emailQueue.service');
    const service = new EmailQueueService();
    const results = await Promise.all([service.processQueue(), service.processQueue()]);
    const totalClaimed = results.reduce((sum, r) => sum + r.claimed, 0);
    const totalSent = results.reduce((sum, r) => sum + r.sent, 0);

    expect(totalClaimed).toBe(1);
    expect(totalSent).toBe(1);
    expect(sendEmailNowMock).toHaveBeenCalledTimes(1);
    expect(sendEmailNowMock.mock.calls[0][1]).toBe(lead.email);

    expect(await prisma.pendingEmail.findUnique({ where: { id: pending.id } })).toBeNull();
    const sent = await prisma.outboundEmail.findFirst({
      where: { userId, leadId: lead.id, isIncoming: false },
    });
    expect(sent?.status).toBe('SENT');
    expect(sent?.messageId).toBe('smtp_integration_1');
    expect(sent?.idempotencyKey).toBe(pending.id);

    const third = await service.processQueue();
    expect(third.sent).toBe(0);
    expect(sendEmailNowMock).toHaveBeenCalledTimes(1);
    expect(pendingId).toBe(pending.id);
  });
});
