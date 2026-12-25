import crypto from 'crypto';
import dns from 'dns';

export interface DomainOwnershipRecord {
  recordName: string;
  recordValue: string;
}

function cleanDomainName(domainName: string): string {
  return String(domainName || '').trim().toLowerCase().replace(/\.$/, '');
}

/** Deterministic TXT record a domain owner must publish before MIDAS may edit their DNS. */
export function domainOwnershipRecord(domain: { id: string; domainName: string }): DomainOwnershipRecord {
  const domainName = cleanDomainName(domain.domainName);
  const token = crypto
    .createHash('sha256')
    .update(`midas-domain-ownership:${domain.id}:${domainName}`)
    .digest('hex')
    .slice(0, 32);
  return { recordName: `_midas-verify.${domainName}`, recordValue: `midas-verify=${token}` };
}

export function isHostUnderDomain(domainName: string, host: string): boolean {
  const domain = cleanDomainName(domainName);
  const cleanHost = cleanDomainName(host);
  return Boolean(domain && cleanHost) && (cleanHost === domain || cleanHost.endsWith(`.${domain}`));
}

export async function verifyDomainOwnership(
  domain: { id: string; domainName: string }
): Promise<DomainOwnershipRecord & { verified: boolean }> {
  const record = domainOwnershipRecord(domain);
  try {
    const rows = await dns.promises.resolveTxt(record.recordName);
    const verified = rows.some((chunks) => chunks.join('').trim().toLowerCase() === record.recordValue.toLowerCase());
    return { ...record, verified };
  } catch {
    return { ...record, verified: false };
  }
}
