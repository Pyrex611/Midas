import crypto from 'crypto';
import dns from 'dns';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { getInfraOrigin } from '../lib/urls';
import { planGuardService } from './billing/planGuard.service';
import { explainMailError } from './mailbox.service';

function generateCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export interface EspDnsRecord {
  type: 'TXT' | 'CNAME' | 'MX';
  name: string;
  value: string;
  priority?: number;
  purpose?: string;
}

export interface EspProvisioningResult {
  espDomainId: string | null;
  records: EspDnsRecord[];
  status: string;
  verified: boolean;
  warnings: string[];
}

function toPriority(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function resendRecordsToEsp(raw: unknown): EspDnsRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: EspDnsRecord[] = [];
  for (const item of raw as any[]) {
    const label = String(item?.record || item?.purpose || '').trim().toUpperCase();
    // MIDAS owns its own branded tracking hostname; ignore Resend's link-tracking CNAME.
    if (['TRACKING', 'CLICK', 'OPEN'].includes(label)) continue;
    const rawType = String(item?.type || '').toUpperCase();
    const type: EspDnsRecord['type'] = rawType === 'MX' ? 'MX' : rawType === 'CNAME' ? 'CNAME' : 'TXT';
    const name = String(item?.name || '@').trim().toLowerCase();
    const value = String(item?.value || '').trim();
    if (!value || !name) continue;
    let purpose: string | undefined = label || undefined;
    if (type === 'MX') purpose = 'MX';
    else if (value.toLowerCase().startsWith('v=spf1')) purpose = 'SPF';
    else if (name.includes('_domainkey') || label === 'DKIM') purpose = 'DKIM';
    out.push({ type, name, value, priority: toPriority(item?.priority), purpose });
  }
  return out;
}

function mailgunRecordsToEsp(raw: unknown): EspDnsRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: EspDnsRecord[] = [];
  for (const item of raw as any[]) {
    const rawType = String(item?.record_type || item?.type || '').toUpperCase();
    const type: EspDnsRecord['type'] = rawType === 'MX' ? 'MX' : rawType === 'CNAME' ? 'CNAME' : 'TXT';
    const name = String(item?.name || '@').trim().toLowerCase();
    const value = String(item?.value || '').trim();
    if (!value || !name) continue;
    let purpose: string | undefined;
    if (type === 'MX') purpose = 'MX';
    else if (value.toLowerCase().startsWith('v=spf1')) purpose = 'SPF';
    else if (name.includes('_domainkey')) purpose = 'DKIM';
    else if (type === 'CNAME') purpose = 'ESP_CNAME';
    out.push({ type, name, value, priority: toPriority(item?.priority), purpose });
  }
  return out;
}

export class DomainService {
  private baseUrlFor(region?: string | null): string {
    return region === 'eu' ? 'https://api.eu.mailgun.net/v3' : 'https://api.mailgun.net/v3';
  }

  private v4BaseUrlFor(region?: string | null): string {
    return region === 'eu' ? 'https://api.eu.mailgun.net/v4' : 'https://api.mailgun.net/v4';
  }

  private authHeaderFor(mailgunApiKey: string): string {
    const cleanKey = mailgunApiKey.trim();
    return `Basic ${Buffer.from(`api:${cleanKey}`).toString('base64')}`;
  }

  private sanitize(domain: any) {
    if (!domain) return domain;
    const { mailgunApiKeyEncrypted, mailgunWebhookKeyEncrypted, resendWebhookSecretEncrypted, smtpConfigEncrypted, ...rest } = domain;
    const keyDecryptionFailed =
      (Boolean(mailgunApiKeyEncrypted) && !tryDecrypt(mailgunApiKeyEncrypted)) ||
      (Boolean(mailgunWebhookKeyEncrypted) && !tryDecrypt(mailgunWebhookKeyEncrypted)) ||
      (Boolean(smtpConfigEncrypted) && !tryDecrypt(smtpConfigEncrypted));
    return {
      ...rest,
      hasMailgunKey: !!mailgunApiKeyEncrypted,
      hasMailgunWebhookKey: !!mailgunWebhookKeyEncrypted,
      hasResendWebhookSecret: !!resendWebhookSecretEncrypted,
      hasSmtpConfig: !!smtpConfigEncrypted,
      keyDecryptionFailed,
    };
  }

