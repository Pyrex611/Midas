import dns from 'dns';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { safePublicFetch } from '../lib/ssrfGuard';
import { planGuardService } from './billing/planGuard.service';
import { isHostUnderDomain, verifyDomainOwnership } from '../lib/domainOwnership';

export interface DnsInspectionReport {
  domainName: string;
  spf: { verified: boolean; record: string | null };
  dkim: { verified: boolean; matchedSelector: string | null; record: string | null };
  mx: { verified: boolean; records: { exchange: string; priority: number }[] };
  dmarc: { verified: boolean; policy: 'none' | 'quarantine' | 'reject' | 'missing'; record: string | null };
  tracking: {
    configuredHostname: string | null;
    verified: boolean;
    cnameTarget: string | null;
  };
  doctor: {
    checks: DnsDoctorCheck[];
    passed: number;
    failed: number;
  };
}

export interface DnsDoctorCheck {
  id: string;
  label: string;
  type: 'TXT' | 'CNAME' | 'MX';
  name: string;
  value: string;
  priority?: number;
  status: 'pass' | 'fail';
  reason: string;
  howToFix: string;
}

const COMMON_DKIM_SELECTORS = [
  'pic',
  'k1',
  'k2',
  'mailo',
  'smtp',
  'mx',
  's1',
  's2',
  'resend',
  'google',
  'selector1',
  'default',
];

export class DnsService {
  getExpectedTrackingTarget(): string {
    if (env.CLOUDFLARE_SAAS_FALLBACK_ORIGIN) {
      return env.CLOUDFLARE_SAAS_FALLBACK_ORIGIN.trim().toLowerCase();
    }
    try {
      return new URL(env.INFRA_BASE_URL || env.APP_URL || 'https://midas-aem.vercel.app').hostname.toLowerCase();
    } catch {
      return 'midas-aem.vercel.app';
    }
  }

  async verifyTrackingEndpointTls(cleanHost: string): Promise<boolean> {
    try {
      const res = await safePublicFetch(`https://${cleanHost}/api/health`, {
        method: 'GET',
        allowRedirects: false,
        timeoutMs: 4_000,
      });
      if (!res.ok) return false;
      const body = await res.json().catch(() => ({}));
      return body?.status === 'ok';
    } catch {
      return false;
    }
  }

