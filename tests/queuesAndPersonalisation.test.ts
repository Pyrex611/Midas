import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PersonalisationService } from '../server/services/personalisation.service';
import { inferTimezoneFromEmailOrMeta } from '../server/utils/timezone';
import { ComplianceService } from '../server/services/compliance.service';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    pendingEmail: {
      findMany: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      delete: vi.fn().mockResolvedValue({}),
    },
    userSettings: { findUnique: vi.fn() },
    outboundEmail: {
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    campaign: { update: vi.fn().mockResolvedValue({}) },
    lead: { update: vi.fn().mockResolvedValue({}) },
    leadActivityEvent: { create: vi.fn().mockResolvedValue({}) },
    draft: { update: vi.fn().mockResolvedValue({}) },
    sender: { update: vi.fn().mockResolvedValue({}) },
    user: { findUnique: vi.fn() },
    subscription: {
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    blocklist: { findMany: vi.fn().mockResolvedValue([]) },
  },
  sendEmailNowMock: vi.fn(),
  ensureResetMock: vi.fn(),
  getArtifactMapMock: vi.fn(),
  processDueEventsMock: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));
vi.mock('../server/services/email.service', () => ({
  emailService: { sendEmailNow: mocks.sendEmailNowMock },
}));
vi.mock('../server/services/sender.service', () => ({
  senderService: { ensureSenderDailyReset: mocks.ensureResetMock },
}));
vi.mock('../server/services/artifact.service', () => ({
  artifactService: { getArtifactMapForUser: mocks.getArtifactMapMock },
}));
vi.mock('../server/services/eventTrigger.service', () => ({
  eventTriggerService: { processDueEventDispatches: mocks.processDueEventsMock },
}));

import { EmailQueueService } from '../server/services/emailQueue.service';
import { PlanGuardService } from '../server/services/billing/planGuard.service';

describe('Personalisation & Delimiter Separation', () => {
  it('interpolates variables, fallbacks, artifacts, Spintax, and Manage Preferences footer without stripping single-brace variables', () => {
    const svc = new PersonalisationService();
    const res = svc.personalise(
      { name: 'Sarah Chen', company: '' },
      '{Quick|Fast} question for {{firstName|there}}',
      '{Hi|Hey} {{name}}, saw your role at {{company|your team}}. Deck: {{artifact:deck}}',
      null,
      'Alex',
      'https://midas.test/unsub/abc',
      {
        companyName: 'Pyrexx',
        physicalAddress: '100 Market St, SF',
        managePreferencesUrl: 'https://midas.test/p/abc',
        artifacts: {
          deck: { url: 'https://cdn.test/deck.pdf', type: 'DOCUMENT', title: 'Deck' },
        },
      }
    );

    expect(['Quick question for Sarah', 'Fast question for Sarah']).toContain(res.subject);
    expect(res.body).toContain('Sarah Chen, saw your role at your team.');
    expect(res.body).toContain('https://cdn.test/deck.pdf');
    expect(res.body).toContain('Manage Preferences: https://midas.test/p/abc');
    expect(res.body).toContain('Unsubscribe: https://midas.test/unsub/abc');
    expect(res.body).not.toContain('{{');
  });
});

describe('Timezone Inference & Compliance Permutations', () => {
  it('infers recipient IANA timezones from enriched metadata and corporate TLDs', () => {
    expect(inferTimezoneFromEmailOrMeta('ceo@london-firm.co.uk')).toBe('Europe/London');
    expect(inferTimezoneFromEmailOrMeta('ops@clinic.com.ng')).toBe('Africa/Lagos');
    expect(inferTimezoneFromEmailOrMeta('hi@global.io', { country: 'DE' })).toBe('Europe/Berlin');
    expect(inferTimezoneFromEmailOrMeta('hi@acme.com')).toBeNull();
  });

  it('calculates Spintax permutation counts and detects spam triggers', () => {
    const comp = new ComplianceService();
    expect(comp.calculateSpintaxPermutations('{Hi|Hey|Hello} {{name}}, {quick|fast} note')).toBe(6);
    expect(comp.scanSpamTriggers('Claim your 100% free cash bonus!')).toContain('100% free');
  });
});

