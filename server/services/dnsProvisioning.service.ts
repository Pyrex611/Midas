import dns from 'dns';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { domainService, EspDnsRecord } from './domain.service';
import { dnsService, DnsInspectionReport } from './dns.service';
import { planGuardService } from './billing/planGuard.service';
import { isHostUnderDomain, verifyDomainOwnership } from '../lib/domainOwnership';

export type DnsRecordType = 'TXT' | 'CNAME' | 'MX';
export type DnsRecordPurpose = 'SPF' | 'DKIM' | 'DMARC' | 'MX' | 'TRACKING' | 'CUSTOM';
export type DnsProviderName = 'cloudflare' | 'vercel' | 'manual';
export type DnsRecordStatus = 'created' | 'updated' | 'unchanged' | 'skipped' | 'pending' | 'failed';

export interface DesiredDnsRecord {
  type: DnsRecordType;
  name: string;
  value: string;
  purpose: DnsRecordPurpose;
  priority?: number;
  ttl?: number;
}

export interface DnsProvisioningRecordInput {
  type: DnsRecordType;
  name: string;
  value: string;
  priority?: number;
  purpose?: DnsRecordPurpose;
}

export interface DnsRecordResult extends DesiredDnsRecord {
  status: DnsRecordStatus;
  provider: DnsProviderName;
  providerRecordId?: string;
  error?: string;
  note?: string;
  liveVerified?: boolean;
}

export interface TrackingHostnameResult {
  hostname: string;
  expectedCnameTarget: string;
  dnsRecord: DnsRecordResult | null;
  edgeAttachment: {
    cloudflareStatus: string | null;
    vercelStatus: string | null;
    warning: string | null;
  };
  status: 'active' | 'pending' | 'pending_ssl' | 'manual';
  cnameVerified: boolean;
  tlsVerified: boolean;
  warning: string | null;
}

export interface ProvisioningMeta {
  version: 1;
  source: 'provision';
  provider: DnsProviderName;
  records: DnsRecordResult[];
  tracking: TrackingHostnameResult | null;
  dkimSelector: string | null;
  ownership?: { verified: boolean; recordName: string; recordValue: string };
  warnings: string[];
  updatedAt: string;
}

export interface ProvisionDomainOptions {
  trackingDomain?: string;
  dkimSelector?: string;
  customRecords?: DnsProvisioningRecordInput[];
  provider?: 'auto' | 'cloudflare' | 'vercel' | 'manual';
  attachHostname?: boolean;
  createEspDomain?: boolean;
}

export interface DomainProvisioningResult {
  domainId: string;
  domainName: string;
  espProvider: string;
  espDomainId: string | null;
  dnsProvider: DnsProviderName;
  records: DnsRecordResult[];
  tracking: TrackingHostnameResult | null;
  inspection: DnsInspectionReport | null;
  status: string;
  ownership: { verified: boolean; recordName: string; recordValue: string };
  warnings: string[];
}

export interface DomainVerificationResult {
  domainId: string;
  domainName: string;
  espProvider: string;
  espDomainId: string | null;
  esp: {
    status: string;
    verified: boolean;
    dkimSelector: string | null;
    warnings: string[];
  };
  inspection: DnsInspectionReport | null;
  ready: boolean;
  status: string;
  warnings: string[];
}

interface ExistingDnsRecord {
  id: string;
  type: string;
  name: string;
  value: string;
  priority?: number;
}

interface RecordDecision {
  action: 'create' | 'update' | 'unchanged' | 'skip';
  value?: string;
  priority?: number;
  existingId?: string;
  note?: string;
}

interface DnsAdapter {
  provider: 'cloudflare' | 'vercel';
  upsert(record: DesiredDnsRecord): Promise<DnsRecordResult>;
}

const TTL_SECONDS = 60;
const LIVE_CHECK_TIMEOUT_MS = 2_000;

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1);
  return trimmed;
}

export function normalizeDnsValue(type: string, value: string): string {
  const stripped = stripQuotes(String(value ?? ''));
  if (type === 'CNAME' || type === 'MX') {
    return stripped.toLowerCase().replace(/\.$/, '');
  }
  return stripped.replace(/\s+/g, ' ').trim();
}

function valuesMatch(type: string, a: string, b: string, purpose?: string): boolean {
  const left = normalizeDnsValue(type, a);
  const right = normalizeDnsValue(type, b);
  if (purpose === 'SPF' || purpose === 'DMARC') return left.toLowerCase() === right.toLowerCase();
  return left === right;
}

export function toFqdn(domainName: string, rawName: string): string {
  const domain = String(domainName || '').trim().toLowerCase().replace(/\.$/, '');
  const name = String(rawName || '@').trim().toLowerCase().replace(/\.$/, '');
  if (!name || name === '@') return domain;
  if (name === domain || name.endsWith(`.${domain}`)) return name;
  return `${name}.${domain}`;
}

function toRelativeName(domainName: string, fqdn: string): string {
  const domain = String(domainName || '').trim().toLowerCase().replace(/\.$/, '');
  const clean = String(fqdn || '').trim().toLowerCase().replace(/\.$/, '');
  if (clean === domain) return '';
  if (clean.endsWith(`.${domain}`)) return clean.slice(0, -(domain.length + 1));
  return clean;
}

function recordsShareName(zoneName: string, a: string, b: string): boolean {
  return toFqdn(zoneName, a) === toFqdn(zoneName, b);
}