  /**
   * Attaches a tracking hostname to the MIDAS edge so TLS + /api/health routing exist:
   * - Cloudflare for SaaS custom hostname (when CLOUDFLARE_API_TOKEN + CLOUDFLARE_ZONE_ID are set)
   * - Vercel project domain (when VERCEL_TOKEN + VERCEL_PROJECT_ID are set)
   * Both are best-effort and idempotent; callers still verify the DNS CNAME and TLS probe.
   */
  async attachTrackingHostname(cleanHost: string): Promise<{
    cloudflareStatus: string | null;
    cloudflareWarning: string | null;
    vercelStatus: string | null;
    vercelWarning: string | null;
    attached: boolean;
  }> {
    let cloudflareStatus: string | null = null;
    let cloudflareWarning: string | null = null;
    let vercelStatus: string | null = null;
    let vercelWarning: string | null = null;

    if (env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ZONE_ID) {
      const cfHeaders = {
        Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
        'Content-Type': 'application/json',
      };
      const zoneBase = `https://api.cloudflare.com/client/v4/zones/${env.CLOUDFLARE_ZONE_ID}/custom_hostnames`;
      try {
        const listRes = await fetch(`${zoneBase}?hostname=${encodeURIComponent(cleanHost)}`, {
          headers: { Authorization: cfHeaders.Authorization },
          signal: AbortSignal.timeout(10_000),
        });
        const listData: any = await listRes.json().catch(() => ({}));
        const existing = Array.isArray(listData?.result)
          ? listData.result.find((h: any) => String(h?.hostname || '').toLowerCase() === cleanHost)
          : null;

        if (existing) {
          cloudflareStatus = existing.status === 'active' ? 'active' : 'pending';
        } else {
          const cfRes = await fetch(zoneBase, {
            method: 'POST',
            headers: cfHeaders,
            body: JSON.stringify({
              hostname: cleanHost,
              ssl: { method: 'http', type: 'dv', settings: { min_tls_version: '1.2' } },
            }),
            signal: AbortSignal.timeout(10_000),
          });
          const cfData: any = await cfRes.json().catch(() => ({}));
          if (cfRes.ok && cfData.success) {
            cloudflareStatus = cfData.result?.status === 'active' ? 'active' : 'pending';
          } else {
            const message = cfData.errors?.[0]?.message || `Cloudflare custom hostname request failed (${cfRes.status})`;
            const duplicate = cfRes.status === 409 || /already exists|duplicate/i.test(message);
            cloudflareStatus = duplicate ? 'pending' : null;
            cloudflareWarning = message;
          }
        }
      } catch (err: any) {
        logger.warn({ err: err?.message, cleanHost }, 'Cloudflare SaaS custom hostname API call failed');
        cloudflareWarning = err?.message || 'Cloudflare custom hostname request failed';
      }
    }

    const vercelToken = env.VERCEL_TOKEN?.trim();
    const vercelProject = env.VERCEL_PROJECT_ID?.trim();
    if (vercelToken && vercelProject) {
      const qs = env.VERCEL_TEAM_ID ? `?teamId=${encodeURIComponent(env.VERCEL_TEAM_ID)}` : '';
      const headers = { Authorization: `Bearer ${vercelToken}`, 'Content-Type': 'application/json' };
      const projectBase = `https://api.vercel.com/v10/projects/${encodeURIComponent(vercelProject)}/domains`;
      try {
        const addRes = await fetch(`${projectBase}${qs}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ name: cleanHost }),
          signal: AbortSignal.timeout(10_000),
        });
        const addData: any = await addRes.json().catch(() => ({}));
        if (addRes.ok) {
          let verified = Boolean(addData?.verified);
          if (!verified) {
            const verifyRes = await fetch(
              `https://api.vercel.com/v9/projects/${encodeURIComponent(vercelProject)}/domains/${encodeURIComponent(cleanHost)}/verify${qs}`,
              { method: 'POST', headers, signal: AbortSignal.timeout(10_000) }
            );
            const verifyData: any = await verifyRes.json().catch(() => ({}));
            if (verifyRes.ok && verifyData?.verified) verified = true;
            else {
              vercelWarning =
                addData?.verification?.[0]?.reason ||
                verifyData?.error?.message ||
                'Vercel attached the hostname, but ownership verification is still pending.';
            }
          }
          vercelStatus = verified ? 'attached' : 'pending_verification';
        } else {
          const message = addData?.error?.message || `Vercel project domain attach failed (${addRes.status})`;
          const code = String(addData?.error?.code || '');
          const alreadyOnProject =
            addRes.status === 409 && !/another|assigned|in use|not allowed/i.test(message) && /already/i.test(message);
          if (alreadyOnProject || code === 'domain_already_exists') {
            vercelStatus = 'attached';
          } else if (/already exists on this project/i.test(message)) {
            vercelStatus = 'attached';
          } else {
            vercelStatus = null;
            vercelWarning = message;
          }
        }
      } catch (err: any) {
        logger.warn({ err: err?.message, cleanHost }, 'Vercel project domain attach failed');
        vercelWarning = err?.message || 'Vercel project domain attach failed';
      }
    }

    return {
      cloudflareStatus,
      cloudflareWarning,
      vercelStatus,
      vercelWarning,
      attached: cloudflareStatus !== null || vercelStatus === 'attached' || vercelStatus === 'pending_verification',
    };
  }

  async inspectDomainDns(userId: string, domainId: string, customDkimSelector?: string): Promise<DnsInspectionReport> {
    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const cleanDomain = domain.domainName.trim().toLowerCase();

    let spfRecord: string | null = null;
    try {
      const txts = await dns.promises.resolveTxt(cleanDomain);
      const flatRecords = txts.map((chunks) => chunks.join(''));
      spfRecord = flatRecords.find((r) => r.toLowerCase().startsWith('v=spf1')) || null;
    } catch {}
    const spfVerified = Boolean(spfRecord);

    let mxRecords: { exchange: string; priority: number }[] = [];
    try {
      mxRecords = await dns.promises.resolveMx(cleanDomain);
    } catch {}
    const mxVerified = mxRecords.length > 0;

    const selectorsToProbe = customDkimSelector
      ? [customDkimSelector.trim(), ...COMMON_DKIM_SELECTORS]
      : COMMON_DKIM_SELECTORS;

    let dkimVerified = false;
    let matchedSelector: string | null = null;
    let dkimRecord: string | null = null;

    for (const selector of selectorsToProbe) {
      try {
        const fqdn = `${selector}._domainkey.${cleanDomain}`;
        const txts = await dns.promises.resolveTxt(fqdn);
        const flat = txts.map((c) => c.join('')).join(' ');
        if (flat.includes('p=') || flat.toLowerCase().includes('v=dkim1')) {
          dkimVerified = true;
          matchedSelector = selector;
          dkimRecord = flat;
          break;
        }
      } catch {
        try {
          const fqdn = `${selector}._domainkey.${cleanDomain}`;
          const cnames = await dns.promises.resolveCname(fqdn);
          if (cnames.length > 0) {
            dkimVerified = true;
            matchedSelector = selector;
            dkimRecord = `CNAME -> ${cnames[0]}`;
            break;
          }
        } catch {}
      }
    }

    let dmarcRecord: string | null = null;
    let dmarcPolicy: 'none' | 'quarantine' | 'reject' | 'missing' = 'missing';
    const checkDmarcHost = async (host: string) => {
      const txts = await dns.promises.resolveTxt(`_dmarc.${host}`);
      const flat = txts.map((c) => c.join('')).join(' ');
      const match = flat.match(/p=(none|quarantine|reject)/i);
      return { flat, policy: match ? (match[1].toLowerCase() as any) : 'none' };
    };

    try {
      const res = await checkDmarcHost(cleanDomain);
      dmarcRecord = res.flat;
      dmarcPolicy = res.policy;
    } catch {
      const parts = cleanDomain.split('.');
      if (parts.length > 2) {
        try {
          const root = parts.slice(-2).join('.');
          const res = await checkDmarcHost(root);
          dmarcRecord = res.flat;
          dmarcPolicy = res.policy;
        } catch {}
      }
    }

    const configuredHostname = domain.trackingDomain || `track.${cleanDomain}`;
    let cnameTarget: string | null = null;
    let trackingVerified = false;
    let tlsVerified = false;
    try {
      const cnames = await dns.promises.resolveCname(configuredHostname);
      if (cnames.length > 0) {
        cnameTarget = cnames[0].toLowerCase();
        const expected = this.getExpectedTrackingTarget();
        trackingVerified =
          cnameTarget === expected ||
          cnameTarget.endsWith('.mailgun.org') ||
          cnameTarget.endsWith('.vercel-dns.com') ||
          cnameTarget.includes('midas');
      }
    } catch {}

    if (domain.trackingDomain && trackingVerified) {
      tlsVerified = await this.verifyTrackingEndpointTls(domain.trackingDomain);
    }

    await prisma.domain.update({
      where: { id: domain.id },
      data: {
        spfStatus: spfVerified,
        dkimStatus: dkimVerified,
        mxStatus: mxVerified,
        dmarcPolicy,
        trackingStatus: trackingVerified,
        ...(domain.trackingDomain && trackingVerified
          ? { trackingHostnameStatus: tlsVerified ? 'active' : 'pending_ssl' }
          : {}),
      },
    });

    const fq = (rawName: string) => {
      const raw = String(rawName || '@').trim().toLowerCase().replace(/\.$/, '');
      if (!raw || raw === '@' || raw === cleanDomain) return cleanDomain;
      if (raw === cleanDomain || raw.endsWith('.' + cleanDomain)) return raw;
      return `${raw}.${cleanDomain}`;
    };
    let storedRecords: Array<{ type: string; name: string; value: string; purpose?: string; priority?: number }> = [];
    try {
      const parsedStored = JSON.parse(domain.dnsRecords || '{}');
      const rows = Array.isArray(parsedStored) ? parsedStored : parsedStored?.records;
      if (Array.isArray(rows)) {
        storedRecords = rows
          .map((r: any) => ({
            type: String(r.type || r.record_type || '').toUpperCase(),
            name: fq(r.name || '@'),
            value: String(r.value || '').trim(),
            purpose: r.purpose ? String(r.purpose).toUpperCase() : undefined,
            priority: r.priority !== undefined && r.priority !== null ? Number(r.priority) : undefined,
          }))
          .filter((r: any) => ['TXT', 'CNAME', 'MX'].includes(r.type) && r.value);
      }
    } catch {}
    const provider = String(domain.espProvider || 'mailgun').toLowerCase();
    const storedBy = (predicate: (r: any) => boolean) => storedRecords.find(predicate);

    const spfStored = storedBy((r) => r.type === 'TXT' && (/^v=spf1/i.test(r.value) || r.purpose === 'SPF'));
    const spfName = spfStored?.name || (provider === 'resend' ? `send.${cleanDomain}` : cleanDomain);
    const spfValue = spfStored?.value || (provider === 'resend' ? 'v=spf1 include:amazonses.com ~all' : provider === 'smtp' ? 'v=spf1 mx ~all' : 'v=spf1 include:mailgun.org ~all');

    const dkimStored = storedBy((r) => r.type === 'TXT' && (r.purpose === 'DKIM' || r.name.includes('._domainkey.') || /p=/i.test(r.value)));
    const dkimSelector = matchedSelector || (dkimStored?.name.match(/^([^.]+)\._domainkey\./) || [])[1] || (provider === 'resend' ? 'resend' : provider === 'smtp' ? 'google' : 'pic');
    const dkimName = dkimStored?.name || `${dkimSelector}._domainkey.${cleanDomain}`;
    const dkimValue = dkimStored?.value || dkimRecord || 'v=DKIM1; k=rsa; p=<public key from your email provider>';

    const dmarcStored = storedBy((r) => r.type === 'TXT' && (r.purpose === 'DMARC' || r.name === `_dmarc.${cleanDomain}` || /^v=dmarc1/i.test(r.value)));
    const dmarcName = `_dmarc.${cleanDomain}`;
    const dmarcValue = dmarcStored?.value || `v=DMARC1; p=none; rua=mailto:dmarc@${cleanDomain}; fo=1`;

    const checks: DnsDoctorCheck[] = [];
    checks.push({
      id: 'spf',
      label: 'SPF record',
      type: 'TXT',
      name: spfName,
      value: spfValue,
      status: spfVerified ? 'pass' : 'fail',
      reason: spfVerified
        ? 'SPF is published. Receiving servers can confirm which servers may send mail for this domain.'
        : 'SPF is missing or does not match. Without it, receiving servers cannot confirm that your mail server may send for this domain, so mail is more likely to land in spam.',
      howToFix: spfVerified
        ? 'No action needed.'
        : 'Add this TXT record at your DNS provider, then run Verify DNS again. If you already have an SPF record, merge this include into it instead of adding a second SPF record.',
    });

    checks.push({
      id: 'dkim',
      label: 'DKIM record',
      type: 'TXT',
      name: dkimName,
      value: dkimValue,
      status: dkimVerified ? 'pass' : 'fail',
      reason: dkimVerified
        ? `DKIM is published (selector "${dkimSelector}"). Receiving servers can verify that messages were signed by you and not altered in transit.`
        : 'No DKIM signature record was found. Without it, receiving servers cannot verify that your messages are authentic, and they are more likely to be filtered.',
      howToFix: dkimVerified
        ? 'No action needed.'
        : dkimStored
          ? 'Add this TXT record at your DNS provider, then run Verify DNS again.'
          : 'Copy the DKIM record from your email provider (for Gmail: Admin console > Apps > Google Workspace > Gmail > Authenticate email), add it at your DNS provider, then run Verify DNS again.',
    });

    checks.push({
      id: 'dmarc',
      label: 'DMARC record',
      type: 'TXT',
      name: dmarcName,
      value: dmarcValue,
      status: dmarcPolicy !== 'missing' || Boolean(dmarcRecord) ? 'pass' : 'fail',
      reason: dmarcPolicy !== 'missing' || dmarcRecord
        ? `DMARC is published with policy "${dmarcPolicy === 'missing' ? 'none' : dmarcPolicy}". It tells receiving servers what to do when mail fails SPF or DKIM.`
        : 'DMARC is missing. Without it, receiving servers have no instructions for mail that fails SPF or DKIM, and major inbox providers are more likely to reject or filter it.',
      howToFix: dmarcPolicy !== 'missing' || dmarcRecord
        ? 'No action needed. When you are ready, move the policy from none to quarantine or reject.'
        : 'Add this TXT record at your DNS provider, then run Verify DNS again.',
    });

    const mxExpected: Array<{ name: string; value: string; priority: number }> = [];
    const storedMx = storedRecords.filter((r) => r.type === 'MX');
    if (storedMx.length > 0) {
      for (const r of storedMx) mxExpected.push({ name: r.name, value: r.value, priority: r.priority ?? 10 });
    } else if (provider === 'mailgun') {
      mxExpected.push({ name: cleanDomain, value: 'mxa.mailgun.org', priority: 10 });
      mxExpected.push({ name: cleanDomain, value: 'mxb.mailgun.org', priority: 10 });
    }
    mxExpected.forEach((mx, idx) => {
      const found = mxRecords.some((r) => String(r.exchange || '').toLowerCase().replace(/\.$/, '') === String(mx.value).toLowerCase().replace(/\.$/, ''));
      checks.push({
        id: `mx-${idx + 1}`,
        label: 'MX record',
        type: 'MX',
        name: mx.name,
        value: mx.value,
        priority: mx.priority,
        status: found ? 'pass' : 'fail',
        reason: found
          ? 'Mail can be delivered to this domain, so replies reach your inbox.'
          : 'This MX record is missing, so replies to this domain may bounce or fail to arrive.',
        howToFix: found ? 'No action needed.' : 'Add this MX record at your DNS provider, then run Verify DNS again.',
      });
    });

    if (domain.trackingDomain) {
      const expectedTracking = this.getExpectedTrackingTarget();
      checks.push({
        id: 'tracking',
        label: 'Tracking redirect record',
        type: 'CNAME',
        name: domain.trackingDomain,
        value: expectedTracking,
        status: trackingVerified ? 'pass' : 'fail',
        reason: trackingVerified
          ? 'The redirect hostname points to MIDAS, so click tracking links work on your own domain.'
          : 'This redirect hostname does not point to MIDAS yet, so tracked links may not open.',
        howToFix: trackingVerified ? 'No action needed.' : 'Add this CNAME record at your DNS provider, then run Verify DNS again.',
      });
    }

    const passedCount = checks.filter((c) => c.status === 'pass').length;

    return {
      domainName: cleanDomain,
      spf: { verified: spfVerified, record: spfRecord },
      dkim: { verified: dkimVerified, matchedSelector, record: dkimRecord },
      mx: { verified: mxVerified, records: mxRecords },
      dmarc: { verified: dmarcPolicy !== 'missing', policy: dmarcPolicy, record: dmarcRecord },
      tracking: {
        configuredHostname: domain.trackingDomain || null,
        verified: trackingVerified,
        cnameTarget,
      },
      doctor: {
        checks,
        passed: passedCount,
        failed: checks.length - passedCount,
      },
    };
  }

  /**
   * Configures a custom branded tracking CNAME (e.g. `track.clientdomain.com`),
   * gated by PlanGuard and only activating `trackingHostnameStatus = 'active'` once
   * Cloudflare SaaS or a live HTTPS TLS probe confirms edge routing works.
   */
  async configureTrackingDomain(userId: string, domainId: string, rawHostname: string) {
    await planGuardService.assertFeatureAccess(userId, 'allowCustomTrackingDomain');

    const domain = await prisma.domain.findFirst({ where: { id: domainId, userId } });
    if (!domain) throw new Error('Domain not found');

    const cleanHost = rawHostname.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!cleanHost || !cleanHost.includes('.')) {
      throw new Error('Provide a valid subdomain hostname, e.g. track.yourdomain.com');
    }
    if (!isHostUnderDomain(domain.domainName, cleanHost)) {
      throw new Error(`Tracking hostname must be ${domain.domainName} or a subdomain of it.`);
    }
    const ownership = await verifyDomainOwnership(domain);
    if (!ownership.verified) {
      throw new Error(
        `Prove you control ${domain.domainName} first: add the TXT record ${ownership.recordName} = ${ownership.recordValue}, then try again.`
      );
    }

    let cfStatus: string = 'pending';
    let cfWarning: string | null = null;

    const attachment = await this.attachTrackingHostname(cleanHost);
    const attachmentWarnings = [attachment.cloudflareWarning, attachment.vercelWarning].filter(Boolean);
    if (attachment.cloudflareStatus === 'active') {
      cfStatus = 'active';
    }
    if (attachmentWarnings.length > 0) cfWarning = attachmentWarnings.join(' ');

    const expectedTarget = this.getExpectedTrackingTarget();
    let cnameResolved = false;
    try {
      const cnames = await dns.promises.resolveCname(cleanHost);
      if (
        cnames.some(
          (c) =>
            c.toLowerCase().includes(expectedTarget) ||
            c.toLowerCase().includes('vercel') ||
            c.toLowerCase().includes('midas')
        )
      ) {
        cnameResolved = true;
      }
    } catch {}

    if (cnameResolved && cfStatus !== 'active') {
      const tlsHealthy = await this.verifyTrackingEndpointTls(cleanHost);
      if (tlsHealthy) {
        cfStatus = 'active';
      } else {
        cfStatus = 'pending_ssl';
        cfWarning =
          cfWarning ||
          `CNAME resolves, but HTTPS routing on https://${cleanHost}/api/health is not yet live (attach this hostname in Vercel Domains or Cloudflare SaaS). Keeping default tracking URL active until TLS is ready.`;
      }
    }

    await prisma.domain.update({
      where: { id: domain.id },
      data: {
        trackingDomain: cleanHost,
        trackingHostnameStatus: cfStatus,
        trackingStatus: cnameResolved,
      },
    });

    return {
      trackingDomain: cleanHost,
      expectedCnameTarget: expectedTarget,
      status: cfStatus,
      cnameVerified: cnameResolved,
      warning: cfWarning,
    };
  }
}

export const dnsService = new DnsService();