describe('EmailQueueService Multi-Sender Rotation & PlanGuard Atomicity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.blocklist.findMany.mockResolvedValue([]);
    mocks.prismaMock.pendingEmail.update.mockResolvedValue({});
    mocks.prismaMock.pendingEmail.updateMany.mockResolvedValue({ count: 1 });
    mocks.prismaMock.pendingEmail.delete.mockResolvedValue({});
    mocks.prismaMock.outboundEmail.update.mockResolvedValue({});
    mocks.prismaMock.campaign.update.mockResolvedValue({});
    mocks.prismaMock.lead.update.mockResolvedValue({});
    mocks.prismaMock.leadActivityEvent.create.mockResolvedValue({});
    mocks.prismaMock.draft.update.mockResolvedValue({});
    mocks.prismaMock.sender.update.mockResolvedValue({});
    mocks.prismaMock.subscription.update.mockResolvedValue({});
  });

  it('rotates across 2 active senders within a single sweep without colliding on sender 0 cooldown', async () => {
    const s1 = {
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
    const s2 = {
      id: 'sender_2',
      domainId: 'dom_2',
      localPart: 'sam',
      displayName: 'Sam',
      status: 'active',
      dailyLimit: 30,
      sentCountToday: 0,
      lastDispatchedAt: null,
      domain: { id: 'dom_2', domainName: 'b.io', status: 'active', espProvider: 'smtp' },
    };

    const campaignObj = {
      id: 'camp_1',
      status: 'ACTIVE',
      lastDomainIndex: 0,
      timezone: 'UTC',
      activeStartHour: null,
      activeEndHour: null,
      useRecipientTimezone: false,
      senderName: 'Team',
      reference: null,
      senderLinks: [{ sender: s1 }, { sender: s2 }],
    };

    mocks.prismaMock.$executeRaw.mockResolvedValue(0);
    mocks.prismaMock.$transaction.mockResolvedValue(['pe_1', 'pe_2']);
    mocks.prismaMock.pendingEmail.findMany.mockResolvedValue([
      {
        id: 'pe_1',
        userId: '00000000-0000-0000-0000-000000000001',
        campaignId: 'camp_1',
        leadId: 'lead_1',
        draftId: 'draft_1',
        subject: 'Hi',
        body: 'Body 1',
        campaign: campaignObj,
        lead: { id: 'lead_1', email: 'l1@test.com', name: 'Lead 1', status: 'NEW', unsubscribeToken: 'tok1' },
        preferredSender: null,
      },
      {
        id: 'pe_2',
        userId: '00000000-0000-0000-0000-000000000001',
        campaignId: 'camp_1',
        leadId: 'lead_2',
        draftId: 'draft_1',
        subject: 'Hi',
        body: 'Body 2',
        campaign: campaignObj,
        lead: { id: 'lead_2', email: 'l2@test.com', name: 'Lead 2', status: 'NEW', unsubscribeToken: 'tok2' },
        preferredSender: null,
      },
    ]);

    mocks.ensureResetMock.mockImplementation(async (id: string) => (id === 'sender_1' ? { ...s1 } : { ...s2 }));
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.userSettings.findUnique.mockResolvedValue({ sendLimit: null, sendPeriod: null, physicalAddress: '100 Market St, San Francisco, CA' });
    mocks.prismaMock.outboundEmail.count.mockResolvedValue(0);
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ id: 'claimed' }]);
    mocks.getArtifactMapMock.mockResolvedValue({});
    mocks.prismaMock.outboundEmail.create.mockImplementation(async ({ data }: any) => ({ id: `oe_${data.leadId}` }));
    mocks.sendEmailNowMock.mockResolvedValue({ success: true, messageId: 'mg_123' });
    mocks.processDueEventsMock.mockResolvedValue({ claimed: 0, sent: 0, failed: 0 });

    const queue = new EmailQueueService();
    const res = await queue.processQueue();

    expect(res.claimed).toBe(2);
    expect(res.sent).toBe(2);
    expect(res.deferred).toBe(0);
    expect(mocks.sendEmailNowMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ senderLocalPart: 'alex' }),
      'l1@test.com',
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      undefined,
      expect.any(String),
      expect.any(Object),
      expect.any(Object)
    );
    expect(mocks.sendEmailNowMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ senderLocalPart: 'sam' }),
      'l2@test.com',
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.any(String),
      undefined,
      expect.any(String),
      expect.any(Object),
      expect.any(Object)
    );
  });

  it('rejects AI credit exhaustion atomically for non-admins while bypassing for isAdmin', async () => {
    const guard = new PlanGuardService();
    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 25,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.$queryRaw.mockResolvedValueOnce([]);

    await expect(guard.consumeAiCredits('00000000-0000-0000-0000-000000000002', 1, false)).rejects.toThrow(
      /Monthly AI credit allowance/
    );

    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: true });
    mocks.prismaMock.subscription.upsert.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 999,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.subscription.update.mockResolvedValueOnce({});

    await expect(guard.consumeAiCredits('00000000-0000-0000-0000-000000000001', 5, false)).resolves.toBeUndefined();
  });
});