export function normalizeTrackingHostname(raw: string, domainName: string): string {
  const host = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/\.$/, '');
  if (!host) return '';
  if (!host.includes('.')) return `${host}.${String(domainName || '').trim().toLowerCase()}`;
  return host;
}

function isValidHostname(host: string): boolean {
  if (!host || host.length > 253) return false;
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
}

/**
 * Keeps exactly one SPF record: adds the mechanisms required by `desired` that are
 * missing from `existing` and preserves the existing terminal `all` policy.
 */
export function mergeSpfRecord(existing: string, desired: string): string {
  const ex = normalizeDnsValue('TXT', existing);
  const de = normalizeDnsValue('TXT', desired);
  if (!/^v=spf1(\s|$)/i.test(ex)) return de;
  if (!/^v=spf1(\s|$)/i.test(de)) return ex;
  const exTokens = ex.split(' ');
  const deTokens = de.split(' ');
  const existingLower = new Set(exTokens.map((t) => t.toLowerCase()));
  const mechanisms = deTokens.slice(1).filter((t) => {
    const l = t.toLowerCase();
    return Boolean(l) && !/^[+\-~?]?all$/.test(l);
  });
  const missing = mechanisms.filter((m) => !existingLower.has(m.toLowerCase()));
  if (missing.length === 0) return ex;
  const allIndex = exTokens.findIndex((t) => /^[+\-~?]?all$/i.test(t));
  if (allIndex >= 0) {
    return [...exTokens.slice(0, allIndex), ...missing, ...exTokens.slice(allIndex)].join(' ');
  }
  return [...exTokens, ...missing].join(' ');
}

export function inferRecordPurpose(record: { type: string; name: string; value: string; purpose?: string }, trackingHost?: string | null): DnsRecordPurpose {
  const name = String(record.name || '').toLowerCase();
  const value = String(record.value || '').trim().toLowerCase();
  const declared = String(record.purpose || '').trim().toUpperCase();
  if (declared === 'SPF' || declared === 'DKIM' || declared === 'DMARC' || declared === 'MX' || declared === 'TRACKING' || declared === 'CUSTOM') {
    if (declared === 'SPF' && !value.startsWith('v=spf1')) return 'CUSTOM';
    return declared as DnsRecordPurpose;
  }
  if (record.type === 'MX') return 'MX';
  if (name.startsWith('_dmarc.') || value.startsWith('v=dmarc1')) return 'DMARC';
  if (value.startsWith('v=spf1')) return 'SPF';
  if (name.includes('._domainkey.')) return 'DKIM';
  if (trackingHost && name === trackingHost.toLowerCase()) return 'TRACKING';
  if (record.type === 'CNAME') return 'CUSTOM';
  return 'CUSTOM';
}

