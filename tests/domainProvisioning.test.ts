import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { env } from '../server/config/env';

const mocks = vi.hoisted(() => ({
  prisma: {
    domain: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  },
  resolveTxt: vi.fn(),
  resolveCname: vi.fn(),
  resolveMx: vi.fn(),
  dnsService: {
    attachTrackingHostname: vi.fn(),
    verifyTrackingEndpointTls: vi.fn(),
    inspectDomainDns: vi.fn(),
    getExpectedTrackingTarget: vi.fn(),
  },
  planGuard: {
    assertFeatureAccess: vi.fn(),
    assertDomainCapacity: vi.fn(),
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('dns', () => ({
  default: {
    promises: {
      resolveTxt: mocks.resolveTxt,
      resolveCname: mocks.resolveCname,
      resolveMx: mocks.resolveMx,
    },
  },
}));
vi.mock('../server/config/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('../server/services/dns.service', () => ({ dnsService: mocks.dnsService }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: mocks.planGuard }));

import { encrypt } from '../server/lib/encryption';
import { domainService } from '../server/services/domain.service';
import {
  dnsProvisioningService,
  mergeSpfRecord,
  toFqdn,
  normalizeTrackingHostname,
  buildDesiredRecords,
  detectDkimSelector,
} from '../server/services/dnsProvisioning.service';
import type { DnsInspectionReport } from '../server/services/dns.service';
import { domainOwnershipRecord } from '../server/lib/domainOwnership';

type FetchCall = { url: string; method: string; body: any; auth: string | null };

function json(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function installFetch(
  handler: (url: URL, method: string, body: any, init: any) => Response | Promise<Response>
): { calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: any, init: any = {}) => {
      const rawUrl = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      let body: any;
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }
      const headers = init?.headers || {};
      const auth =
        (headers.Authorization as string | undefined) ??
        (headers.authorization as string | undefined) ??
        null;
      calls.push({ url: rawUrl, method, body, auth });
      return handler(new URL(rawUrl), method, body, init);
    })
  );
  return { calls };
}

const ENV_KEYS = [
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ZONE_ID',
  'CLOUDFLARE_SAAS_FALLBACK_ORIGIN',
  'VERCEL_TOKEN',
  'VERCEL_PROJECT_ID',
  'VERCEL_TEAM_ID',
  'APP_URL',
  'INFRA_BASE_URL',
  'MAILGUN_API_KEY',
] as const;

let savedEnv: Record<string, any> = {};

function resetEnv() {
  for (const key of ENV_KEYS) {
    savedEnv[key] = (env as any)[key];
    (env as any)[key] = undefined;
  }
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    (env as any)[key] = savedEnv[key];
  }
}

function makeInspection(overrides: Partial<DnsInspectionReport> = {}): DnsInspectionReport {
  return {
    domainName: 'example.com',
    spf: { verified: true, record: 'v=spf1 include:amazonses.com ~all' },
    dkim: { verified: true, matchedSelector: 'resend', record: 'p=ABC' },
    mx: { verified: true, records: [{ exchange: 'feedback-smtp.us-east-1.amazonses.com', priority: 10 }] },
    dmarc: { verified: true, policy: 'none', record: 'v=DMARC1; p=none' },
    tracking: { configuredHostname: 'track.example.com', verified: true, cnameTarget: 'midas-aem.vercel.app' },
    ...overrides,
  };
}

function makeDomain(overrides: Record<string, any> = {}) {
  const now = new Date('2026-12-01T00:00:00.000Z');
  return {
    id: 'dom_1',
    userId: 'user_1',
    domainName: 'example.com',
    espProvider: 'resend',
    status: 'pending_setup',
    espDomainId: null,
    mailgunApiKeyEncrypted: encrypt('re_test_key'),
    mailgunWebhookKeyEncrypted: null,
    resendWebhookSecretEncrypted: null,
    smtpConfigEncrypted: null,
    mailgunRegion: null,
    trackingDomain: null,
    trackingHostnameStatus: null,
    trackingStatus: false,
    dnsProvider: null,
    dnsProvisionedAt: null,
    dnsLastCheckedAt: null,
    dnsRecords: null,
    dmarcPolicy: 'missing',
    bimiReady: false,
    spfStatus: false,
    dkimStatus: false,
    mxStatus: false,
    sendTestPassedAt: null,
    routeId: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

let currentDomain: any;

function verifyOwnershipForTest(domain: { id: string; domainName: string }) {
  const record = domainOwnershipRecord(domain);
  mocks.resolveTxt.mockImplementation(async (host: string) => {
    if (host === record.recordName) return [[record.recordValue]];
    throw new Error('ENOTFOUND');
  });
  return record;
}

function setDomain(overrides: Record<string, any> = {}) {
  currentDomain = makeDomain(overrides);
  mocks.prisma.domain.findFirst.mockResolvedValue(currentDomain);
  return currentDomain;
}

beforeAll(() => {
  process.env.ENCRYPTION_KEY = 'a'.repeat(64);
});

beforeEach(() => {
  resetEnv();
  currentDomain = makeDomain();
  vi.clearAllMocks();

  for (const fn of [
    mocks.resolveTxt,
    mocks.resolveCname,
    mocks.resolveMx,
    mocks.dnsService.attachTrackingHostname,
    mocks.dnsService.verifyTrackingEndpointTls,
    mocks.dnsService.inspectDomainDns,
    mocks.dnsService.getExpectedTrackingTarget,
    mocks.planGuard.assertFeatureAccess,
    mocks.planGuard.assertDomainCapacity,
    mocks.prisma.domain.findFirst,
    mocks.prisma.domain.findUnique,
    mocks.prisma.domain.create,
    mocks.prisma.domain.update,
  ]) {
    fn.mockReset();
  }

  mocks.resolveTxt.mockRejectedValue(new Error('ENOTFOUND'));
  mocks.resolveCname.mockRejectedValue(new Error('ENOTFOUND'));
  mocks.resolveMx.mockRejectedValue(new Error('ENOTFOUND'));

  mocks.dnsService.getExpectedTrackingTarget.mockReturnValue('midas-aem.vercel.app');
  mocks.dnsService.attachTrackingHostname.mockResolvedValue({
    cloudflareStatus: null,
    cloudflareWarning: null,
    vercelStatus: null,
    vercelWarning: null,
    attached: false,
  });
  mocks.dnsService.verifyTrackingEndpointTls.mockResolvedValue(false);
  mocks.dnsService.inspectDomainDns.mockResolvedValue(makeInspection());

  mocks.planGuard.assertFeatureAccess.mockResolvedValue(undefined);
  mocks.planGuard.assertDomainCapacity.mockResolvedValue(undefined);

  mocks.prisma.domain.update.mockImplementation(async (args: any) => ({
    ...currentDomain,
    ...args.data,
  }));
});

afterEach(() => {
  restoreEnv();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('DNS record helpers', () => {
  it('merges SPF mechanisms before the existing terminal all while preserving the policy', () => {
    expect(mergeSpfRecord('v=spf1 include:_spf.google.com ~all', 'v=spf1 include:amazonses.com ~all')).toBe(
      'v=spf1 include:_spf.google.com include:amazonses.com ~all'
    );
    expect(mergeSpfRecord('v=spf1 mx -all', 'v=spf1 include:mailgun.org ~all')).toBe(
      'v=spf1 mx include:mailgun.org -all'
    );
    expect(mergeSpfRecord('v=spf1 include:amazonses.com ~all', 'v=spf1 include:amazonses.com ~all')).toBe(
      'v=spf1 include:amazonses.com ~all'
    );
    expect(mergeSpfRecord('"v=spf1 include:a.example ~all"', 'v=spf1 include:b.example ~all')).toBe(
      'v=spf1 include:a.example include:b.example ~all'
    );
    expect(mergeSpfRecord('not-an-spf', 'v=spf1 include:b.example ~all')).toBe('v=spf1 include:b.example ~all');
  });

  it('normalizes FQDNs and tracking hostnames', () => {
    expect(toFqdn('Example.com', '@')).toBe('example.com');
    expect(toFqdn('example.com', 'send')).toBe('send.example.com');
    expect(toFqdn('example.com', 'track.example.com.')).toBe('track.example.com');
    expect(normalizeTrackingHostname('track', 'example.com')).toBe('track.example.com');
    expect(normalizeTrackingHostname('https://Track.Example.com/pixel', 'example.com')).toBe('track.example.com');
    expect(normalizeTrackingHostname('links.mail.example.com', 'example.com')).toBe('links.mail.example.com');
  });

  it('builds Resend desired records with DMARC, tracking CNAME, and additive custom records', () => {
    const records = buildDesiredRecords({
      domainName: 'example.com',
      espProvider: 'resend',
      espRecords: [
        { type: 'TXT', name: 'resend._domainkey', value: 'p=ABC', purpose: 'DKIM' },
        { type: 'MX', name: 'send', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10, purpose: 'MX' },
        { type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', purpose: 'SPF' },
        { type: 'CNAME', name: 'track.example.com', value: 'links.amazonses.com', purpose: 'TRACKING' },
      ],
      trackingHost: 'track.example.com',
      trackingTarget: 'midas-aem.vercel.app',
      customRecords: [
        { type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com include:custom.example ~all', purpose: 'SPF' },
        { type: 'TXT', name: 'hello', value: 'custom-txt-value', purpose: 'CUSTOM' },
      ],
    });

    expect(records.map((r) => `${r.type}:${r.name}:${r.purpose}`)).toEqual([
      'TXT:resend._domainkey.example.com:DKIM',
      'MX:send.example.com:MX',
      'TXT:send.example.com:SPF',
      'TXT:_dmarc.example.com:DMARC',
      'TXT:hello.example.com:CUSTOM',
      'CNAME:track.example.com:TRACKING',
    ]);
    expect(records.filter((r) => r.type === 'TXT' && r.name === 'send.example.com')).toHaveLength(1);
    expect(records.find((r) => r.name === 'send.example.com' && r.purpose === 'SPF')?.value).toBe(
      'v=spf1 include:amazonses.com ~all'
    );
    expect(records.find((r) => r.name === 'hello.example.com')?.value).toBe('custom-txt-value');
    expect(records.find((r) => r.purpose === 'DMARC')?.value).toBe(
      'v=DMARC1; p=none; rua=mailto:dmarc@example.com; fo=1'
    );
    expect(records.find((r) => r.purpose === 'TRACKING')?.value).toBe('midas-aem.vercel.app');
    expect(detectDkimSelector(records, 'example.com')).toBe('resend');
  });

  it('falls back to provider defaults when the ESP returns no records', () => {
    const mailgun = buildDesiredRecords({
      domainName: 'example.com',
      espProvider: 'mailgun',
      espRecords: [],
      trackingHost: 'track.example.com',
      trackingTarget: 'midas-aem.vercel.app',
    });
    expect(mailgun.find((r) => r.purpose === 'SPF')?.value).toBe('v=spf1 include:mailgun.org ~all');
    expect(mailgun.filter((r) => r.type === 'MX').map((r) => r.value)).toEqual([
      'mxa.mailgun.org',
      'mxb.mailgun.org',
    ]);
    expect(mailgun.filter((r) => r.purpose === 'SPF')).toHaveLength(1);
    expect(mailgun.filter((r) => r.purpose === 'DMARC')).toHaveLength(1);
    expect(mailgun.find((r) => r.purpose === 'TRACKING')?.value).toBe('midas-aem.vercel.app');

    const smtp = buildDesiredRecords({
      domainName: 'example.com',
      espProvider: 'smtp',
      espRecords: [],
    });
    expect(smtp.map((r) => `${r.type}:${r.name}`)).toEqual(['TXT:example.com', 'TXT:_dmarc.example.com']);
    expect(smtp[0].value).toBe('v=spf1 mx ~all');

    const selectorRecords = buildDesiredRecords({
      domainName: 'example.com',
      espProvider: 'smtp',
      espRecords: [{ type: 'TXT', name: 'selector1._domainkey', value: 'p=XYZ', purpose: 'DKIM' }],
    });
    expect(detectDkimSelector(selectorRecords, 'example.com')).toBe('selector1');
    expect(detectDkimSelector([{ type: 'TXT', name: 'example.com', value: 'v=spf1 mx ~all', purpose: 'SPF' }], 'example.com')).toBeNull();
  });
});

describe('DomainService ESP domain automation', () => {
  it('auto-creates a Resend domain on connect and keeps it pending_setup without a fake send test', async () => {
    const resendRecords = [
      { record: 'SPF', type: 'MX', name: 'send', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10 },
      { record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all' },
      { record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=ABC' },
      { record: 'Tracking', type: 'CNAME', name: 'links', value: 'links.amazonses.com' },
    ];
    const createdPayload = {
      id: 'dom_esp_1',
      name: 'example.com',
      status: 'not_started',
      records: resendRecords,
    };

    const { calls } = installFetch((url, method, body) => {
      if (url.hostname === 'api.resend.com' && url.pathname === '/domains' && method === 'GET') {
        return json({ data: [] });
      }
      if (url.hostname === 'api.resend.com' && url.pathname === '/domains' && method === 'POST') {
        expect(body).toEqual({ name: 'example.com' });
        return json(createdPayload);
      }
      if (url.hostname === 'api.resend.com' && url.pathname === '/domains/dom_esp_1' && method === 'GET') {
        return json(createdPayload);
      }
      throw new Error(`Unexpected fetch ${method} ${url.toString()}`);
    });

    mocks.prisma.domain.findFirst.mockResolvedValue(null);
    let createArgs: any;
    mocks.prisma.domain.create.mockImplementation(async (args: any) => {
      createArgs = args;
      return makeDomain({ ...args.data, id: 'dom_row_1' });
    });

    const result: any = await domainService.connectEspDomain('user_1', {
      domainName: 'Example.com',
      espProvider: 'resend',
      apiKey: 're_test_key',
    });

    expect(createArgs.data.status).toBe('pending_setup');
    expect(createArgs.data.sendTestPassedAt).toBeUndefined();
    expect(createArgs.data.espDomainId).toBe('dom_esp_1');
    const stored = JSON.parse(createArgs.data.dnsRecords);
    expect(stored.source).toBe('esp');
    expect(stored.espStatus).toBe('not_started');
    expect(stored.records).toHaveLength(3);
    expect(stored.records.some((r: any) => r.type === 'CNAME' && r.name === 'links')).toBe(false);
    expect(stored.records.find((r: any) => r.purpose === 'MX')).toMatchObject({
      type: 'MX',
      name: 'send',
      priority: 10,
    });
    expect(stored.records.find((r: any) => r.purpose === 'DKIM')).toMatchObject({
      type: 'TXT',
      name: 'resend._domainkey',
      value: 'p=ABC',
    });

    expect(result.status).toBe('pending_setup');
    expect(result.espDomainId).toBe('dom_esp_1');
    expect(result.provisioningWarning).toBeUndefined();
    expect(result.mailgunApiKeyEncrypted).toBeUndefined();
    expect(result.hasMailgunKey).toBe(true);
    expect(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/domains'))).toHaveLength(1);
    expect(calls.every((c) => c.auth === 'Bearer re_test_key')).toBe(true);
  });

  it('still connects a Resend domain with a provisioning warning when Resend domain creation fails', async () => {
    let listCalls = 0;
    installFetch((url, method) => {
      if (url.hostname === 'api.resend.com' && url.pathname === '/domains' && method === 'GET') {
        listCalls += 1;
        if (listCalls === 1) return json({ data: [] });
        return json({ message: 'account restricted' }, 403);
      }
      throw new Error(`Unexpected fetch ${method} ${url.toString()}`);
    });

    mocks.prisma.domain.findFirst.mockResolvedValue(null);
    let createArgs: any;
    mocks.prisma.domain.create.mockImplementation(async (args: any) => {
      createArgs = args;
      return makeDomain({ ...args.data, id: 'dom_row_2' });
    });

    const result: any = await domainService.connectEspDomain('user_1', {
      domainName: 'example.com',
      espProvider: 'resend',
      apiKey: 're_test_key',
    });

    expect(result.status).toBe('pending_setup');
    expect(result.espDomainId).toBeNull();
    expect(result.provisioningWarning).toContain('Resend API error (403)');
    expect(createArgs.data.espDomainId).toBeNull();
    expect(createArgs.data.dnsRecords).toBeNull();
    expect(createArgs.data.sendTestPassedAt).toBeUndefined();
  });

  it('creates a missing Mailgun domain and maps SPF/DKIM/CNAME/MX DNS records', async () => {
    const apiKey = 'mg-key-123';
    let v4Lookups = 0;
    const { calls } = installFetch((url, method, body) => {
      if (url.hostname === 'api.mailgun.net' && url.pathname === '/v4/domains/example.com' && method === 'GET') {
        v4Lookups += 1;
        if (v4Lookups === 1) return json({ message: 'Domain not found' }, 404);
        return json({
          domain: { id: 'mg_dom_1', name: 'example.com', state: 'unverified' },
          sending_dns_records: [
            { record_type: 'TXT', name: 'example.com', value: 'v=spf1 include:mailgun.org ~all', valid: 'invalid' },
            { record_type: 'TXT', name: 'k1._domainkey.example.com', value: 'k=rsa; p=ABC', valid: 'invalid' },
            { record_type: 'CNAME', name: 'email.example.com', value: 'mailgun.org', valid: 'invalid' },
          ],
          receiving_dns_records: [
            { record_type: 'MX', name: 'example.com', value: 'mxa.mailgun.org', priority: '10', valid: 'invalid' },
            { record_type: 'MX', name: 'example.com', value: 'mxb.mailgun.org', priority: '10', valid: 'invalid' },
          ],
        });
      }
      if (url.hostname === 'api.mailgun.net' && url.pathname === '/v3/domains/example.com' && method === 'GET') {
        return json({ message: 'Domain not found' }, 404);
      }
      if (url.hostname === 'api.mailgun.net' && url.pathname === '/v3/domains' && method === 'POST') {
        expect(body).toBe('name=example.com');
        return json({ domain: { name: 'example.com', state: 'unverified' }, message: 'Domain has been created' });
      }
      throw new Error(`Unexpected fetch ${method} ${url.toString()}`);
    });

    const result = await domainService.getEspProvisioning({
      espProvider: 'mailgun',
      domainName: 'example.com',
      mailgunApiKeyEncrypted: encrypt(apiKey),
      mailgunRegion: 'us',
      espDomainId: null,
    });

    expect(result.espDomainId).toBe('mg_dom_1');
    expect(result.status).toBe('unverified');
    expect(result.verified).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.records).toHaveLength(5);
    expect(result.records.filter((r) => r.type === 'MX')).toHaveLength(2);
    expect(result.records.find((r) => r.purpose === 'SPF')).toMatchObject({
      type: 'TXT',
      name: 'example.com',
      value: 'v=spf1 include:mailgun.org ~all',
    });
    expect(result.records.find((r) => r.purpose === 'DKIM')).toMatchObject({
      type: 'TXT',
      name: 'k1._domainkey.example.com',
    });
    expect(result.records.find((r) => r.purpose === 'ESP_CNAME')).toMatchObject({
      type: 'CNAME',
      name: 'email.example.com',
      value: 'mailgun.org',
    });
    const createCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/v3/domains'));
    expect(createCall?.auth).toBe(`Basic ${Buffer.from(`api:${apiKey}`).toString('base64')}`);
  });

  it('reuses an existing active Mailgun domain as verified without creating it again', async () => {
    const { calls } = installFetch((url, method) => {
      if (url.hostname === 'api.mailgun.net' && url.pathname === '/v4/domains/example.com' && method === 'GET') {
        return json({
          domain: { id: 'mg_dom_9', name: 'example.com', state: 'active' },
          sending_dns_records: [
            { record_type: 'TXT', name: 'example.com', value: 'v=spf1 include:mailgun.org ~all', valid: 'valid', is_active: true },
            { record_type: 'TXT', name: 'k1._domainkey.example.com', value: 'k=rsa; p=ABC', valid: 'valid', is_active: true },
          ],
          receiving_dns_records: [
            { record_type: 'MX', name: 'example.com', value: 'mxa.mailgun.org', priority: '10', valid: 'valid', is_active: true },
          ],
        });
      }
      throw new Error(`Unexpected fetch ${method} ${url.toString()}`);
    });

    const result = await domainService.getEspProvisioning({
      espProvider: 'mailgun',
      domainName: 'example.com',
      mailgunApiKeyEncrypted: encrypt('mg-key-123'),
      mailgunRegion: 'us',
      espDomainId: null,
    });

    expect(result.espDomainId).toBe('mg_dom_9');
    expect(result.status).toBe('active');
    expect(result.verified).toBe(true);
    expect(result.records).toHaveLength(3);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('DnsProvisioningService.provisionDomain', () => {
  it('provisions Cloudflare DNS idempotently, merges SPF, keeps existing DMARC, and activates tracking TLS', async () => {
    env.CLOUDFLARE_API_TOKEN = 'cf_test_token';
    env.CLOUDFLARE_ZONE_ID = 'zone_1';
    setDomain({ espDomainId: 'dom_esp_1' });
    verifyOwnershipForTest({ id: 'dom_1', domainName: 'example.com' });

    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: 'dom_esp_1',
      records: [
        { type: 'TXT', name: 'resend._domainkey', value: 'p=ABC', purpose: 'DKIM' },
        { type: 'MX', name: 'send', value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10, purpose: 'MX' },
        { type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', purpose: 'SPF' },
      ],
      status: 'not_started',
      verified: false,
      warnings: [],
    });

    mocks.dnsService.attachTrackingHostname.mockResolvedValue({
      cloudflareStatus: 'pending',
      cloudflareWarning: null,
      vercelStatus: null,
      vercelWarning: null,
      attached: true,
    });
    mocks.dnsService.verifyTrackingEndpointTls.mockResolvedValue(true);
    mocks.resolveCname.mockImplementation(async (host: string) => {
      if (host === 'track.example.com') return ['midas-aem.vercel.app'];
      throw new Error('ENOTFOUND');
    });

    const created: any[] = [];
    const updated: any[] = [];
    const existing: Record<string, any[]> = {
      'TXT|_dmarc.example.com': [
        { id: 'rec_dmarc', type: 'TXT', name: '_dmarc.example.com', content: 'v=DMARC1; p=reject; rua=mailto:dmarc@example.com', ttl: 1 },
      ],
      'TXT|example.com': [
        { id: 'rec_spf', type: 'TXT', name: 'example.com', content: 'v=spf1 include:_spf.google.com ~all', ttl: 1 },
      ],
    };
    let counter = 0;
    installFetch((url, method, body) => {
      if (url.hostname !== 'api.cloudflare.com') throw new Error(`Unexpected host ${url.hostname}`);
      if (method === 'GET' && url.pathname === '/client/v4/zones/zone_1') {
        return json({ success: true, result: { id: 'zone_1', name: 'example.com' } });
      }
      if (method === 'GET' && url.pathname === '/client/v4/zones/zone_1/dns_records') {
        const key = `${url.searchParams.get('type')}|${url.searchParams.get('name')}`;
        return json({ success: true, result: existing[key] || [] });
      }
      if (method === 'POST' && url.pathname === '/client/v4/zones/zone_1/dns_records') {
        created.push(body);
        return json({ success: true, result: { id: `new_${++counter}` } });
      }
      if (method === 'PUT' && url.pathname.startsWith('/client/v4/zones/zone_1/dns_records/')) {
        const id = decodeURIComponent(url.pathname.split('/').pop() as string);
        updated.push({ id, body });
        return json({ success: true, result: { id } });
      }
      throw new Error(`Unexpected CF fetch ${method} ${url.toString()}`);
    });

    const result = await dnsProvisioningService.provisionDomain('user_1', 'dom_1');

    expect(result.dnsProvider).toBe('cloudflare');
    expect(result.espDomainId).toBe('dom_esp_1');
    expect(result.warnings).toEqual([]);
    expect(result.status).toBe('pending_setup');
    expect(result.ownership.verified).toBe(true);

    const byKey = (type: string, name: string, purpose: string) =>
      result.records.find((r) => r.type === type && r.name === name && r.purpose === purpose);

    expect(byKey('TXT', 'resend._domainkey.example.com', 'DKIM')).toMatchObject({
      status: 'created',
      value: 'p=ABC',
    });
    expect(byKey('TXT', 'send.example.com', 'SPF')).toMatchObject({
      status: 'created',
      value: 'v=spf1 include:amazonses.com ~all',
    });
    expect(byKey('MX', 'send.example.com', 'MX')).toMatchObject({ status: 'created', priority: 10 });
    expect(byKey('TXT', '_dmarc.example.com', 'DMARC')).toMatchObject({
      status: 'unchanged',
      note: 'Existing DMARC record kept.',
    });
    expect(byKey('TXT', 'example.com', 'SPF')).toBeUndefined();
    expect(byKey('CNAME', 'track.example.com', 'TRACKING')).toMatchObject({
      status: 'created',
      value: 'midas-aem.vercel.app',
    });

    // Existing apex SPF is left alone because Resend's SPF lives on the send subdomain.
    expect(updated).toEqual([]);
    expect(created.some((r) => r.name === '_dmarc.example.com' || r.name === 'example.com')).toBe(false);
    expect(created.find((r) => r.type === 'MX' && r.name === 'send.example.com')).toMatchObject({
      content: 'feedback-smtp.us-east-1.amazonses.com',
      priority: 10,
    });
    expect(created.find((r) => r.type === 'CNAME' && r.name === 'track.example.com')).toMatchObject({
      content: 'midas-aem.vercel.app',
      proxied: false,
    });

    expect(result.tracking).toMatchObject({
      hostname: 'track.example.com',
      expectedCnameTarget: 'midas-aem.vercel.app',
      status: 'active',
      cnameVerified: true,
      tlsVerified: true,
    });
    expect(mocks.dnsService.attachTrackingHostname).toHaveBeenCalledWith('track.example.com');
    expect(mocks.dnsService.verifyTrackingEndpointTls).toHaveBeenCalledWith('track.example.com');
    expect(mocks.planGuard.assertFeatureAccess).toHaveBeenCalledWith('user_1', 'allowCustomTrackingDomain');
    expect(mocks.dnsService.inspectDomainDns).toHaveBeenCalledWith('user_1', 'dom_1', 'resend');

    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0]).toMatchObject({
      espDomainId: 'dom_esp_1',
      dnsProvider: 'cloudflare',
      trackingDomain: 'track.example.com',
      trackingHostnameStatus: 'active',
      trackingStatus: true,
    });
    expect(updates[0].dnsProvisionedAt).toBeInstanceOf(Date);
    const meta = JSON.parse(updates[updates.length - 1].dnsRecords);
    expect(meta.source).toBe('provision');
    expect(meta.provider).toBe('cloudflare');
    expect(meta.dkimSelector).toBe('resend');
    expect(meta.espStatus).toBe('not_started');
    expect(meta.records).toHaveLength(5);
    expect(meta.ownership.verified).toBe(true);
    expect(meta.tracking.status).toBe('active');
    expect(updates[updates.length - 1].dnsLastCheckedAt).toBeInstanceOf(Date);
  });

  it('falls back to manual pending records when no DNS provider credentials exist', async () => {
    setDomain({
      espProvider: 'smtp',
      mailgunApiKeyEncrypted: null,
      espDomainId: null,
    });
    verifyOwnershipForTest({ id: 'dom_1', domainName: 'example.com' });

    mocks.dnsService.inspectDomainDns.mockResolvedValue(
      makeInspection({
        spf: { verified: false, record: null },
        dkim: { verified: false, matchedSelector: null, record: null },
      })
    );
    const { calls } = installFetch(() => {
      throw new Error('No network calls expected in manual mode');
    });

    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: null,
      records: [{ type: 'TXT', name: 's1._domainkey', value: 'p=XYZ', purpose: 'DKIM' }],
      status: 'manual',
      verified: false,
      warnings: ['Custom SMTP domains have no ESP domain API.'],
    });

    const result = await dnsProvisioningService.provisionDomain('user_1', 'dom_1');

    expect(result.dnsProvider).toBe('manual');
    expect(result.status).toBe('pending_setup');
    expect(result.records).toHaveLength(4);
    expect(result.records.every((r) => r.status === 'pending' && r.provider === 'manual')).toBe(true);
    expect(result.records.map((r) => `${r.type}:${r.name}:${r.purpose}`)).toEqual([
      'TXT:s1._domainkey.example.com:DKIM',
      'TXT:example.com:SPF',
      'TXT:_dmarc.example.com:DMARC',
      'CNAME:track.example.com:TRACKING',
    ]);
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        'Custom SMTP domains have no ESP domain API.',
        expect.stringContaining('No DNS provider credentials configured'),
      ])
    );
    expect(result.tracking).toMatchObject({
      hostname: 'track.example.com',
      status: 'manual',
      cnameVerified: false,
      tlsVerified: false,
    });
    expect(result.tracking?.warning).toContain('Attach track.example.com');
    expect(calls).toHaveLength(0);
    expect(mocks.dnsService.attachTrackingHostname).toHaveBeenCalledWith('track.example.com');

    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0]).toMatchObject({
      dnsProvider: 'manual',
      trackingDomain: 'track.example.com',
      trackingHostnameStatus: 'pending',
      trackingStatus: false,
    });
    const meta = JSON.parse(updates[updates.length - 1].dnsRecords);
    expect(meta.provider).toBe('manual');
    expect(meta.tracking.status).toBe('manual');
  });

  it('provisions Vercel DNS with relative names, SPF merge PATCH, tracking CNAME update, and pending_ssl tracking', async () => {
    env.VERCEL_TOKEN = 'vt_test';
    env.VERCEL_PROJECT_ID = 'prj_1';
    env.VERCEL_TEAM_ID = 'team_1';
    setDomain({
      espProvider: 'smtp',
      mailgunApiKeyEncrypted: null,
      espDomainId: null,
    });
    verifyOwnershipForTest({ id: 'dom_1', domainName: 'example.com' });

    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: null,
      records: [{ type: 'TXT', name: 's1._domainkey', value: 'p=DKIM', purpose: 'DKIM' }],
      status: 'manual',
      verified: false,
      warnings: [],
    });

    mocks.dnsService.attachTrackingHostname.mockResolvedValue({
      cloudflareStatus: null,
      cloudflareWarning: null,
      vercelStatus: 'attached',
      vercelWarning: null,
      attached: true,
    });
    mocks.dnsService.verifyTrackingEndpointTls.mockResolvedValue(false);
    mocks.resolveCname.mockImplementation(async (host: string) => {
      if (host === 'track.example.com') return ['cname.vercel-dns.com'];
      throw new Error('ENOTFOUND');
    });

    const existingRows = [
      { id: 'rec_spf', type: 'TXT', name: '', value: 'v=spf1 include:old.example ~all', ttl: 60 },
      { id: 'rec_track', type: 'CNAME', name: 'track', value: 'old.target.example', ttl: 60 },
    ];
    const patched: any[] = [];
    const posted: any[] = [];
    installFetch((url, method, body) => {
      if (url.hostname !== 'api.vercel.com') throw new Error(`Unexpected host ${url.hostname}`);
      if (method === 'GET' && url.pathname === '/v5/domains/example.com/records') {
        expect(url.searchParams.get('teamId')).toBe('team_1');
        if (url.searchParams.get('limit') === '1') return json({ records: [] });
        return json({ records: existingRows });
      }
      if (method === 'PATCH' && url.pathname.startsWith('/v1/domains/records/')) {
        expect(url.searchParams.get('teamId')).toBe('team_1');
        patched.push({ id: url.pathname.split('/').pop(), body });
        return json({ ok: true });
      }
      if (method === 'POST' && url.pathname === '/v2/domains/example.com/records') {
        expect(url.searchParams.get('teamId')).toBe('team_1');
        posted.push(body);
        return json({ uid: `new_${posted.length}` });
      }
      throw new Error(`Unexpected Vercel fetch ${method} ${url.toString()}`);
    });

    const result = await dnsProvisioningService.provisionDomain('user_1', 'dom_1');

    expect(result.dnsProvider).toBe('vercel');
    expect(result.status).toBe('active');
    expect(result.records.map((r) => `${r.type}:${r.name}:${r.purpose}:${r.status}`)).toEqual([
      'TXT:s1._domainkey.example.com:DKIM:created',
      'TXT:example.com:SPF:updated',
      'TXT:_dmarc.example.com:DMARC:created',
      'CNAME:track.example.com:TRACKING:updated',
    ]);
    expect(result.records.find((r) => r.purpose === 'SPF')?.value).toBe('v=spf1 include:old.example mx ~all');

    expect(posted).toEqual([
      { type: 'TXT', name: 's1._domainkey', value: 'p=DKIM', ttl: 60 },
      { type: 'TXT', name: '_dmarc', value: 'v=DMARC1; p=none; rua=mailto:dmarc@example.com; fo=1', ttl: 60 },
    ]);
    expect(patched).toEqual([
      {
        id: 'rec_spf',
        body: { type: 'TXT', name: '', value: 'v=spf1 include:old.example mx ~all', ttl: 60 },
      },
      {
        id: 'rec_track',
        body: { type: 'CNAME', name: 'track', value: 'cname.vercel-dns.com', ttl: 60 },
      },
    ]);

    expect(result.tracking).toMatchObject({
      hostname: 'track.example.com',
      expectedCnameTarget: 'cname.vercel-dns.com',
      status: 'pending_ssl',
      cnameVerified: true,
      tlsVerified: false,
    });
    expect(result.tracking?.warning).toContain('HTTPS routing');
    expect(result.tracking?.edgeAttachment).toMatchObject({ vercelStatus: 'attached', cloudflareStatus: null });

    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates.some((u) => u.status === 'active')).toBe(true);
    expect(updates[0]).toMatchObject({
      dnsProvider: 'vercel',
      trackingDomain: 'track.example.com',
      trackingHostnameStatus: 'pending_ssl',
      trackingStatus: true,
    });
  });

  it('skips tracking automation when the plan does not include custom tracking domains', async () => {
    setDomain({ espProvider: 'mailgun', espDomainId: 'mg_dom_1' });
    verifyOwnershipForTest({ id: 'dom_1', domainName: 'example.com' });
    mocks.planGuard.assertFeatureAccess.mockRejectedValue(new Error('Custom tracking domains require Syndicate.'));

    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: 'mg_dom_1',
      records: [
        { type: 'TXT', name: 'example.com', value: 'v=spf1 include:mailgun.org ~all', purpose: 'SPF' },
        { type: 'TXT', name: 'k1._domainkey.example.com', value: 'k=rsa; p=ABC', purpose: 'DKIM' },
      ],
      status: 'active',
      verified: true,
      warnings: [],
    });
    installFetch(() => {
      throw new Error('No network calls expected with provider=manual');
    });

    const result = await dnsProvisioningService.provisionDomain('user_1', 'dom_1', { provider: 'manual' });

    expect(result.tracking).toBeNull();
    expect(result.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('Tracking hostname skipped: Custom tracking domains require Syndicate.')])
    );
    expect(result.records.some((r) => r.purpose === 'TRACKING')).toBe(false);
    expect(mocks.dnsService.attachTrackingHostname).not.toHaveBeenCalled();
    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0].trackingDomain).toBeUndefined();
    const meta = JSON.parse(updates[updates.length - 1].dnsRecords);
    expect(meta.tracking).toBeNull();
  });

  it('refuses automated DNS writes until the ownership TXT record is published', async () => {
    env.CLOUDFLARE_API_TOKEN = 'cf_test_token';
    env.CLOUDFLARE_ZONE_ID = 'zone_1';
    setDomain({ espProvider: 'smtp', mailgunApiKeyEncrypted: null, espDomainId: null });

    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: null,
      records: [{ type: 'TXT', name: 's1._domainkey', value: 'p=XYZ', purpose: 'DKIM' }],
      status: 'manual',
      verified: false,
      warnings: [],
    });
    const { calls } = installFetch(() => {
      throw new Error('No DNS provider calls are allowed before ownership proof');
    });

    const result = await dnsProvisioningService.provisionDomain('user_1', 'dom_1', { provider: 'cloudflare' });

    expect(result.ownership.verified).toBe(false);
    expect(result.ownership.recordName).toBe('_midas-verify.example.com');
    expect(result.ownership.recordValue).toMatch(/^midas-verify=[a-f0-9]{32}$/);
    expect(result.dnsProvider).toBe('manual');
    expect(result.records.every((r) => r.status === 'pending' && r.provider === 'manual')).toBe(true);
    expect(result.warnings.some((w) => w.includes('_midas-verify.example.com'))).toBe(true);
    expect(result.tracking?.status).toBe('manual');
    expect(calls).toHaveLength(0);
    expect(mocks.dnsService.attachTrackingHostname).not.toHaveBeenCalled();
  });

  it('rejects tracking hostnames outside the domain and protected or apex custom records', async () => {
    setDomain();
    vi.spyOn(domainService, 'getEspProvisioning').mockResolvedValue({
      espDomainId: 'dom_esp_1',
      records: [],
      status: 'not_started',
      verified: false,
      warnings: [],
    });

    await expect(
      dnsProvisioningService.provisionDomain('user_1', 'dom_1', { trackingDomain: 'track.attacker.example' })
    ).rejects.toThrow(/subdomain/);

    await expect(
      dnsProvisioningService.provisionDomain('user_1', 'dom_1', {
        customRecords: [{ type: 'MX', name: '@', value: 'mail.attacker.example' }],
      })
    ).rejects.toThrow(/subdomain of example.com/);

    await expect(
      dnsProvisioningService.provisionDomain('user_1', 'dom_1', {
        customRecords: [{ type: 'TXT', name: '_dmarc', value: 'v=DMARC1; p=none' }],
      })
    ).rejects.toThrow(/protected/);

    await expect(
      dnsProvisioningService.provisionDomain('user_1', 'dom_1', {
        customRecords: [{ type: 'TXT', name: 'resend._domainkey', value: 'p=ATTACKER' }],
      })
    ).rejects.toThrow(/protected/);
  });
});

