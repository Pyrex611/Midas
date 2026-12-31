import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn() },
    subscription: { upsert: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    blocklist: { findMany: vi.fn().mockResolvedValue([]) },
    gong: { findFirst: vi.fn().mockResolvedValue(null) },
    newsletterRecipient: { createMany: vi.fn().mockResolvedValue({ count: 2 }), count: vi.fn().mockResolvedValue(0) },
    referralProfile: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    referralConversion: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    partnerPayoutLedger: { create: vi.fn().mockResolvedValue({}), updateMany: vi.fn().mockResolvedValue({}) },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import { RefugeeMigratorService } from '../server/services/refugeeMigrator.service';
import { ReferralService } from '../server/services/referral.service';
import { PlanGuardService } from '../server/services/billing/planGuard.service';

describe('Sprint 4: Refugee Migrator Suppression Hygiene, Affiliates & GitHub PR Gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.newsletterRecipient.count.mockResolvedValue(0);
    mocks.prismaMock.blocklist.findMany.mockResolvedValue([]);
  });

  it('preserves unsubscribed and cleaned Mailchimp contacts during CSV migration', async () => {
    mocks.prismaMock.newsletterRecipient.createMany.mockResolvedValue({ count: 3 });

    const migrator = new RefugeeMigratorService();
    const csv = [
      'Email Address,First Name,Status,Tags',
      'active@acme.com,Alex,subscribed,"vip,beta"',
      'optedout@acme.com,Sam,unsubscribed,""',
      'bounced@acme.com,Pat,cleaned,""',
    ].join('\n');

    const res = await migrator.importFromCsv({
      userId: 'u_1',
      source: 'mailchimp',
      csvText: csv,
      targetMode: 'TOWN_CRIER',
    });

    expect(res.activeCount).toBe(1);
    expect(res.suppressedPreserved).toBe(2);
    expect(mocks.prismaMock.newsletterRecipient.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({ email: 'active@acme.com', status: 'SUBSCRIBED' }),
          expect.objectContaining({ email: 'optedout@acme.com', status: 'UNSUBSCRIBED' }),
          expect.objectContaining({ email: 'bounced@acme.com', status: 'BOUNCED' }),
        ]),
      })
    );
  });

  it('credits 30% recurring commission to Creator Partner ledger on paid conversion', async () => {
    mocks.prismaMock.referralConversion.findUnique.mockResolvedValue({
      id: 'conv_1',
      referrerUserId: 'ref_owner',
      referredUserId: 'new_user',
      bonusGranted: false,
    });
    mocks.prismaMock.referralProfile.findUnique.mockResolvedValue({
      id: 'prof_1',
      userId: 'ref_owner',
      commissionRatePct: 30,
    });

    const svc = new ReferralService();
    await svc.recordPaidConversion({
      referredUserId: 'new_user',
      dodoPaymentId: 'pay_999',
      grossAmountCents: 3500,
    });

    expect(mocks.prismaMock.partnerPayoutLedger.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          referrerUserId: 'ref_owner',
          grossAmountCents: 3500,
          commissionCents: 1050,
          status: 'PENDING_CLEARANCE',
        }),
      })
    );
  });

  it('gates integration presets by plan: Scout gets newsletter only, Chief gets blog and custom', async () => {
    const guard = new PlanGuardService();
    await expect(guard.assertIntegrationPresetAccess('u_scout', 'newsletter_modal')).resolves.toBeDefined();

    const blocked = await guard.assertIntegrationPresetAccess('u_scout', 'blog_with_newsletter').catch((e) => e);
    expect(blocked.message).toMatch(/Chief \(\$35\/mo\)/);
    expect(blocked.status).toBe(403);
    await expect(guard.assertIntegrationPresetAccess('u_scout', 'custom')).rejects.toMatchObject({ status: 403 });

    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'CHIEF',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });
    await expect(guard.assertIntegrationPresetAccess('u_chief', 'blog')).resolves.toBeDefined();
    await expect(guard.assertIntegrationPresetAccess('u_chief', 'blog_with_newsletter')).resolves.toBeDefined();
    await expect(guard.assertIntegrationPresetAccess('u_chief', 'custom')).resolves.toBeDefined();
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });
    await expect(guard.assertIntegrationPresetAccess('u_scout', 'blog')).rejects.toMatchObject({ status: 403 });
  });
});