  async checkDmarcPolicy(domainName: string): Promise<{
    policy: 'none' | 'quarantine' | 'reject' | 'missing';
    record?: string;
    bimiReady: boolean;
  }> {
    const cleanDomain = domainName.trim().toLowerCase();
    try {
      const records = await dns.promises.resolveTxt(`_dmarc.${cleanDomain}`);
      const flat = records.map((chunk) => chunk.join('')).join(' ');
      const match = flat.match(/p=(none|quarantine|reject)/i);
      const policy = match ? (match[1].toLowerCase() as any) : 'none';
      const bimiReady = policy === 'quarantine' || policy === 'reject';
      return { policy, record: flat, bimiReady };
    } catch {
      const parts = cleanDomain.split('.');
      if (parts.length > 2) {
        const rootDomain = parts.slice(-2).join('.');
        try {
          const rootRecords = await dns.promises.resolveTxt(`_dmarc.${rootDomain}`);
          const flat = rootRecords.map((chunk) => chunk.join('')).join(' ');
          const match = flat.match(/p=(none|quarantine|reject)/i);
          const policy = match ? (match[1].toLowerCase() as any) : 'none';
          const bimiReady = policy === 'quarantine' || policy === 'reject';
          return { policy, record: flat, bimiReady };
        } catch {}
      }
      return { policy: 'missing', bimiReady: false };
    }
  }

  async updateBimiSettings(
    userId: string,
    domainId: string,
    data: { bimiEnabled: boolean; bimiSvgUrl?: string; bimiVmcUrl?: string }
  ) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const dmarcResult = await this.checkDmarcPolicy(domain.domainName);

    if (data.bimiEnabled && !dmarcResult.bimiReady) {
      throw new Error(
        `Cannot enable BIMI: DMARC policy for ${domain.domainName} is "${dmarcResult.policy}". ` +
        `BIMI requires DMARC to be enforced at p=quarantine or p=reject.`
      );
    }

    const updated = await prisma.domain.update({
      where: { id: domainId },
      data: {
        bimiEnabled: data.bimiEnabled,
        bimiSvgUrl: data.bimiSvgUrl?.trim() || null,
        bimiVmcUrl: data.bimiVmcUrl?.trim() || null,
        dmarcPolicy: dmarcResult.policy,
      },
    });

