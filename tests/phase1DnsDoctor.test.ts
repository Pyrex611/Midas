import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    domain: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
  resolveTxt: vi.fn(),
  resolveMx: vi.fn(),
  resolveCname: vi.fn(),
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('dns', () => ({
  default: {
    promises: {
      resolveTxt: m.resolveTxt,
      resolveMx: m.resolveMx,
      resolveCname: m.resolveCname,
    },
  },
}));
vi.mock('../server/config/logger', () => ({ logger: m.logger }));
vi.mock('../server/lib/ssrfGuard', () => ({ safePublicFetch: vi.fn() }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: { assertDomainCapacity: vi.fn() } }));
vi.mock('../server/lib/domainOwnership', () => ({
  isHostUnderDomain: vi.fn(() => true),
  verifyDomainOwnership: vi.fn(),
}));

import { dnsService } from '../server/services/dns.service';

const baseDomain = {
  id: 'd1',
  userId: 'u1',
  domainName: 'acme.test',
  espProvider: 'smtp',
  trackingDomain: null,
  dnsRecords: JSON.stringify({
    records: [
      { type: 'TXT', name: '@', value: 'v=spf1 mx ~all', purpose: 'SPF' },
      { type: 'TXT', name: 'google._domainkey', value: 'v=DKIM1; k=rsa; p=SMTPKEY', purpose: 'DKIM' },
    ],
  }),
  spfStatus: false,
  dkimStatus: false,
  mxStatus: false,
  dmarcPolicy: 'missing',
  trackingStatus: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.domain.update.mockResolvedValue({});
  m.resolveTxt.mockRejectedValue({ code: 'ENOTFOUND' });
  m.resolveMx.mockRejectedValue({ code: 'ENOTFOUND' });
  m.resolveCname.mockRejectedValue({ code: 'ENOTFOUND' });
});

describe('DNS Doctor (A3)', () => {
  it('returns the exact record to add for every failing check, in plain words', async () => {
    m.prisma.domain.findFirst.mockResolvedValue(baseDomain);

    const report = await dnsService.inspectDomainDns('u1', 'd1');
    const checks = report.doctor.checks;
    const byId = Object.fromEntries(checks.map((c) => [c.id, c]));

    expect(report.doctor.failed).toBeGreaterThan(0);
    expect(byId.spf.status).toBe('fail');
    expect(byId.spf).toMatchObject({ type: 'TXT', name: 'acme.test', value: 'v=spf1 mx ~all' });
    expect(byId.spf.howToFix).toMatch(/Add this TXT record/);
    expect(byId.spf.reason).toMatch(/SPF is missing/);

    expect(byId.dkim.status).toBe('fail');
    expect(byId.dkim).toMatchObject({ type: 'TXT', name: 'google._domainkey.acme.test', value: 'v=DKIM1; k=rsa; p=SMTPKEY' });

    expect(byId.dmarc.status).toBe('fail');
    expect(byId.dmarc.name).toBe('_dmarc.acme.test');
    expect(byId.dmarc.value).toContain('v=DMARC1');
    expect(byId.dmarc.howToFix).toMatch(/Add this TXT record/);

    for (const check of checks) {
      expect(check.reason.length).toBeGreaterThan(10);
      expect(check.howToFix.length).toBeGreaterThan(10);
      expect(['TXT', 'CNAME', 'MX']).toContain(check.type);
    }
    expect(report.doctor.passed + report.doctor.failed).toBe(checks.length);
  });

  it('marks checks as passing once the published records match', async () => {
    m.prisma.domain.findFirst.mockResolvedValue({ ...baseDomain, espProvider: 'mailgun', dnsRecords: null });
    m.resolveTxt.mockImplementation(async (host: string) => {
      if (host === 'acme.test') return [['v=spf1 include:mailgun.org ~all']];
      if (host === '_dmarc.acme.test') return [['v=DMARC1; p=none; rua=mailto:dmarc@acme.test']];
      if (host === 'pic._domainkey.acme.test') return [['v=DKIM1; k=rsa; p=MAILGUNKEY']];
      throw { code: 'ENOTFOUND' };
    });
    m.resolveMx.mockResolvedValue([
      { exchange: 'mxa.mailgun.org', priority: 10 },
      { exchange: 'mxb.mailgun.org', priority: 10 },
    ]);

    const report = await dnsService.inspectDomainDns('u1', 'd1');
    const byId = Object.fromEntries(report.doctor.checks.map((c) => [c.id, c]));

    expect(byId.spf.status).toBe('pass');
    expect(byId.dkim.status).toBe('pass');
    expect(byId.dkim.name).toBe('pic._domainkey.acme.test');
    expect(byId.dmarc.status).toBe('pass');
    expect(byId['mx-1'].status).toBe('pass');
    expect(byId['mx-2'].status).toBe('pass');
    expect(report.doctor.failed).toBe(0);
    expect(report.doctor.passed).toBe(report.doctor.checks.length);
  });

  it('includes stored MX expectations when a provider supplied custom records', async () => {
    const domain = {
      ...baseDomain,
      espProvider: 'mailgun',
      dnsRecords: JSON.stringify({
        records: [{ type: 'MX', name: '@', value: 'mx.custom.test', priority: 5, purpose: 'MX' }],
      }),
    };
    m.prisma.domain.findFirst.mockResolvedValue(domain);
    m.resolveMx.mockResolvedValue([{ exchange: 'mx.custom.test', priority: 5 }]);

    const report = await dnsService.inspectDomainDns('u1', 'd1');
    const mxChecks = report.doctor.checks.filter((c) => c.type === 'MX');
    expect(mxChecks).toHaveLength(1);
    expect(mxChecks[0]).toMatchObject({ name: 'acme.test', value: 'mx.custom.test', priority: 5, status: 'pass' });
  });
});
