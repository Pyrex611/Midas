import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  intakeImport: vi.fn(),
}));

vi.mock('../server/services/leadIntake.service', async () => {
  const actual = await vi.importActual<any>('../server/services/leadIntake.service');
  return {
    ...actual,
    leadIntakeService: { import: mocks.intakeImport, preview: vi.fn() },
  };
});

import { mapPyroExport, importPyroExport } from '../server/services/pyroImport.service';
import { leadIntakeService } from '../server/services/leadIntake.service';

const payload = {
  source: 'pyro',
  exportId: 'exp_1',
  campaignId: 'camp_1',
  leads: [
    {
      id: 'lead_1',
      name: 'Bright Smile Clinic',
      niche: 'dental',
      score: 91,
      domain: 'brightsmile.test',
      phone_e164: '+15550001',
      city: 'Austin',
      state: 'TX',
      personnel: [
        { id: 'p_1', full_name: 'Dr. Jane Doe', title: 'Owner', direct_email: 'Jane@BrightSmile.test', phone: '+15550002' },
        { id: 'p_2', full_name: 'Front Desk', title: 'Manager', direct_email: 'info@brightsmile.test' },
      ],
      decision_maker: { email: 'jane@brightsmile.test', name: 'Duplicate Jane' },
    },
    {
      id: 'lead_2',
      name: 'No Contact Clinic',
      personnel: [{ id: 'p_3', full_name: 'No Email', direct_email: '' }],
    },
    {
      id: 'lead_3',
      name: 'Role Only Clinic',
      email: 'sales@roleonly.test',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Pyro export adapter', () => {
  it('maps contact-level rows with pyro custom attributes, dedupes and skips role addresses by default', () => {
    const { rows, skipped } = mapPyroExport(payload as any);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      email: 'jane@brightsmile.test',
      name: 'Dr. Jane Doe',
      company: 'Bright Smile Clinic',
      position: 'Owner',
    });
    expect(rows[0].customAttributes).toMatchObject({
      source: 'pyro',
      externalId: 'lead_1',
      pyro: { leadId: 'lead_1', personnelId: 'p_1', exportId: 'exp_1', score: 91, niche: 'dental', domain: 'brightsmile.test', city: 'Austin', state: 'TX' },
    });
    expect(skipped.roleAddresses).toBeGreaterThanOrEqual(2);
    expect(skipped.noEmail + skipped.leadsWithoutContact).toBeGreaterThanOrEqual(1);
    expect(skipped.duplicateInPayload).toBe(1);
  });

  it('allows role addresses when explicitly requested', () => {
    const { rows, skipped } = mapPyroExport({ ...payload, roleAddressMode: 'allow' } as any);
    expect(rows.map((r) => r.email)).toEqual(['jane@brightsmile.test', 'info@brightsmile.test', 'sales@roleonly.test']);
    expect(skipped.roleAddresses).toBe(0);
  });

  it('forwards mapped rows to lead intake with campaign, role policy and export filename', async () => {
    mocks.intakeImport.mockResolvedValue({
      imported: 1,
      importedEmails: ['jane@brightsmile.test'],
      campaignId: 'camp_1',
      jobId: 'job_1',
      summary: { totalRows: 1, validRows: 1, importableRows: 1, invalidRows: 0, duplicatesInFile: 0, alreadyInWorkspace: 0, blocked: 0, roleAddresses: 0, noMailServer: 0, namesCleaned: 0 },
      skipped: { blockedEmails: ['blocked@x.test'], duplicateInFileEmails: [], roleAddressEmails: [], alreadyInWorkspaceEmails: [], invalidRows: 0 },
    });

    const result = await importPyroExport('u1', payload as any);
    expect(leadIntakeService.import).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        campaignId: 'camp_1',
        roleAddressMode: 'skip',
        filename: 'pyro-export-exp_1.json',
        mapping: { email: 'email', nameMode: 'single', nameCol: 'name', companyCol: 'company', positionCol: 'position' },
      })
    );
    expect(result).toMatchObject({ source: 'pyro', exportId: 'exp_1', imported: 1, campaignId: 'camp_1', jobId: 'job_1' });
    expect(result.skipped.blockedEmails).toEqual(['blocked@x.test']);
    expect(result.skipped.roleAddresses).toBeGreaterThanOrEqual(2);
  });

  it('returns skipped counts instead of failing when no contact has an email', async () => {
    const result = await importPyroExport('u1', { source: 'pyro', exportId: 'exp_empty', leads: [{ id: 'l1', name: 'Clinic', email: 'info@clinic.test' }] } as any);
    expect(leadIntakeService.import).not.toHaveBeenCalled();
    expect(result).toMatchObject({ imported: 0, importedEmails: [], jobId: null });
    expect(result.skipped.roleAddresses).toBe(1);
  });
});