function dedupeDesiredRecords(records: DesiredDnsRecord[]): DesiredDnsRecord[] {
  const out: DesiredDnsRecord[] = [];
  const seen = new Set<string>();
  const singleKeys = new Set<string>();
  for (const record of records) {
    const identity = `${record.type}|${record.name}|${normalizeDnsValue(record.type, record.value)}|${record.priority ?? ''}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    // Only one SPF / DMARC / DKIM or CNAME per name may exist.
    const single = record.purpose === 'SPF' || record.purpose === 'DMARC' || record.purpose === 'DKIM' || record.type === 'CNAME';
    const singleKey = `${record.type}|${record.name}|${record.type === 'CNAME' ? 'CNAME' : record.purpose}`;
    if (single) {
      if (singleKeys.has(singleKey)) continue;
      singleKeys.add(singleKey);
    }
    out.push(record);
  }
  return out;
}

export function validateCustomRecords(domainName: string, customRecords: DnsProvisioningRecordInput[] = []): void {
  const domain = String(domainName || '').trim().toLowerCase().replace(/\.$/, '');
  for (const record of customRecords) {
    if (!['TXT', 'CNAME', 'MX'].includes(record.type)) continue;
    const fqdn = toFqdn(domain, record.name);
    if (fqdn === domain) {
      throw new Error(`Custom DNS records must target a subdomain of ${domain}, not the domain itself (${record.type} ${record.name}).`);
    }
    if (fqdn.startsWith('_dmarc.') || fqdn.includes('._domainkey.') || fqdn === `_midas-verify.${domain}`) {
      throw new Error(`Custom DNS records cannot modify protected DMARC, DKIM, or verification records (${record.type} ${fqdn}).`);
    }
  }
}

export function buildDesiredRecords(input: {
  domainName: string;
  espProvider: string;
  espRecords: EspDnsRecord[];
  trackingHost?: string | null;
  trackingTarget?: string;
  customRecords?: DnsProvisioningRecordInput[];
}): DesiredDnsRecord[] {
  const domainName = input.domainName.trim().toLowerCase();
  const espProvider = String(input.espProvider || 'mailgun').toLowerCase();
  const trackingHost = input.trackingHost ? input.trackingHost.trim().toLowerCase() : null;
  const records: DesiredDnsRecord[] = [];

  const pushRecord = (record: DesiredDnsRecord) => {
    const clean: DesiredDnsRecord = {
      ...record,
      name: toFqdn(domainName, record.name),
      value: record.type === 'CNAME' || record.type === 'MX' ? record.value.trim().replace(/\.$/, '') : record.value.trim(),
    };
    if (!clean.name || !clean.value) return;
    records.push(clean);
  };

  for (const espRecord of input.espRecords || []) {
    if (!['TXT', 'CNAME', 'MX'].includes(espRecord.type)) continue;
    const name = toFqdn(domainName, espRecord.name);
    if (trackingHost && espProvider === 'resend' && name === trackingHost) continue;
    const purpose = inferRecordPurpose({ ...espRecord, name }, trackingHost);
    pushRecord({
      type: espRecord.type,
      name,
      value: espRecord.value,
      priority: espRecord.priority,
      purpose,
    });
  }

  if (!records.some((r) => r.purpose === 'SPF')) {
    if (espProvider === 'resend') {
      pushRecord({ type: 'TXT', name: `send.${domainName}`, value: 'v=spf1 include:amazonses.com ~all', purpose: 'SPF' });
    } else if (espProvider === 'mailgun') {
      pushRecord({ type: 'TXT', name: domainName, value: 'v=spf1 include:mailgun.org ~all', purpose: 'SPF' });
    } else {
      pushRecord({ type: 'TXT', name: domainName, value: 'v=spf1 mx ~all', purpose: 'SPF' });
    }
  }

  if (espProvider === 'mailgun' && !records.some((r) => r.type === 'MX')) {
    pushRecord({ type: 'MX', name: domainName, value: 'mxa.mailgun.org', priority: 10, purpose: 'MX' });
    pushRecord({ type: 'MX', name: domainName, value: 'mxb.mailgun.org', priority: 10, purpose: 'MX' });
  }

  if (!records.some((r) => r.purpose === 'DMARC')) {
    pushRecord({
      type: 'TXT',
      name: `_dmarc.${domainName}`,
      value: `v=DMARC1; p=none; rua=mailto:dmarc@${domainName}; fo=1`,
      purpose: 'DMARC',
    });
  }

  for (const custom of input.customRecords || []) {
    if (!['TXT', 'CNAME', 'MX'].includes(custom.type)) continue;
    const name = toFqdn(domainName, custom.name);
    const purpose = inferRecordPurpose({ type: custom.type, name, value: custom.value, purpose: custom.purpose }, trackingHost);
    const collidesWithDerived = records.some(
      (existing) =>
        existing.type === custom.type &&
        existing.name === name &&
        (existing.type === 'CNAME' ||
          existing.type === 'MX' ||
          existing.purpose === purpose ||
          ['SPF', 'DKIM', 'DMARC', 'TRACKING'].includes(existing.purpose))
    );
    // Custom records only add; they never rewrite ESP-derived or tracking records.
    if (collidesWithDerived) continue;
    pushRecord({ type: custom.type, name, value: custom.value, priority: custom.priority, purpose });
  }

  if (trackingHost && input.trackingTarget) {
    for (let i = records.length - 1; i >= 0; i--) {
      if (records[i].type === 'CNAME' && records[i].name === trackingHost) records.splice(i, 1);
    }
    pushRecord({ type: 'CNAME', name: trackingHost, value: input.trackingTarget, purpose: 'TRACKING' });
  }

  return dedupeDesiredRecords(records);
}

export function detectDkimSelector(records: DesiredDnsRecord[], domainName: string): string | null {
  const domain = domainName.trim().toLowerCase();
  for (const record of records) {
    if (record.purpose !== 'DKIM' || record.type !== 'TXT') continue;
    const suffix = `._domainkey.${domain}`;
    if (record.name.endsWith(suffix)) {
      const selector = record.name.slice(0, -suffix.length);
      if (selector) return selector;
    }
  }
  return null;
}

function decideRecordAction(desired: DesiredDnsRecord, existing: ExistingDnsRecord[], domainName: string): RecordDecision {
  const sameName = existing.filter(
    (r) => String(r.type).toUpperCase() === desired.type && recordsShareName(domainName, r.name, desired.name)
  );

  if (desired.type === 'TXT') {
    const spfExisting = sameName.filter((r) => /^v=spf1(\s|$)/i.test(normalizeDnsValue('TXT', r.value)));
    const isSpf = desired.purpose === 'SPF' || /^v=spf1(\s|$)/i.test(desired.value);
    if (isSpf) {
      if (spfExisting.length === 0) return { action: 'create' };
      const primary = spfExisting[0];
      const merged = mergeSpfRecord(primary.value, desired.value);
      if (valuesMatch('TXT', merged, primary.value, 'SPF')) {
        return {
          action: 'unchanged',
          existingId: primary.id,
          note: spfExisting.length > 1 ? 'Multiple SPF records exist at this name; review the extras manually.' : undefined,
        };
      }
      return {
        action: 'update',
        existingId: primary.id,
        value: merged,
        note:
          spfExisting.length > 1
            ? 'Merged into the first SPF record; extra SPF records still need manual cleanup.'
            : merged !== normalizeDnsValue('TXT', desired.value)
              ? 'Merged with existing SPF record.'
              : undefined,
      };
    }

    const isDmarc = desired.purpose === 'DMARC' || desired.name.startsWith('_dmarc.');
    if (isDmarc) {
      const dmarcExisting = sameName.filter((r) => /^v=dmarc1(\s|;|$)/i.test(normalizeDnsValue('TXT', r.value)));
      if (dmarcExisting.length > 0) {
        return { action: 'unchanged', existingId: dmarcExisting[0].id, note: 'Existing DMARC record kept.' };
      }
      if (sameName.length > 0) {
        return { action: 'skip', note: 'A non-DMARC TXT record already exists at the DMARC name; not overwritten.' };
      }
      return { action: 'create' };
    }

    const matching = sameName.find((r) => valuesMatch('TXT', r.value, desired.value));
    if (matching) return { action: 'unchanged', existingId: matching.id };

    if (desired.purpose === 'DKIM') {
      const existingDkim = sameName.find((r) => {
        const v = normalizeDnsValue('TXT', r.value).toLowerCase();
        return v.includes('p=') || v.startsWith('v=dkim1');
      });
      if (existingDkim) {
        return {
          action: 'update',
          existingId: existingDkim.id,
          value: desired.value,
          note: sameName.length > 1 ? 'Updated the first DKIM record at this selector; review any rotated keys manually.' : undefined,
        };
      }
    }
    return { action: 'create' };
  }

  if (desired.type === 'CNAME') {
    const matching = sameName.find((r) => valuesMatch('CNAME', r.value, desired.value));
    if (matching) return { action: 'unchanged', existingId: matching.id };
    if (sameName.length > 0) {
      return {
        action: 'update',
        existingId: sameName[0].id,
        value: desired.value,
        note: sameName.length > 1 ? 'Updated the first CNAME at this name; review duplicates manually.' : undefined,
      };
    }
    return { action: 'create' };
  }

  // MX
  const sameExchange = sameName.find((r) => valuesMatch('MX', r.value, desired.value));
  if (sameExchange) {
    if (desired.priority === undefined || sameExchange.priority === undefined || sameExchange.priority === desired.priority) {
      return { action: 'unchanged', existingId: sameExchange.id };
    }
    return { action: 'update', existingId: sameExchange.id, priority: desired.priority };
  }
  return { action: 'create' };
}

class CloudflareDnsAdapter implements DnsAdapter {
  provider = 'cloudflare' as const;

  constructor(private token: string, private zoneId: string, private zoneName: string) {}

  static async connect(token: string, domainName: string): Promise<{ adapter?: CloudflareDnsAdapter; error?: string }> {
    const headers = { Authorization: `Bearer ${token}` };
    const preferredZoneId = env.CLOUDFLARE_ZONE_ID?.trim();
    if (preferredZoneId) {
      try {
        const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${preferredZoneId}`, {
          headers,
          signal: AbortSignal.timeout(8_000),
        });
        const data: any = await res.json().catch(() => ({}));
        const zoneName = String(data?.result?.name || '').toLowerCase();
        if (res.ok && data?.success && zoneName && (zoneName === domainName || domainName.endsWith(`.${zoneName}`))) {
          return { adapter: new CloudflareDnsAdapter(token, preferredZoneId, zoneName) };
        }
      } catch {}
    }

    const labels = domainName.split('.');
    const candidates: string[] = [];
    for (let i = 0; i < Math.max(labels.length - 1, 1); i++) candidates.push(labels.slice(i).join('.'));
    let lastError: string | undefined;
    for (const candidate of candidates) {
      try {
        const res = await fetch(`https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(candidate)}`, {
          headers,
          signal: AbortSignal.timeout(8_000),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          lastError = data?.errors?.[0]?.message || `Cloudflare API error (${res.status})`;
          break;
        }
        const zone = Array.isArray(data?.result)
          ? data.result.find((z: any) => String(z?.name || '').toLowerCase() === candidate)
          : null;
        if (zone?.id) return { adapter: new CloudflareDnsAdapter(token, String(zone.id), candidate) };
      } catch (err: any) {
        lastError = err?.message || 'Cloudflare API unavailable';
        break;
      }
    }
    return { error: lastError || `Cloudflare zone for ${domainName} was not found in the connected account.` };
  }

  private async listExisting(type: string, name: string): Promise<ExistingDnsRecord[]> {
    const url = `https://api.cloudflare.com/client/v4/zones/${this.zoneId}/dns_records?type=${encodeURIComponent(type)}&name=${encodeURIComponent(name)}&per_page=100`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(10_000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.success === false) {
      throw new Error(data?.errors?.[0]?.message || `Cloudflare DNS list failed (${res.status})`);
    }
    return (Array.isArray(data?.result) ? data.result : []).map((r: any) => ({
      id: String(r.id),
      type: String(r.type || type).toUpperCase(),
      name: String(r.name || name),
      value: String(r.content ?? ''),
      priority: r.priority !== undefined && r.priority !== null ? Number(r.priority) : undefined,
    }));
  }

  private buildPayload(record: DesiredDnsRecord, value: string, priority?: number) {
    const payload: Record<string, unknown> = {
      type: record.type,
      name: record.name,
      content: value,
      ttl: 1,
      proxied: false,
    };
    if (record.type === 'MX') payload.priority = priority ?? record.priority ?? 10;
    return payload;
  }

  async upsert(record: DesiredDnsRecord): Promise<DnsRecordResult> {
    try {
      const existing = await this.listExisting(record.type, record.name);
      const decision = decideRecordAction(record, existing, this.zoneName);
      if (decision.action === 'unchanged') {
        return {
          ...record,
          status: 'unchanged',
          provider: this.provider,
          providerRecordId: decision.existingId,
          note: decision.note,
        };
      }
      if (decision.action === 'skip') {
        return { ...record, status: 'skipped', provider: this.provider, note: decision.note };
      }
      const value = decision.value ?? record.value;
      const priority = decision.priority ?? record.priority;
      const payload = this.buildPayload(record, value, priority);

      if (decision.action === 'update' && decision.existingId) {
        const res = await fetch(
          `https://api.cloudflare.com/client/v4/zones/${this.zoneId}/dns_records/${encodeURIComponent(decision.existingId)}`,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10_000),
          }
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || data?.success === false) {
          throw new Error(data?.errors?.[0]?.message || `Cloudflare DNS update failed (${res.status})`);
        }
        return {
          ...record,
          value,
          status: 'updated',
          provider: this.provider,
          providerRecordId: decision.existingId,
          note: decision.note,
        };
      }

      const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${this.zoneId}/dns_records`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) {
        throw new Error(data?.errors?.[0]?.message || `Cloudflare DNS create failed (${res.status})`);
      }
      return {
        ...record,
        value,
        status: 'created',
        provider: this.provider,
        providerRecordId: data?.result?.id ? String(data.result.id) : undefined,
        note: decision.note,
      };
    } catch (err: any) {
      return { ...record, status: 'failed', provider: this.provider, error: err?.message || 'Cloudflare DNS request failed' };
    }
  }
}

class VercelDnsAdapter implements DnsAdapter {
  provider = 'vercel' as const;

  constructor(private token: string, private teamId: string | null, private zoneName: string) {}

  static async connect(token: string, teamId: string | null, domainName: string): Promise<{ adapter?: VercelDnsAdapter; error?: string }> {
    const headers = { Authorization: `Bearer ${token}` };
    const teamQs = teamId ? `&teamId=${encodeURIComponent(teamId)}` : '';
    const labels = domainName.split('.');
    const candidates: string[] = [];
    for (let i = 0; i < Math.max(labels.length - 1, 1); i++) candidates.push(labels.slice(i).join('.'));
    let lastError: string | undefined;
    for (const candidate of candidates) {
      try {
        const res = await fetch(
          `https://api.vercel.com/v5/domains/${encodeURIComponent(candidate)}/records?limit=1${teamQs}`,
          { headers, signal: AbortSignal.timeout(8_000) }
        );
        if (res.ok) return { adapter: new VercelDnsAdapter(token, teamId, candidate) };
        const data: any = await res.json().catch(() => ({}));
        lastError = data?.error?.message || `Vercel DNS API error (${res.status})`;
        if (res.status === 401 || res.status === 403) break;
      } catch (err: any) {
        lastError = err?.message || 'Vercel DNS API unavailable';
        break;
      }
    }
    return { error: lastError || `Domain ${domainName} is not managed in the connected Vercel account.` };
  }

  private teamQuery(): string {
    return this.teamId ? `?teamId=${encodeURIComponent(this.teamId)}` : '';
  }

  private async listExisting(type: string, name: string): Promise<ExistingDnsRecord[]> {
    const res = await fetch(
      `https://api.vercel.com/v5/domains/${encodeURIComponent(this.zoneName)}/records?limit=100${this.teamId ? `&teamId=${encodeURIComponent(this.teamId)}` : ''}`,
      { headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(10_000) }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Vercel DNS list failed (${res.status})`);
    const rows: any[] = Array.isArray(data?.records) ? data.records : [];
    return rows
      .filter((r) => String(r?.type || '').toUpperCase() === type && recordsShareName(this.zoneName, r.name, name))
      .map((r: any) => ({
        id: String(r.id),
        type: String(r.type).toUpperCase(),
        name: toFqdn(this.zoneName, r.name),
        value: String(r.value ?? ''),
        priority:
          r.mxPriority !== undefined && r.mxPriority !== null
            ? Number(r.mxPriority)
            : r.priority !== undefined && r.priority !== null
              ? Number(r.priority)
              : undefined,
      }));
  }

  private buildPayload(record: DesiredDnsRecord, value: string, priority?: number) {
    const payload: Record<string, unknown> = {
      type: record.type,
      name: toRelativeName(this.zoneName, record.name),
      value,
      ttl: Math.max(60, record.ttl || TTL_SECONDS),
    };
    if (record.type === 'MX') payload.mxPriority = priority ?? record.priority ?? 10;
    return payload;
  }

  async upsert(record: DesiredDnsRecord): Promise<DnsRecordResult> {
    try {
      const existing = await this.listExisting(record.type, record.name);
      const decision = decideRecordAction(record, existing, this.zoneName);
      if (decision.action === 'unchanged') {
        return { ...record, status: 'unchanged', provider: this.provider, providerRecordId: decision.existingId, note: decision.note };
      }
      if (decision.action === 'skip') {
        return { ...record, status: 'skipped', provider: this.provider, note: decision.note };
      }
      const value = decision.value ?? record.value;
      const priority = decision.priority ?? record.priority;
      const payload = this.buildPayload(record, value, priority);

      if (decision.action === 'update' && decision.existingId) {
        const res = await fetch(
          `https://api.vercel.com/v1/domains/records/${encodeURIComponent(decision.existingId)}${this.teamQuery()}`,
          {
            method: 'PATCH',
            headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10_000),
          }
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || `Vercel DNS update failed (${res.status})`);
        return {
          ...record,
          value,
          status: 'updated',
          provider: this.provider,
          providerRecordId: decision.existingId,
          note: decision.note,
        };
      }

      const res = await fetch(
        `https://api.vercel.com/v2/domains/${encodeURIComponent(this.zoneName)}/records${this.teamQuery()}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message || `Vercel DNS create failed (${res.status})`);
      return {
        ...record,
        value,
        status: 'created',
        provider: this.provider,
        providerRecordId: data?.uid ? String(data.uid) : undefined,
        note: decision.note,
      };
    } catch (err: any) {
      return { ...record, status: 'failed', provider: this.provider, error: err?.message || 'Vercel DNS request failed' };
    }
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('DNS lookup timed out')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function liveVerifyRecord(record: DesiredDnsRecord): Promise<boolean> {
  try {
    if (record.type === 'TXT') {
      const rows = await withTimeout(dns.promises.resolveTxt(record.name), LIVE_CHECK_TIMEOUT_MS);
      return rows.some((chunks) => valuesMatch('TXT', chunks.join(''), record.value, record.purpose));
    }
    if (record.type === 'CNAME') {
      const targets = await withTimeout(dns.promises.resolveCname(record.name), LIVE_CHECK_TIMEOUT_MS);
      return targets.some((t) => normalizeDnsValue('CNAME', t) === normalizeDnsValue('CNAME', record.value));
    }
    if (record.type === 'MX') {
      const rows = await withTimeout(dns.promises.resolveMx(record.name), LIVE_CHECK_TIMEOUT_MS);
      return rows.some(
        (m) =>
          normalizeDnsValue('MX', m.exchange) === normalizeDnsValue('MX', record.value) &&
          (record.priority === undefined || m.priority === record.priority)
      );
    }
  } catch {}
  return false;
}

async function liveVerifyCname(hostname: string, expectedTarget: string): Promise<boolean> {
  try {
    const targets = await withTimeout(dns.promises.resolveCname(hostname), LIVE_CHECK_TIMEOUT_MS);
    return targets.some((target) => {
      const t = normalizeDnsValue('CNAME', target);
      const expected = normalizeDnsValue('CNAME', expectedTarget);
      return t === expected || t.includes('vercel') || t.includes('midas') || t === expectedTarget;
    });
  } catch {
    return false;
  }
}

function expectedTrackingCnameTarget(): string {
  if (env.CLOUDFLARE_SAAS_FALLBACK_ORIGIN?.trim()) return env.CLOUDFLARE_SAAS_FALLBACK_ORIGIN.trim().toLowerCase();
  if (env.VERCEL_TOKEN?.trim() && env.VERCEL_PROJECT_ID?.trim()) return 'cname.vercel-dns.com';
  return dnsService.getExpectedTrackingTarget();
}

function parseStoredMeta(raw: string | null | undefined): Partial<ProvisioningMeta> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export class DnsProvisioningService {
  private async resolveAdapter(
    domainName: string,
    requested?: ProvisionDomainOptions['provider']
  ): Promise<{ adapter: DnsAdapter | null; provider: DnsProviderName; reason: string | null }> {
    const wanted = requested || 'auto';
    if (wanted === 'manual') return { adapter: null, provider: 'manual', reason: null };
    const reasons: string[] = [];

    if ((wanted === 'auto' || wanted === 'cloudflare') && env.CLOUDFLARE_API_TOKEN?.trim()) {
      const cf = await CloudflareDnsAdapter.connect(env.CLOUDFLARE_API_TOKEN.trim(), domainName);
      if (cf.adapter) return { adapter: cf.adapter, provider: 'cloudflare', reason: null };
      if (cf.error) reasons.push(cf.error);
    } else if (wanted === 'cloudflare') {
      reasons.push('CLOUDFLARE_API_TOKEN is not configured.');
    }

    if ((wanted === 'auto' || wanted === 'vercel') && env.VERCEL_TOKEN?.trim()) {
      const v = await VercelDnsAdapter.connect(env.VERCEL_TOKEN.trim(), env.VERCEL_TEAM_ID?.trim() || null, domainName);
      if (v.adapter) return { adapter: v.adapter, provider: 'vercel', reason: null };
      if (v.error) reasons.push(v.error);
    } else if (wanted === 'vercel') {
      reasons.push('VERCEL_TOKEN is not configured.');
    }

    if (wanted === 'auto' && reasons.length === 0) {
      reasons.push('No DNS provider credentials configured (set CLOUDFLARE_API_TOKEN or VERCEL_TOKEN).');
    }
    return { adapter: null, provider: 'manual', reason: reasons.join(' ') || null };
  }

  private async syncDomainStatus(
    domain: any,
    inspection: DnsInspectionReport | null,
    esp: { verified: boolean } | null
  ): Promise<{ ready: boolean; warnings: string[] }> {
    const warnings: string[] = [];
    const provider = String(domain.espProvider || 'mailgun').toLowerCase();
    let espVerified = Boolean(esp?.verified);

    if (provider !== 'smtp' && !espVerified) {
      try {
        const verified = await domainService.verifyEspDomain(domain);
        espVerified = verified.verified;
        warnings.push(...(verified.warnings || []));
      } catch (err: any) {
        warnings.push(err?.message || 'ESP domain verification failed');
      }
    }

    const spfOk = Boolean(inspection?.spf.verified);
    const dkimOk = Boolean(inspection?.dkim.verified);
    let ready = false;
    if (provider === 'resend') ready = espVerified;
    else if (provider === 'mailgun') ready = espVerified || (spfOk && dkimOk) || Boolean(domain.sendTestPassedAt);
    else ready = spfOk && dkimOk;

    const nextStatus = ready ? 'active' : 'pending_setup';
    await prisma.domain.update({
      where: { id: domain.id },
      data: { status: nextStatus, dnsLastCheckedAt: new Date() },
    });
    return { ready, warnings };
  }

  async provisionDomain(userId: string, domainId: string, options: ProvisionDomainOptions = {}): Promise<DomainProvisioningResult> {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const domainName = String(domain.domainName).trim().toLowerCase();
    const espProvider = String(domain.espProvider || 'mailgun').toLowerCase();
    const warnings: string[] = [];
    const storedMeta = parseStoredMeta(domain.dnsRecords);

    let trackingHost: string | null = null;
    const trackingRequested = options.trackingDomain?.trim();
    if (trackingRequested) {
      trackingHost = normalizeTrackingHostname(trackingRequested, domainName);
      if (!isValidHostname(trackingHost)) {
        throw new Error('Provide a valid tracking hostname, e.g. track.yourdomain.com');
      }
      if (!isHostUnderDomain(domainName, trackingHost)) {
        throw new Error(`Tracking hostname must be ${domainName} or a subdomain of it.`);
      }
    } else {
      const candidate = normalizeTrackingHostname(domain.trackingDomain || `track.${domainName}`, domainName);
      if (!isHostUnderDomain(domainName, candidate)) {
        warnings.push(`Stored tracking hostname ${candidate} is outside ${domainName} and was ignored.`);
      } else {
        try {
          await planGuardService.assertFeatureAccess(userId, 'allowCustomTrackingDomain');
          trackingHost = candidate;
        } catch (err: any) {
          warnings.push(`Tracking hostname skipped: ${err?.message || 'plan does not include custom tracking hostnames'}`);
        }
      }
    }

    let espDomainId: string | null = domain.espDomainId || null;
    let espRecords: EspDnsRecord[] = [];
    let espStatus: string | null = null;
    let espVerified = false;
    if (options.createEspDomain !== false) {
      try {
        const esp = await domainService.getEspProvisioning(domain);
        espDomainId = esp.espDomainId || espDomainId;
        espRecords = esp.records;
        espStatus = esp.status;
        espVerified = esp.verified;
        warnings.push(...(esp.warnings || []));
      } catch (err: any) {
        warnings.push(err?.message || 'Could not create or read the ESP domain automatically.');
      }
    }

    if (espRecords.length === 0 && Array.isArray((storedMeta as any)?.records)) {
      for (const r of (storedMeta as any).records) {
        if (r && ['TXT', 'CNAME', 'MX'].includes(r.type) && r.value && r.name) {
          espRecords.push({ type: r.type, name: r.name, value: r.value, priority: r.priority, purpose: r.purpose });
        }
      }
    }

    validateCustomRecords(domainName, options.customRecords);

    const trackingTarget = expectedTrackingCnameTarget();
    const desired = buildDesiredRecords({
      domainName,
      espProvider,
      espRecords,
      trackingHost,
      trackingTarget,
      customRecords: options.customRecords,
    });
    const dkimSelector =
      options.dkimSelector?.trim() || detectDkimSelector(desired, domainName) || storedMeta?.dkimSelector || null;

    if (desired.length === 0) {
      warnings.push('No DNS records could be derived for this domain. Check the ESP credentials and try again.');
    }

    const ownership = await verifyDomainOwnership({ id: domain.id, domainName });
    if (!ownership.verified) {
      warnings.push(
        `Prove you control ${domainName}: add the TXT record ${ownership.recordName} = ${ownership.recordValue}, then run provisioning again.`
      );
    }

    const { adapter, provider, reason } = ownership.verified
      ? await this.resolveAdapter(domainName, options.provider)
      : { adapter: null, provider: 'manual' as const, reason: null };
    const results: DnsRecordResult[] = [];

    if (!adapter) {
      if (reason) warnings.push(reason);
      for (const record of desired) {
        results.push({
          ...record,
          status: 'pending',
          provider: 'manual',
          error: reason || undefined,
          note: ownership.verified
            ? 'Add this record at your DNS provider (or connect a Cloudflare/Vercel DNS token) and then re-run verification.'
            : `Add the ownership TXT record ${ownership.recordName} = ${ownership.recordValue}, then re-run provisioning.`,
        });
      }
    } else {
      for (const record of desired) {
        const result = await adapter.upsert(record);
        results.push(result);
        if (result.status === 'failed' && result.error) {
          warnings.push(`${record.type} ${record.name}: ${result.error}`);
        }
      }
    }

    if (results.length > 0) {
      const checked = await Promise.all(
        results.map(async (result) => {
          if (result.status === 'failed' || result.status === 'pending') return { ...result, liveVerified: false };
          const live = await liveVerifyRecord(result);
          return { ...result, liveVerified: live };
        })
      );
      results.length = 0;
      results.push(...checked);
    }

    let trackingResult: TrackingHostnameResult | null = null;
    if (trackingHost) {
      const trackingRecordResult = results.find((r) => r.purpose === 'TRACKING') || null;
      let attachment: Awaited<ReturnType<typeof dnsService.attachTrackingHostname>> | null = null;
      if (options.attachHostname !== false && ownership.verified) {
        attachment = await dnsService.attachTrackingHostname(trackingHost);
        for (const w of [attachment.cloudflareWarning, attachment.vercelWarning]) {
          if (w) warnings.push(w);
        }
      }
      const cnameVerified = trackingRecordResult ? await liveVerifyCname(trackingHost, trackingTarget) : false;
      let tlsVerified = false;
      if (attachment?.cloudflareStatus === 'active') {
        tlsVerified = true;
      } else if (cnameVerified) {
        tlsVerified = await dnsService.verifyTrackingEndpointTls(trackingHost);
      }
      let status: TrackingHostnameResult['status'];
      if (tlsVerified) status = 'active';
      else if (cnameVerified) status = 'pending_ssl';
      else if (attachment?.attached) status = 'pending';
      else status = 'manual';

      const warningParts: string[] = [];
      if (attachment?.cloudflareWarning) warningParts.push(attachment.cloudflareWarning);
      if (attachment?.vercelWarning) warningParts.push(attachment.vercelWarning);
      if (cnameVerified && !tlsVerified) {
        warningParts.push(
          `CNAME resolves, but HTTPS routing on https://${trackingHost}/api/health is not live yet. Keeping the default tracking URL until TLS is ready.`
        );
      }
      if (!attachment?.attached && !cnameVerified) {
        warningParts.push(
          `Attach ${trackingHost} to the MIDAS Vercel project or Cloudflare for SaaS, or add the CNAME ${trackingHost} -> ${trackingTarget} manually.`
        );
      }
      trackingResult = {
        hostname: trackingHost,
        expectedCnameTarget: trackingTarget,
        dnsRecord: trackingRecordResult,
        edgeAttachment: {
          cloudflareStatus: attachment?.cloudflareStatus ?? null,
          vercelStatus: attachment?.vercelStatus ?? null,
          warning: [attachment?.cloudflareWarning, attachment?.vercelWarning].filter(Boolean).join(' ') || null,
        },
        status,
        cnameVerified,
        tlsVerified,
        warning: warningParts.join(' ') || null,
      };
    }

    const now = new Date();
    const trackingUpdate = trackingHost
      ? {
          trackingDomain: trackingHost,
          trackingHostnameStatus: trackingResult?.status === 'manual' ? 'pending' : trackingResult?.status || 'pending',
          trackingStatus: Boolean(trackingResult?.cnameVerified),
        }
      : {};
    await prisma.domain.update({
      where: { id: domain.id },
      data: {
        ...(espDomainId ? { espDomainId } : {}),
        dnsProvider: provider,
        dnsProvisionedAt: now,
        ...trackingUpdate,
      },
    });

    let inspection: DnsInspectionReport | null = null;
    try {
      inspection = await dnsService.inspectDomainDns(userId, domain.id, dkimSelector || undefined);
    } catch (err: any) {
      warnings.push(err?.message || 'DNS inspection failed');
    }

    let nextStatus = domain.status;
    if (espVerified || (espProvider !== 'resend' && inspection?.spf.verified && inspection?.dkim.verified)) {
      try {
        const sync = await this.syncDomainStatus(
          { ...domain, espDomainId, sendTestPassedAt: domain.sendTestPassedAt },
          inspection,
          { verified: espVerified }
        );
        warnings.push(...sync.warnings);
        nextStatus = sync.ready ? 'active' : domain.status;
      } catch (err: any) {
        logger.warn({ err: err?.message, domainId: domain.id }, 'Post-provisioning verification failed');
      }
    }

    const meta: ProvisioningMeta = {
      version: 1,
      source: 'provision',
      provider,
      records: results,
      tracking: trackingResult,
      dkimSelector,
      ownership,
      warnings,
      updatedAt: now.toISOString(),
    };
    await prisma.domain.update({
      where: { id: domain.id },
      data: {
        dnsRecords: JSON.stringify({ ...meta, espStatus }),
        dnsLastCheckedAt: now,
      },
    });

    return {
      domainId: domain.id,
      domainName,
      espProvider,
      espDomainId,
      dnsProvider: provider,
      records: results,
      tracking: trackingResult,
      inspection,
      status: nextStatus,
      ownership,
      warnings,
    };
  }

  async verifyDomain(
    userId: string,
    domainId: string,
    options: { dkimSelector?: string } = {}
  ): Promise<DomainVerificationResult> {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const domainName = String(domain.domainName).trim().toLowerCase();
    const espProvider = String(domain.espProvider || 'mailgun').toLowerCase();
    const warnings: string[] = [];
    const storedMeta = parseStoredMeta(domain.dnsRecords);
    const dkimSelector = options.dkimSelector?.trim() || storedMeta?.dkimSelector || null;

    let espDomainId = domain.espDomainId || null;
    let espStatus = 'manual';
    let espVerified = false;
    try {
      const esp = await domainService.verifyEspDomain(domain);
      espDomainId = esp.espDomainId || espDomainId;
      espStatus = esp.status;
      espVerified = esp.verified;
      warnings.push(...(esp.warnings || []));
    } catch (err: any) {
      warnings.push(err?.message || 'ESP domain verification failed');
    }

    let inspection: DnsInspectionReport | null = null;
    try {
      inspection = await dnsService.inspectDomainDns(userId, domain.id, dkimSelector || undefined);
    } catch (err: any) {
      warnings.push(err?.message || 'DNS inspection failed');
    }

    const spfOk = Boolean(inspection?.spf.verified);
    const dkimOk = Boolean(inspection?.dkim.verified);
    let ready = false;
    if (espProvider === 'resend') ready = espVerified;
    else if (espProvider === 'mailgun') ready = espVerified || (spfOk && dkimOk) || Boolean(domain.sendTestPassedAt);
    else ready = spfOk && dkimOk;

    const nextStatus = ready ? 'active' : 'pending_setup';
    const now = new Date();
    await prisma.domain.update({
      where: { id: domain.id },
      data: {
        ...(espDomainId ? { espDomainId } : {}),
        status: nextStatus,
        dnsLastCheckedAt: now,
      },
    });

    if (storedMeta) {
      const updatedMeta = { ...storedMeta, espStatus, warnings, updatedAt: now.toISOString() };
      await prisma.domain.update({
        where: { id: domain.id },
        data: { dnsRecords: JSON.stringify(updatedMeta) },
      });
    }

    return {
      domainId: domain.id,
      domainName,
      espProvider,
      espDomainId,
      esp: { status: espStatus, verified: espVerified, dkimSelector, warnings },
      inspection,
      ready,
      status: nextStatus,
      warnings,
    };
  }
}

export const dnsProvisioningService = new DnsProvisioningService();
