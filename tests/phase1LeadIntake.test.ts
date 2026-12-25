import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    lead: { findMany: vi.fn(), createMany: vi.fn() },
    blocklist: { findMany: vi.fn() },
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

import {
  isRoleAddress,
  suggestIntakeMapping,
  leadIntakeService,
} from '../server/services/leadIntake.service';

const MESSY_CSV = `email,name,company,title
jane@acme.test,  JANE   DOE ,Acme,Founder
JANE@acme.test,Jane Duplicate,Acme,
info@acme.test,,Acme,
existing@acme.test,Existing Person,Acme,
bad-email,No Email,Acme,
blocked@spam.test,Blocked Person,Spam,
bob@nomx.test,BOB SMITH,NoMx,CEO`;

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.blocklist.findMany.mockResolvedValue([{ pattern: 'spam.test' }]);
  m.prisma.lead.findMany.mockResolvedValue([{ email: 'existing@acme.test' }]);
  m.prisma.campaign.findFirst.mockResolvedValue({ id: 'camp1' });
  m.prisma.lead.createMany.mockImplementation(async ({ data }: any) => ({ count: data.length }));
  m.prisma.uploadJob.create.mockResolvedValue({ id: 'job1' });
  m.planGuard.assertLeadCapacity.mockResolvedValue(undefined);
  m.resolveMx.mockImplementation(async (domain: string) => {
    if (domain === 'acme.test') return [{ exchange: 'mx.acme.test', priority: 10 }];
    throw { code: 'ENOTFOUND' };
  });
});