    return this.sanitize(updated);
  }

  async updateResendWebhookSecret(userId: string, domainId: string, secret?: string | null) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');
    const clean = secret?.trim() || '';
    if (clean && !clean.startsWith('whsec_')) throw new Error('That does not look like a Resend signing secret. It starts with whsec_.');
    const updated = await prisma.domain.update({ where: { id: domainId }, data: { resendWebhookSecretEncrypted: clean ? encrypt(clean) : null } });
    return this.sanitize(updated);
  }

  async updateMailgunWebhookKey(userId: string, domainId: string, webhookSigningKey?: string | null) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const clean = webhookSigningKey?.trim() || '';
    const updated = await prisma.domain.update({
      where: { id: domainId },
      data: {
        mailgunWebhookKeyEncrypted: clean ? encrypt(clean) : null,
      },
    });
    return this.sanitize(updated);
  }

  private async sendTestEmail(domainName: string, mailgunApiKey: string, region: string | null, toEmail: string) {
    const cleanTo = (toEmail || '').trim().toLowerCase();
    if (!cleanTo || !cleanTo.includes('@')) {
      throw new Error(`Invalid test recipient email address: "${toEmail}". Please provide a valid email.`);
    }

    const cleanDomain = domainName.trim().toLowerCase();
    const cleanKey = mailgunApiKey.trim();
    const url = `${this.baseUrlFor(region)}/${cleanDomain}/messages`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeaderFor(cleanKey),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        from: `Midas Connectivity Test <postmaster@${cleanDomain}>`,
        to: cleanTo,
        subject: 'Midas: your domain is connected',
        text: `This confirms ${cleanDomain} can send email through your Mailgun account via Midas.`,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const rawText = await res.text();
    let data: any = {};
    try { data = JSON.parse(rawText); } catch { data = { message: rawText }; }

    if (!res.ok) {
      const errorMsg = data.message || rawText || `HTTP ${res.status}`;
      throw new Error(`Mailgun rejected the test send (${res.status}): ${errorMsg}`);
    }

    return data;
  }

  private async verifyResendKey(apiKey: string) {
    const res = await fetch('https://api.resend.com/domains', {
      headers: { Authorization: `Bearer ${apiKey.trim()}` },
      signal: AbortSignal.timeout(8_000),
    });

    if (res.ok) return;

    const data: any = await res.json().catch(() => ({}));
    if (data?.name === 'restricted_api_key') return;

    throw new Error(`Resend API key rejected (${res.status}): ${data?.message || 'Invalid API key'}`);
  }

  private async verifySmtpCredentials(creds: { host: string; port: number; secure: boolean; user: string; pass: string }) {
    let nodemailer: any;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      nodemailer = require('nodemailer');
    } catch {
      throw new Error('Custom SMTP provider requires the "nodemailer" package to be installed.');
    }

    const transporter = nodemailer.createTransport({
      host: creds.host.trim(),
      port: Number(creds.port) || 587,
      secure: Boolean(creds.secure),
      auth: {
        user: creds.user.trim(),
        pass: creds.pass,
      },
      connectionTimeout: 8_000,
      greetingTimeout: 8_000,
      socketTimeout: 8_000,
    });

    try {
      await transporter.verify();
    } catch (err: any) {
      throw new Error(`SMTP handshake failed: ${err?.message || 'Could not authenticate with SMTP host'}`);
    }
  }

  private routeExpressionFor(domainName: string): string {
    return `match_recipient('.*@${domainName.replace(/\./g, '\\.')}')`;
  }

  private async listRoutes(mailgunApiKey: string, region: string | null): Promise<{ items: any[] }> {
    const res = await fetch(`${this.baseUrlFor(region)}/routes?limit=100`, {
      headers: { Authorization: this.authHeaderFor(mailgunApiKey) },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Failed to list Mailgun routes (${res.status}): ${text}`);
    }
    return res.json();
  }

  private async ensureInboundRoute(
    domainId: string,
    domainName: string,
    mailgunApiKey: string,
    region: string | null
  ): Promise<string> {
    const webhookUrl = `${getInfraOrigin()}/api/webhooks/mailgun/inbound`;
    const expression = this.routeExpressionFor(domainName);

    const current = await prisma.domain.findUnique({ where: { id: domainId }, select: { routeId: true } });
    if (current?.routeId) {
      try {
        const check = await fetch(`${this.baseUrlFor(region)}/routes/${current.routeId}`, {
          headers: { Authorization: this.authHeaderFor(mailgunApiKey) },
          signal: AbortSignal.timeout(10_000),
        });
        if (check.ok) return current.routeId;
      } catch {}
    }

    const list = await this.listRoutes(mailgunApiKey, region);
    const existing = (list.items || []).find((r: any) => r.expression === expression);
    if (existing) return existing.id;

    const form = new URLSearchParams();
    form.set('priority', '0');
    form.set('description', `Midas inbound — ${domainName}`);
    form.set('expression', expression);
    form.append('action', `forward("${webhookUrl}")`);
    form.append('action', 'stop()');

    const res = await fetch(`${this.baseUrlFor(region)}/routes`, {
      method: 'POST',
      headers: {
        Authorization: this.authHeaderFor(mailgunApiKey),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    const raw = await res.text();
    let data: any = {};
    try { data = JSON.parse(raw); } catch { data = { message: raw }; }

    if (!res.ok) {
      throw new Error(data.message || `Failed to create Mailgun inbound route (${res.status})`);
    }
    return data.route?.id || '';
  }

  private parseMailgunRecordsPayload(data: any): { domainObj: any; rawRecords: any[] } {
    const domainObj = data?.domain || data || {};
    const sending =
      data?.sending_dns_records ??
      data?.sending_records ??
      domainObj?.sending_dns_records ??
      domainObj?.sending_records ??
      [];
    const receiving = data?.receiving_dns_records ?? domainObj?.receiving_dns_records ?? [];
    const combined = [
      ...(Array.isArray(sending) ? sending : []),
      ...(Array.isArray(receiving) ? receiving : []),
    ];
    const seen = new Set<string>();
    const rawRecords = combined.filter((r: any) => {
      const key = `${String(r?.record_type || r?.type || '')}|${String(r?.name || '')}|${String(r?.value || '')}|${String(r?.priority ?? '')}`.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { domainObj, rawRecords };
  }

  private mailgunResultFromPayload(data: any, fallbackId: string): EspProvisioningResult {
    const { domainObj, rawRecords } = this.parseMailgunRecordsPayload(data);
    const records = mailgunRecordsToEsp(rawRecords);
    const state = String(domainObj?.state || domainObj?.status || 'unverified').toLowerCase();
    const validFlags = rawRecords.map((r: any) => String(r?.valid || r?.status || '').toLowerCase());
    const activeFlags = rawRecords.map((r: any) => r?.is_active === true);
    const allActive = rawRecords.length > 0 && validFlags.every((v, i) => v === 'valid' || v === 'verified' || activeFlags[i]);
    const warnings: string[] = [];
    if (records.length === 0) {
      warnings.push('Mailgun did not return DNS records; open the Mailgun domain settings to confirm its DNS records.');
    }
    return {
      espDomainId: domainObj?.id ? String(domainObj.id) : fallbackId,
      records,
      status: state,
      verified: state === 'active' || allActive,
      warnings,
    };
  }

  private async fetchMailgunDomain(
    base: string,
    auth: string,
    domainName: string
  ): Promise<{ ok: boolean; status: number; data: any; message: string }> {
    const tryGet = async (url: string) => {
      const res = await fetch(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(10_000) });
      const data: any = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data, message: data?.message || res.statusText || `HTTP ${res.status}` };
    };
    const v4 = await tryGet(`${this.v4BaseUrlForFromBase(base)}/domains/${encodeURIComponent(domainName)}`);
    if (v4.ok) return v4;
    const v3 = await tryGet(`${base}/domains/${encodeURIComponent(domainName)}`);
    if (v3.ok) return v3;
    // Prefer the v4 error when both fail, except when v3 is a 404 that v4 reported differently.
    return v4.status === 404 ? v3 : v4;
  }

  private v4BaseUrlForFromBase(v3Base: string): string {
    return v3Base.replace(/\/v3$/, '/v4');
  }

  private async ensureResendDomain(apiKey: string, domainName: string): Promise<EspProvisioningResult> {
    const cleanKey = apiKey.trim();
    const auth = `Bearer ${cleanKey}`;
    const listDomains = async (): Promise<any[]> => {
      const res = await fetch('https://api.resend.com/domains', {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(10_000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.message || `Resend rejected the domain list request (${res.status})`;
        throw new Error(`Resend API error (${res.status}): ${msg}`);
      }
      if (Array.isArray(data)) return data;
      return Array.isArray(data?.data) ? data.data : [];
    };

    let domainObj: any = (await listDomains()).find(
      (d: any) => String(d?.name || '').toLowerCase() === domainName.toLowerCase()
    );

    if (!domainObj) {
      const createRes = await fetch('https://api.resend.com/domains', {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: domainName }),
        signal: AbortSignal.timeout(10_000),
      });
      const data: any = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        const msg = data?.message || `Resend domain creation failed (${createRes.status})`;
        if (createRes.status === 409 || /already exists/i.test(msg)) {
          domainObj = (await listDomains()).find(
            (d: any) => String(d?.name || '').toLowerCase() === domainName.toLowerCase()
          );
          if (!domainObj) throw new Error(`Resend domain creation failed (${createRes.status}): ${msg}`);
        } else {
          throw new Error(`Resend domain creation failed (${createRes.status}): ${msg}`);
        }
      } else {
        domainObj = data;
      }
    }

    let detail: any = domainObj;
    if (domainObj?.id) {
      try {
        const getRes = await fetch(`https://api.resend.com/domains/${encodeURIComponent(String(domainObj.id))}`, {
          headers: { Authorization: auth },
          signal: AbortSignal.timeout(10_000),
        });
        if (getRes.ok) {
          const gd: any = await getRes.json().catch(() => ({}));
          detail = { ...domainObj, ...gd };
        }
      } catch {}
    }

    const records = resendRecordsToEsp(detail?.records);
    const status = String(detail?.status || 'not_started');
    return {
      espDomainId: detail?.id ? String(detail.id) : null,
      records,
      status,
      verified: status === 'verified',
      warnings: records.length === 0 ? ['Resend returned no DNS records for this domain yet.'] : [],
    };
  }

  private async ensureMailgunDomain(
    mailgunApiKey: string,
    region: string | null,
    domainName: string
  ): Promise<EspProvisioningResult> {
    const base = this.baseUrlFor(region);
    const auth = this.authHeaderFor(mailgunApiKey);

    let lookup = await this.fetchMailgunDomain(base, auth, domainName);

    if (!lookup.ok && lookup.status === 404) {
      const form = new URLSearchParams({ name: domainName });
      const createRes = await fetch(`${base}/domains`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000),
      });
      const createData: any = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        const msg = createData?.message || `Mailgun domain creation failed (${createRes.status})`;
        if (createRes.status === 400 && /already exists|already in use|duplicate/i.test(msg)) {
          lookup = await this.fetchMailgunDomain(base, auth, domainName);
          if (!lookup.ok) throw new Error(`Mailgun rejected domain lookup (${lookup.status}): ${lookup.message}`);
        } else {
          throw new Error(`Mailgun rejected domain creation (${createRes.status}): ${msg}`);
        }
      } else {
        const refreshed = await this.fetchMailgunDomain(base, auth, domainName);
        lookup = refreshed.ok ? refreshed : { ok: true, status: 200, data: createData, message: 'created' };
      }
    } else if (!lookup.ok) {
      throw new Error(`Mailgun rejected domain lookup (${lookup.status}): ${lookup.message}`);
    }

    let result = this.mailgunResultFromPayload(lookup.data, domainName);
    if (result.records.length === 0) {
      try {
        const verifyRes = await fetch(
          `${this.v4BaseUrlForFromBase(base)}/domains/${encodeURIComponent(domainName)}/verify`,
          {
            method: 'PUT',
            headers: { Authorization: auth },
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (verifyRes.ok) {
          const verifyData: any = await verifyRes.json().catch(() => ({}));
          const verifiedResult = this.mailgunResultFromPayload(verifyData, domainName);
          if (verifiedResult.records.length > 0) result = verifiedResult;
        }
      } catch {}
    }
    return result;
  }

  private async verifyResendDomain(domain: any): Promise<EspProvisioningResult> {
    if (!domain.mailgunApiKeyEncrypted) throw new Error('No Resend API key is stored for this domain.');
    const key = tryDecrypt(domain.mailgunApiKeyEncrypted);
    if (!key) throw new Error('Could not decrypt the stored Resend key (ENCRYPTION_KEY may have changed) — please reconnect this domain.');
    const auth = `Bearer ${key.trim()}`;
    let espDomainId: string | null = domain.espDomainId || null;

    if (!espDomainId) {
      const ensured = await this.ensureResendDomain(key, domain.domainName);
      espDomainId = ensured.espDomainId;
    }
    if (!espDomainId) {
      return { espDomainId: null, records: [], status: 'not_started', verified: false, warnings: ['Resend domain id is missing; reconnect Resend to create it automatically.'] };
    }

    try {
      await fetch(`https://api.resend.com/domains/${encodeURIComponent(espDomainId)}/verify`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {}

    const getRes = await fetch(`https://api.resend.com/domains/${encodeURIComponent(espDomainId)}`, {
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(10_000),
    });
    const data: any = await getRes.json().catch(() => ({}));
    if (!getRes.ok) {
      throw new Error(`Resend domain verification failed (${getRes.status}): ${data?.message || 'Could not read domain status'}`);
    }
    const records = resendRecordsToEsp(data?.records);
    const status = String(data?.status || 'not_started');
    return {
      espDomainId,
      records,
      status,
      verified: status === 'verified',
      warnings: records.length === 0 ? ['Resend returned no DNS records for this domain yet.'] : [],
    };
  }

  private async verifyMailgunDomain(domain: any): Promise<EspProvisioningResult> {
    if (!domain.mailgunApiKeyEncrypted) throw new Error('No Mailgun API key is stored for this domain.');
    const key = tryDecrypt(domain.mailgunApiKeyEncrypted);
    if (!key) throw new Error('Could not decrypt the stored Mailgun key (ENCRYPTION_KEY may have changed) — please reconnect this domain.');
    const base = this.baseUrlFor(domain.mailgunRegion);
    const auth = this.authHeaderFor(key);
    const verifyRes = await fetch(
      `${this.v4BaseUrlForFromBase(base)}/domains/${encodeURIComponent(domain.domainName)}/verify`,
      {
        method: 'PUT',
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (verifyRes.ok) {
      const data: any = await verifyRes.json().catch(() => ({}));
      return this.mailgunResultFromPayload(data, domain.espDomainId || domain.domainName);
    }
    const lookup = await this.fetchMailgunDomain(base, auth, domain.domainName);
    if (!lookup.ok) {
      throw new Error(`Mailgun domain verification failed (${verifyRes.status}): ${lookup.message}`);
    }
    return this.mailgunResultFromPayload(lookup.data, domain.espDomainId || domain.domainName);
  }

  /** Ensures the ESP-side domain exists and returns the DNS records it requires. */
  async getEspProvisioning(domain: any): Promise<EspProvisioningResult> {
    const provider = String(domain?.espProvider || 'mailgun').toLowerCase();
    if (provider === 'resend') {
      if (!domain.mailgunApiKeyEncrypted) throw new Error('No Resend API key is stored for this domain.');
      const key = tryDecrypt(domain.mailgunApiKeyEncrypted);
      if (!key) throw new Error('Could not decrypt the stored Resend key (ENCRYPTION_KEY may have changed) — please reconnect this domain.');
      return this.ensureResendDomain(key, domain.domainName);
    }
    if (provider === 'mailgun') {
      const rawKey = domain.mailgunApiKeyEncrypted
        ? tryDecrypt(domain.mailgunApiKeyEncrypted)
        : process.env.MAILGUN_API_KEY?.trim() || null;
      if (!rawKey) {
        throw new Error(
          domain.mailgunApiKeyEncrypted
            ? 'Could not decrypt the stored Mailgun key (ENCRYPTION_KEY may have changed) — please reconnect this domain.'
            : 'No Mailgun API key is stored for this domain.'
        );
      }
      return this.ensureMailgunDomain(rawKey, domain.mailgunRegion || null, domain.domainName);
    }
    return {
      espDomainId: null,
      records: [],
      status: 'manual',
      verified: false,
      warnings: ['Custom SMTP domains have no ESP domain API; add DKIM records or provide a DKIM selector value to auto-provision.'],
    };
  }

  /** Triggers ESP-side verification and returns the ESP's view of DNS requirements. */
  async verifyEspDomain(domain: any): Promise<EspProvisioningResult> {
    const provider = String(domain?.espProvider || 'mailgun').toLowerCase();
    if (provider === 'resend') return this.verifyResendDomain(domain);
    if (provider === 'mailgun') return this.verifyMailgunDomain(domain);
    return { espDomainId: null, records: [], status: 'manual', verified: false, warnings: [] };
  }

  async connectWithKey(
    userId: string,
    domainName: string,
    mailgunApiKey: string,
    region: string | null,
    testRecipientEmail: string,
    mailgunWebhookKey?: string | null
  ) {
    await planGuardService.assertDomainCapacity(userId);

    const cleanDomain = domainName.toLowerCase().trim();
    const cleanKey = mailgunApiKey.trim();
    const cleanWebhookKey = mailgunWebhookKey?.trim() || '';

    const existing = await prisma.domain.findFirst({ where: { userId, domainName: cleanDomain } });
    if (existing) throw new Error('This domain is already connected to your account');

    const dmarcCheck = await this.checkDmarcPolicy(cleanDomain);

    const domain = await prisma.domain.create({
      data: {
        userId,
        domainName: cleanDomain,
        espProvider: 'mailgun',
        status: 'pending_setup',
        mailgunApiKeyEncrypted: encrypt(cleanKey),
        mailgunWebhookKeyEncrypted: cleanWebhookKey ? encrypt(cleanWebhookKey) : null,
        mailgunRegion: region || null,
        dmarcPolicy: dmarcCheck.policy,
      },
    });

    try {
      const provisioning = await this.getEspProvisioning(domain);
      await prisma.domain.update({
        where: { id: domain.id },
        data: {
          espDomainId: provisioning.espDomainId,
          dnsRecords: JSON.stringify({
            source: 'esp',
            espStatus: provisioning.status,
            warnings: provisioning.warnings,
            records: provisioning.records,
            updatedAt: new Date().toISOString(),
          }),
        },
      });
    } catch (err: any) {
      logger.warn({ err: err?.message, domainId: domain.id }, 'Automatic Mailgun domain setup failed during connect');
    }

    const updated = await this.runSendTest(userId, domain.id, testRecipientEmail);
    return this.sanitize(updated);
  }

  async connectEspDomain(
    userId: string,
    input: {
      domainName: string;
      espProvider: 'resend' | 'smtp';
      apiKey?: string;
      smtpConfig?: { host: string; port: number; secure: boolean; user: string; pass: string };
    }
  ) {
    await planGuardService.assertDomainCapacity(userId);

    const cleanDomain = input.domainName.toLowerCase().trim();
    const existing = await prisma.domain.findFirst({ where: { userId, domainName: cleanDomain } });
    if (existing) throw new Error('This domain is already connected to your account');

    let esp: EspProvisioningResult | null = null;
    let provisioningWarning: string | null = null;

    if (input.espProvider === 'resend') {
      if (!input.apiKey?.trim()) throw new Error('Resend API Key is required');
      const cleanKey = input.apiKey.trim();
      await this.verifyResendKey(cleanKey);
      try {
        esp = await this.ensureResendDomain(cleanKey, cleanDomain);
      } catch (err: any) {
        provisioningWarning = err?.message || 'Automatic Resend domain creation failed';
        logger.warn({ err: err?.message, domainName: cleanDomain }, 'Automatic Resend domain creation failed during connect');
      }
    }

    if (input.espProvider === 'smtp') {
      if (!input.smtpConfig?.host || !input.smtpConfig?.user || !input.smtpConfig?.pass) {
        throw new Error('SMTP host, user, and password are required');
      }
      await this.verifySmtpCredentials(input.smtpConfig);
    }

    const dmarcCheck = await this.checkDmarcPolicy(cleanDomain);

    const domain = await prisma.domain.create({
      data: {
        userId,
        domainName: cleanDomain,
        espProvider: input.espProvider,
        // Domains stay pending_setup until DNS records + ESP verification (or a send test) succeed.
        status: 'pending_setup',
        dmarcPolicy: dmarcCheck.policy,
        mailgunApiKeyEncrypted: input.apiKey?.trim() ? encrypt(input.apiKey.trim()) : null,
        smtpConfigEncrypted: input.smtpConfig ? encrypt(JSON.stringify(input.smtpConfig)) : null,
        espDomainId: esp?.espDomainId || null,
        dnsRecords: esp
          ? JSON.stringify({
              source: 'esp',
              espStatus: esp.status,
              warnings: esp.warnings,
              records: esp.records,
              updatedAt: new Date().toISOString(),
            })
          : null,
      },
    });

    const sanitized = this.sanitize(domain);
    return provisioningWarning ? { ...sanitized, provisioningWarning } : sanitized;
  }

  async runSendTest(userId: string, domainId: string, testRecipientEmail: string) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');
    const isSmtp = String(domain.espProvider || '').toLowerCase() === 'smtp' || (!domain.mailgunApiKeyEncrypted && Boolean(domain.smtpConfigEncrypted));
    if (isSmtp) {
      const rawSmtp = tryDecrypt(domain.smtpConfigEncrypted);
      if (!rawSmtp) throw new Error('SMTP credentials are missing or could not be decrypted — reconnect this mailbox.');
      const creds = JSON.parse(rawSmtp);
      const nodemailer = require('nodemailer');
      const transporter = nodemailer.createTransport({
        host: creds.host,
        port: Number(creds.port) || 587,
        secure: Boolean(creds.secure),
        auth: { user: creds.user, pass: creds.pass },
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 8_000,
      });
      const safeUser = String(creds.user).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
      try {
        await transporter.sendMail({
          from: creds.user,
          to: testRecipientEmail,
          subject: 'MIDAS test email — your mailbox is connected',
          text: `Your mailbox ${creds.user} is connected to MIDAS. This test confirms outgoing mail works.`,
          html: `<p>Your mailbox <strong>${safeUser}</strong> is connected to MIDAS.</p><p>This test confirms outgoing mail works.</p>`,
        });
      } catch (err: any) {
        throw new Error(explainMailError(err, 'send'));
      }
      const updatedSmtpDomain = await prisma.domain.update({
        where: { id: domain.id },
        data: { status: 'active', sendTestPassedAt: new Date() },
      });
      return this.sanitize(updatedSmtpDomain);
    }

    if (!domain.mailgunApiKeyEncrypted) throw new Error('No Mailgun API key is set for this domain');

    const key = tryDecrypt(domain.mailgunApiKeyEncrypted);
    if (!key) throw new Error('Could not decrypt the stored Mailgun key (ENCRYPTION_KEY may have changed) — please reconnect this domain.');

    await this.sendTestEmail(domain.domainName, key, domain.mailgunRegion, testRecipientEmail);

    const receivingTestCode = generateCode();
    const receivingTestAddress = `connectivity@${domain.domainName}`;

    let routeId = domain.routeId ?? undefined;
    try {
      routeId = await this.ensureInboundRoute(domain.id, domain.domainName, key, domain.mailgunRegion);
    } catch (err: any) {
      logger.warn({ err: err.message, domainId: domain.id }, 'Automatic Mailgun inbound route setup failed');
    }

    const updated = await prisma.domain.update({
      where: { id: domainId },
      data: {
        status: 'active',
        sendTestPassedAt: new Date(),
        receivingTestCode,
        receivingTestAddress,
        routeId,
      },
    });
    return this.sanitize(updated);
  }

  async resetReceivingTest(userId: string, domainId: string) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    return this.sanitize(await prisma.domain.update({
      where: { id: domainId },
      data: {
        receivingTestCode: generateCode(),
        receivingTestAddress: `connectivity@${domain.domainName}`,
        receivingConfirmedAt: null,
      },
    }));
  }

  async checkReceivingTest(userId: string, domainId: string) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');
    return {
      confirmed: !!domain.receivingConfirmedAt,
      testAddress: domain.receivingTestAddress,
      testCode: domain.receivingTestCode,
    };
  }

  async getDomains(userId: string) {
    const domains = await prisma.domain.findMany({
      where: { userId },
      include: { senders: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return domains.map((d) => this.sanitize(d));
  }

  async getDomainRaw(domainId: string) {
    return prisma.domain.findUnique({ where: { id: domainId } });
  }

  getMailgunContextForDomain(domain: { mailgunApiKeyEncrypted?: string | null; mailgunRegion?: string | null }): { authHeader: string; baseUrl: string } {
    if (domain.mailgunApiKeyEncrypted) {
      const decrypted = tryDecrypt(domain.mailgunApiKeyEncrypted);
      if (!decrypted) {
        throw new Error('Stored Mailgun key could not be decrypted (ENCRYPTION_KEY mismatch) — reconnect the domain.');
      }
      return { authHeader: this.authHeaderFor(decrypted), baseUrl: this.baseUrlFor(domain.mailgunRegion) };
    }
    const key = process.env.MAILGUN_API_KEY;
    if (!key) throw new Error('No Mailgun API key available for this domain');
    return { authHeader: this.authHeaderFor(key), baseUrl: this.baseUrlFor(domain.mailgunRegion) };
  }

  async deleteDomain(userId: string, domainId: string) {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');
    await prisma.domain.delete({ where: { id: domainId } });
  }
}

export const domainService = new DomainService();