import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    lead: { findMany: vi.fn(), createMany: vi.fn() },
    blocklist: { findMany: vi.fn(), upsert: vi.fn() },
    uploadJob: { create: vi.fn() },
    campaign: { findFirst: vi.fn() },
  },
  resolveMx: vi.fn(),
  trackEvent: vi.fn(),
  reconcile: vi.fn(),
  planGuard: { assertLeadCapacity: vi.fn() },
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('dns', () => ({ default: { promises: { resolveMx: m.resolveMx } } }));
vi.mock('../server/lib/track', () => ({ trackEvent: m.trackEvent, trackFirstEvent: vi.fn() }));
vi.mock('../server/services/queueReconciliation.service', () => ({ reconcileCampaignQueue: m.reconcile }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: m.planGuard }));
vi.mock('../server/services/verification', () => ({ verificationService: { isAvailable: () => false } }));
vi.mock('../server/config/logger', () => ({ logger: m.logger }));

import { leadIntakeService } from '../server/services/leadIntake.service';
import { bulkAddBlocklist } from '../server/controllers/lead.controller';

function mockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = vi.fn((code: number) => { res.statusCode = code; return res; });
  res.json = vi.fn((body: any) => { res.body = body; return res; });
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.blocklist.findMany.mockResolvedValue([{ pattern: 'blocked.test', scope: 'all' }]);
  m.prisma.lead.findMany.mockResolvedValue([{ email: 'existing@acme.test' }]);
  m.prisma.campaign.findFirst.mockResolvedValue({ id: 'camp1' });
  m.prisma.lead.createMany.mockImplementation(async ({ data }: any) => ({ count: data.length }));
  m.prisma.uploadJob.create.mockResolvedValue({ id: 'job1' });
  m.prisma.blocklist.upsert.mockImplementation(async ({ create }: any) => ({ id: 'blk', ...create }));
  m.planGuard.assertLeadCapacity.mockResolvedValue(undefined);
  m.resolveMx.mockResolvedValue([{ exchange: 'mx.acme.test', priority: 10 }]);
});

describe('Pyro intake pass-through and outcomes', () => {
  it('imports passthrough customAttributes, supports roleAddressMode skip and returns exact row outcomes', async () => {
    const rows = [
      {
        email: 'Jane@Acme.test',
        name: 'Jane Doe',
        company: 'Acme Clinic',
        position: 'Owner',
        customAttributes: { source: 'pyro', externalId: 'lead_1', pyro: { leadId: 'lead_1', personnelId: 'p_1', score: 91, niche: 'dental' } },
      },
      { email: 'info@acme.test', name: 'Front Desk', company: 'Acme Clinic', position: 'Manager' },
      { email: 'existing@acme.test', name: 'Existing', company: 'Acme Clinic', position: '' },
      { email: 'blocked@blocked.test', name: 'Blocked', company: 'Spam', position: '' },
      { email: 'not-an-email', name: 'Invalid', company: 'Bad', position: '' },
    ];
    const result = await leadIntakeService.import('u1', {
      rows,
      mapping: { email: 'email', nameMode: 'single', nameCol: 'name', companyCol: 'company', positionCol: 'position' },
      campaignId: 'camp1',
      roleAddressMode: 'skip',
      filename: 'pyro-export-exp_1.json',
    });

    expect(result.imported).toBe(1);
    expect(result.importedEmails).toEqual(['jane@acme.test']);
    expect(result.skipped).toMatchObject({
      blockedEmails: ['blocked@blocked.test'],
      duplicateInFileEmails: [],
      roleAddressEmails: ['info@acme.test'],
      alreadyInWorkspaceEmails: ['existing@acme.test'],
      invalidRows: 1,
    });
    const inserted = m.prisma.lead.createMany.mock.calls[0][0].data;
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      email: 'jane@acme.test',
      campaignId: 'camp1',
      outreachStatus: 'PENDING',
      customAttributes: { source: 'pyro', externalId: 'lead_1', pyro: { leadId: 'lead_1', personnelId: 'p_1', score: 91, niche: 'dental' } },
    });
    expect(m.prisma.uploadJob.create.mock.calls[0][0].data.filename).toBe('pyro-export-exp_1.json');
  });

  it('captures flat pyro_* passthrough columns into customAttributes.pyro', async () => {
    const rows = [
      {
        email: 'doc@clinic.test',
        name: 'Dr Clinic',
        company: 'Clinic',
        position: 'Owner',
        pyro_lead_id: 'lead_9',
        pyro_personnel_id: 'p_9',
        score: 77,
        niche: 'ortho',
        source: 'pyro',
      },
    ];
    const result = await leadIntakeService.import('u1', {
      rows,
      mapping: { email: 'email', nameMode: 'single', nameCol: 'name', companyCol: 'company', positionCol: 'position' },
    });
    expect(result.imported).toBe(1);
    const attrs = m.prisma.lead.createMany.mock.calls[0][0].data[0].customAttributes;
    expect(attrs).toMatchObject({ source: 'pyro', pyro: { leadId: 'lead_9', personnelId: 'p_9', score: 77, niche: 'ortho' } });
  });
});

describe('bulk suppression sync', () => {
  it('upserts normalized blocklist entries in one request and skips empty values', async () => {
    const req: any = {
      user: { id: 'u1' },
      body: {
        entries: [
          { pattern: '@Spam.test', scope: 'all', reason: 'pyro_suppression' },
          { pattern: 'spam.test', scope: 'all', reason: 'duplicate' },
          { pattern: 'news.example', scope: 'newsletter' },
          { pattern: '', scope: 'all' },
        ],
      },
    };
    const res = mockRes();
    await bulkAddBlocklist(req, res, vi.fn());
    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({ success: true, upserted: 2, skipped: 1 });
    expect(m.prisma.blocklist.upsert).toHaveBeenCalledTimes(2);
    expect(m.prisma.blocklist.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_pattern_scope: { userId: 'u1', pattern: 'spam.test', scope: 'all' } },
    }));
  });
});