describe('lead intake cleanup (A5)', () => {
  it('flags role addresses and suggests mappings from messy headers', () => {
    expect(isRoleAddress('Info@Acme.test')).toBe(true);
    expect(isRoleAddress('sales@acme.test')).toBe(true);
    expect(isRoleAddress('jane@acme.test')).toBe(false);

    const mapping = suggestIntakeMapping(['Work Email', 'First Name', 'Last Name', 'Company Name', 'Job Title']);
    expect(mapping).toMatchObject({
      email: 'Work Email',
      nameMode: 'split',
      firstNameCol: 'First Name',
      lastNameCol: 'Last Name',
      companyCol: 'Company Name',
      positionCol: 'Job Title',
    });
  });

  it('previews a messy list with duplicates, invalid rows, shared inboxes, MX checks and cleaned names', async () => {
    const preview = await leadIntakeService.preview('u1', { csvText: MESSY_CSV, filename: 'messy.csv' });

    expect(preview.summary).toMatchObject({
      totalRows: 7,
      invalidRows: 1,
      blocked: 1,
      duplicatesInFile: 1,
      alreadyInWorkspace: 1,
      roleAddresses: 1,
      noMailServer: 1,
    });
    // jane, info, bob are importable; existing is already present; duplicate/invalid/blocked removed.
    expect(preview.summary.validRows).toBe(4);
    expect(preview.summary.importableRows).toBe(3);
    expect(preview.summary.namesCleaned).toBe(2);
    expect(preview.roleAddressSamples.map((r) => r.email)).toContain('info@acme.test');
    expect(preview.mailServers.checked).toBe(2);
    expect(preview.mailServers.withMx).toBe(1);
    expect(preview.mailServers.withoutMx).toBe(1);

    const jane = preview.rows.find((r) => r.email === 'jane@acme.test');
    expect(jane).toMatchObject({ name: 'Jane Doe', company: 'Acme', position: 'Founder', roleAddress: false, hasMailServer: true });
    const info = preview.rows.find((r) => r.email === 'info@acme.test');
    expect(info?.roleAddress).toBe(true);
    const bob = preview.rows.find((r) => r.email === 'bob@nomx.test');
    expect(bob).toMatchObject({ name: 'Bob Smith', hasMailServer: false });
    expect(preview.rows.some((r) => r.email === 'existing@acme.test')).toBe(false);
  });

  it('imports only clean, new rows and records a completed summary job', async () => {
    const result = await leadIntakeService.import('u1', { csvText: MESSY_CSV, campaignId: 'camp1', filename: 'messy.csv' });

    expect(result.imported).toBe(3);
    expect(result.campaignId).toBe('camp1');
    expect(result.jobId).toBe('job1');
    expect(result.summary).toMatchObject({ importableRows: 3, duplicatesInFile: 1, alreadyInWorkspace: 1, invalidRows: 1, blocked: 1, roleAddresses: 1, noMailServer: 1 });

    expect(m.planGuard.assertLeadCapacity).toHaveBeenCalledWith('u1', 3);
    const inserted = m.prisma.lead.createMany.mock.calls[0][0].data;
    const emails = inserted.map((row: any) => row.email);
    expect(emails).toEqual(['jane@acme.test', 'info@acme.test', 'bob@nomx.test']);
    expect(inserted.find((r: any) => r.email === 'jane@acme.test')).toMatchObject({ name: 'Jane Doe', company: 'Acme', position: 'Founder', campaignId: 'camp1', outreachStatus: 'PENDING' });
    expect(inserted.find((r: any) => r.email === 'bob@nomx.test')).toMatchObject({ name: 'Bob Smith', position: 'CEO' });

    const jobData = m.prisma.uploadJob.create.mock.calls[0][0].data;
    expect(jobData).toMatchObject({ status: 'COMPLETED', validLeads: 3, invalidLeads: 1, blockedLeads: 1, duplicates: 2, campaignId: 'camp1' });

    expect(m.trackEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', event: 'leads_added', source: 'lead_intake' }));
    expect(m.reconcile).toHaveBeenCalledWith('camp1', 'u1');
  });

  it('imports a messy 500-row list with an accurate summary', async () => {
    const lines = ['email,name,company'];
    for (let i = 1; i <= 450; i++) lines.push(`person${i}@acme.test,  person${i}   test ,Acme`);
    const rolePrefixes = ['info', 'sales', 'support', 'admin', 'billing', 'hello', 'contact', 'team', 'office', 'marketing', 'hr', 'jobs', 'press', 'legal', 'help'];
    for (const prefix of rolePrefixes) lines.push(`${prefix}@acme.test,,Acme`);
    for (let i = 1; i <= 15; i++) lines.push(`person${i}@acme.test,Duplicate,Acme`);
    for (let i = 1; i <= 10; i++) lines.push(`not-an-email-${i},Bad,None`);
    for (let i = 1; i <= 10; i++) lines.push(`nomx${i}@nomx.test,  nomx   ${i} ,NoMx`);
    expect(lines.length - 1).toBe(500);

    const preview = await leadIntakeService.preview('u1', { csvText: lines.join('\n'), filename: 'messy-500.csv' });
    expect(preview.summary).toMatchObject({
      totalRows: 500,
      validRows: 475,
      importableRows: 475,
      invalidRows: 10,
      duplicatesInFile: 15,
      alreadyInWorkspace: 0,
      roleAddresses: 15,
      noMailServer: 10,
    });
    expect(preview.summary.namesCleaned).toBeGreaterThan(0);
    expect(preview.mailServers).toMatchObject({ checked: 2, withMx: 1, withoutMx: 1 });
    expect(preview.rows.length).toBeLessThanOrEqual(50);

    const result = await leadIntakeService.import('u1', { csvText: lines.join('\n'), filename: 'messy-500.csv' });
    expect(result.imported).toBe(475);
    expect(result.summary).toMatchObject({ totalRows: 500, importableRows: 475, duplicatesInFile: 15, invalidRows: 10, roleAddresses: 15, noMailServer: 10 });
    expect(m.planGuard.assertLeadCapacity).toHaveBeenCalledWith('u1', 475);
    const inserted = m.prisma.lead.createMany.mock.calls[0][0].data;
    expect(inserted).toHaveLength(475);
    expect(new Set(inserted.map((row: any) => row.email)).size).toBe(475);
  });

  it('rejects malformed lists with plain messages', async () => {
    await expect(leadIntakeService.preview('u1', { csvText: 'not a csv with no commas' })).rejects.toThrow(/No rows were found/);
    await expect(leadIntakeService.preview('u1', { csvText: 'email,name\n,No Email' })).rejects.toThrow(/No usable email addresses/);
  });
});