describe('DnsProvisioningService.verifyDomain', () => {
  it('activates a Resend domain once the ESP reports verified', async () => {
    setDomain({
      espProvider: 'resend',
      espDomainId: 'dom_esp_1',
      dnsRecords: JSON.stringify({
        version: 1,
        source: 'provision',
        provider: 'cloudflare',
        records: [],
        tracking: null,
        dkimSelector: 'resend',
        warnings: [],
        updatedAt: '2026-12-01T00:00:00.000Z',
      }),
    });
    mocks.dnsService.inspectDomainDns.mockResolvedValue(makeInspection());
    vi.spyOn(domainService, 'verifyEspDomain').mockResolvedValue({
      espDomainId: 'dom_esp_1',
      records: [{ type: 'TXT', name: 'resend._domainkey', value: 'p=ABC', purpose: 'DKIM' }],
      status: 'verified',
      verified: true,
      warnings: [],
    });

    const result = await dnsProvisioningService.verifyDomain('user_1', 'dom_1');

    expect(result.ready).toBe(true);
    expect(result.status).toBe('active');
    expect(result.esp).toMatchObject({ status: 'verified', verified: true, dkimSelector: 'resend' });
    expect(result.espDomainId).toBe('dom_esp_1');
    expect(mocks.dnsService.inspectDomainDns).toHaveBeenCalledWith('user_1', 'dom_1', 'resend');

    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0]).toMatchObject({ status: 'active', espDomainId: 'dom_esp_1' });
    expect(updates[0].dnsLastCheckedAt).toBeInstanceOf(Date);
    const meta = JSON.parse(updates[1].dnsRecords);
    expect(meta.espStatus).toBe('verified');
    expect(meta.dkimSelector).toBe('resend');
  });

  it('keeps a Resend domain pending_setup until both ESP verification and DNS are ready', async () => {
    setDomain({ espProvider: 'resend', espDomainId: 'dom_esp_1' });
    mocks.dnsService.inspectDomainDns.mockResolvedValue(
      makeInspection({
        spf: { verified: false, record: null },
        dkim: { verified: false, matchedSelector: null, record: null },
      })
    );
    vi.spyOn(domainService, 'verifyEspDomain').mockResolvedValue({
      espDomainId: 'dom_esp_1',
      records: [],
      status: 'pending',
      verified: false,
      warnings: ['Resend verification is still pending.'],
    });

    const result = await dnsProvisioningService.verifyDomain('user_1', 'dom_1');

    expect(result.ready).toBe(false);
    expect(result.status).toBe('pending_setup');
    expect(result.warnings).toContain('Resend verification is still pending.');
    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0]).toMatchObject({ status: 'pending_setup' });
  });

  it('trusts SPF + DKIM for Mailgun domains even before Mailgun reports active', async () => {
    setDomain({
      espProvider: 'mailgun',
      espDomainId: null,
      mailgunApiKeyEncrypted: encrypt('mg-key-123'),
      dnsRecords: null,
    });
    mocks.dnsService.inspectDomainDns.mockResolvedValue(makeInspection());
    vi.spyOn(domainService, 'verifyEspDomain').mockResolvedValue({
      espDomainId: 'mg_dom_1',
      records: [],
      status: 'unverified',
      verified: false,
      warnings: [],
    });

    const result = await dnsProvisioningService.verifyDomain('user_1', 'dom_1');

    expect(result.ready).toBe(true);
    expect(result.status).toBe('active');
    expect(result.espDomainId).toBe('mg_dom_1');
    const updates = mocks.prisma.domain.update.mock.calls.map((c) => c[0].data);
    expect(updates[0]).toMatchObject({ status: 'active', espDomainId: 'mg_dom_1' });
    expect(updates).toHaveLength(1);
  });

  it('rejects unknown domains', async () => {
    mocks.prisma.domain.findFirst.mockResolvedValue(null);
    await expect(dnsProvisioningService.verifyDomain('user_1', 'missing')).rejects.toThrow('Domain not found');
    await expect(dnsProvisioningService.provisionDomain('user_1', 'missing')).rejects.toThrow('Domain not found');
  });
});
