import dns from 'dns';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import prisma from '../lib/prisma';
import { isEmailBlocked } from '../lib/blocklist';
import { cleanPersonName } from '../lib/nameClean';
import { leadQueueService } from './leadQueue.service';
import { planGuardService } from './billing/planGuard.service';
import { reconcileCampaignQueue } from './queueReconciliation.service';
import { trackEvent } from '../lib/track';

export interface IntakeMapping {
  email: string;
  nameMode?: 'single' | 'split';
  nameCol?: string;
  firstNameCol?: string;
  lastNameCol?: string;
  companyCol?: string;
  positionCol?: string;
}

export interface IntakeInput {
  buffer?: Buffer;
  filename?: string;
  csvText?: string;
  rows?: Array<Record<string, any>>;
  mapping?: IntakeMapping | null;
  campaignId?: string | null;
  roleAddressMode?: 'skip' | 'allow';
}

export interface IntakeRowPreview {
  email: string;
  name: string;
  company: string | null;
  position: string | null;
  roleAddress: boolean;
  hasMailServer: boolean;
}

export interface IntakeSummary {
  totalRows: number;
  validRows: number;
  importableRows: number;
  invalidRows: number;
  duplicatesInFile: number;
  alreadyInWorkspace: number;
  blocked: number;
  roleAddresses: number;
  noMailServer: number;
  namesCleaned: number;
}

export interface LeadIntakePreview {
  sourceName: string;
  columns: string[];
  mapping: IntakeMapping;
  summary: IntakeSummary;
  rows: IntakeRowPreview[];
  roleAddressSamples: Array<{ email: string; name: string }>;
  mailServers: {
    checked: number;
    withMx: number;
    withoutMx: number;
    domains: Array<{ domain: string; hasMx: boolean }>;
  };
}

const ROLE_PREFIX = /^(info|sales|support|admin|administrator|hello|contact|contacts|team|office|billing|hr|jobs|careers|marketing|press|help|enquiries|inquiries|noreply|no-reply|donotreply|postmaster|webmaster|abuse|security|legal|accounts|finance|partnerships|partners)@/i;
const MAX_ROWS = 2000;
const MAX_CSV_CHARS = 2 * 1024 * 1024;

export function isRoleAddress(email: string): boolean {
  return ROLE_PREFIX.test(String(email || '').trim().toLowerCase());
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('DNS lookup timed out')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function checkMailServers(emails: string[]): Promise<LeadIntakePreview['mailServers']> {
  const domains = Array.from(new Set(emails.map((e) => String(e || '').split('@')[1]?.toLowerCase().trim()).filter(Boolean)));
  const results: Array<{ domain: string; hasMx: boolean }> = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < domains.length) {
      const domain = domains[cursor++];
      let hasMx = false;
      try {
        const mx = await withTimeout(dns.promises.resolveMx(domain), 2500);
        hasMx = Array.isArray(mx) && mx.length > 0;
      } catch {
        hasMx = false;
      }
      results.push({ domain, hasMx });
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, Math.max(1, domains.length)) }, () => worker()));
  results.sort((a, b) => a.domain.localeCompare(b.domain));
  const withMx = results.filter((r) => r.hasMx).length;
  return {
    checked: results.length,
    withMx,
    withoutMx: results.length - withMx,
    domains: results,
  };
}

export function suggestIntakeMapping(headers: string[]): IntakeMapping {
  const emailMatch =
    headers.find((h) => /^(work[\s_-]?email|corporate[\s_-]?email|business[\s_-]?email|primary[\s_-]?email|email[\s_-]?address|email)$/i.test(h)) ||
    headers.find((h) => /email/i.test(h)) ||
    '';
  const firstMatch = headers.find((h) => /^(first[\s_-]?name|first|fname|given[\s_-]?name)$/i.test(h)) || '';
  const lastMatch = headers.find((h) => /^(last[\s_-]?name|last|lname|surname|family[\s_-]?name)$/i.test(h)) || '';
  const fullMatch = headers.find((h) => /^(full[\s_-]?name|contact[\s_-]?name|lead[\s_-]?name|prospect[\s_-]?name|name)$/i.test(h) && !/company/i.test(h)) || '';
  const companyMatch =
    headers.find((h) => /^(company_?name|company|organization|account_?name|account|employer|firm)$/i.test(h)) ||
    headers.find((h) => /company|org/i.test(h)) ||
    '';
  const positionMatch =
    headers.find((h) => /^(job[\s_-]?title|title|position|role|designation|headline)$/i.test(h)) ||
    headers.find((h) => /title|position/i.test(h)) ||
    '';
  return {
    email: emailMatch,
    nameMode: firstMatch && lastMatch ? 'split' : 'single',
    nameCol: fullMatch || headers.find((h) => /name/i.test(h)) || '',
    firstNameCol: firstMatch,
    lastNameCol: lastMatch,
    companyCol: companyMatch,
    positionCol: positionMatch,
  };
}

function extractHeaders(rows: Array<Record<string, any>>): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row || {})) {
      const clean = key.replace(/^\uFEFF/, '').trim();
      if (clean) seen.add(clean);
    }
  }
  return Array.from(seen);
}

async function extractRows(input: IntakeInput): Promise<{ rows: Array<Record<string, any>>; columns: string[]; sourceName: string }> {
  let rows: Array<Record<string, any>> = [];
  const sourceName = input.filename || 'pasted-list.csv';

  if (Array.isArray(input.rows)) {
    rows = input.rows.filter((r) => r && typeof r === 'object');
  } else if (input.buffer) {
    const filename = String(input.filename || 'upload.csv').toLowerCase();
    if (filename.endsWith('.xlsx') || filename.endsWith('.xls')) {
      const workbook = XLSX.read(input.buffer, { type: 'buffer' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(sheet, { defval: '' }) as Array<Record<string, any>>;
    } else {
      const parsed = Papa.parse(input.buffer.toString('utf8'), { header: true, skipEmptyLines: true });
      rows = parsed.data as Array<Record<string, any>>;
    }
  } else if (typeof input.csvText === 'string') {
    if (input.csvText.length > MAX_CSV_CHARS) throw new Error('The pasted list is too large. Keep it under 2 MB or upload a file instead.');
    const parsed = Papa.parse(input.csvText.trim(), { header: true, skipEmptyLines: true });
    if (!parsed.meta.fields || parsed.meta.fields.length === 0) {
      throw new Error('No column headings were found. Include a first row such as email,name,company.');
    }
    rows = parsed.data as Array<Record<string, any>>;
  }

  const columns = extractHeaders(rows);
  if (rows.length === 0) throw new Error('No rows were found in this list.');
  if (rows.length > MAX_ROWS) throw new Error(`This list has ${rows.length} rows. The review step handles up to ${MAX_ROWS} rows at a time — split the file and import in batches.`);
  return { rows, columns, sourceName };
}

function normalizeMapping(mapping: IntakeMapping | null | undefined, columns: string[]): IntakeMapping {
  const suggested = suggestIntakeMapping(columns);
  const merged: IntakeMapping = {
    ...suggested,
    ...(mapping || {}),
  };
  if (!merged.email) merged.email = suggested.email;
  return merged;
}

function extractRawName(row: Record<string, any>, mapping: IntakeMapping): string {
  const read = (key?: string) => (key ? String(row[key] ?? '').trim() : '');
  if (mapping.nameMode === 'split' && (mapping.firstNameCol || mapping.lastNameCol)) {
    return `${read(mapping.firstNameCol)} ${read(mapping.lastNameCol)}`.trim();
  }
  if (mapping.nameCol) return read(mapping.nameCol);
  const key = Object.keys(row).find((k) => /^(full_?name|contact_?name|lead_?name|prospect_?name|name)$/i.test(k) && !/company|domain/i.test(k));
  return key ? read(key) : '';
}

export interface IntakeSkippedEmails {
  blockedEmails: string[];
  duplicateInFileEmails: string[];
  roleAddressEmails: string[];
}

interface PreparedRows {
  columns: string[];
  mapping: IntakeMapping;
  summary: Omit<IntakeSummary, 'alreadyInWorkspace'>;
  validRows: Array<{ name: string; email: string; company: string | null; position: string | null; roleAddress: boolean; rawName: string; customAttributes?: Record<string, any> }>;
  roleAddressSamples: Array<{ email: string; name: string }>;
  emails: string[];
  blockedEmails: string[];
  duplicateInFileEmails: string[];
  skippedRoleEmails: string[];
}

const PASSTHROUGH_KEYS = ['source', 'externalId', 'external_id', 'pyro_lead_id', 'pyro_personnel_id', 'domain', 'phone', 'phone_e164', 'city', 'state', 'score', 'niche', 'website'];

function extractPassthroughAttributes(row: Record<string, any>): Record<string, any> | undefined {
  let out: Record<string, any> | undefined;
  const existing = row && typeof row.customAttributes === 'object' && row.customAttributes && !Array.isArray(row.customAttributes) ? row.customAttributes : null;
  if (existing) out = { ...existing };
  const pyro: Record<string, any> = {};
  const sourceRow = row && typeof row.pyro === 'object' && row.pyro && !Array.isArray(row.pyro) ? row.pyro : null;
  for (const key of PASSTHROUGH_KEYS) {
    const value = row?.[key];
    if (value !== undefined && value !== null && value !== '') {
      if (key === 'pyro_lead_id') pyro.leadId = value;
      else if (key === 'pyro_personnel_id') pyro.personnelId = value;
      else if (key === 'phone_e164') pyro.phone = value;
      else if (key === 'externalId' || key === 'external_id') {
        out = out || {};
        if (out.externalId === undefined) out.externalId = value;
      } else if (key === 'source') {
        out = out || {};
        if (out.source === undefined) out.source = value;
      } else {
        pyro[key] = value;
      }
    }
  }
  if (sourceRow) Object.assign(pyro, sourceRow);
  if (Object.keys(pyro).length > 0) {
    out = out || {};
    out.pyro = { ...(out.pyro && typeof out.pyro === 'object' ? out.pyro : {}), ...pyro };
  }
  return out && Object.keys(out).length > 0 ? out : undefined;
}

function prepareRows(rows: Array<Record<string, any>>, columns: string[], mappingInput: IntakeMapping | null | undefined, blocklist: Array<{ pattern: string; scope?: string | null }>, roleAddressMode: 'skip' | 'allow' = 'allow'): PreparedRows {
  const mapping = normalizeMapping(mappingInput, columns);
  if (!mapping.email) {
    throw new Error('Choose which column holds the email address before checking this list.');
  }
  const seen = new Set<string>();
  const validRows: PreparedRows['validRows'] = [];
  const roleAddressSamples: Array<{ email: string; name: string }> = [];
  const blockedEmails: string[] = [];
  const duplicateInFileEmails: string[] = [];
  const skippedRoleEmails: string[] = [];
  let invalidRows = 0;
  let duplicatesInFile = 0;
  let blocked = 0;
  let roleAddresses = 0;
  let namesCleaned = 0;

  for (const row of rows) {
    const parsed = leadQueueService.parseRowWithMapping(row, mapping);
    if (!parsed) {
      invalidRows++;
      continue;
    }
    if (isEmailBlocked(parsed.email, blocklist, 'cold_outreach')) {
      blocked++;
      blockedEmails.push(parsed.email);
      continue;
    }
    if (seen.has(parsed.email)) {
      duplicatesInFile++;
      duplicateInFileEmails.push(parsed.email);
      continue;
    }
    seen.add(parsed.email);
    const rawName = extractRawName(row, mapping);
    if (cleanPersonName(rawName) && cleanPersonName(rawName) !== rawName.trim()) namesCleaned++;
    const roleAddress = isRoleAddress(parsed.email);
    if (roleAddress) {
      roleAddresses++;
      if (roleAddressSamples.length < 8) roleAddressSamples.push({ email: parsed.email, name: parsed.name });
      if (roleAddressMode === 'skip') {
        skippedRoleEmails.push(parsed.email);
        continue;
      }
    }
    const customAttributes = extractPassthroughAttributes(row);
    validRows.push({ ...parsed, roleAddress, rawName, ...(customAttributes ? { customAttributes } : {}) });
  }

  return {
    columns,
    mapping,
    validRows,
    roleAddressSamples,
    emails: validRows.map((r) => r.email),
    blockedEmails,
    duplicateInFileEmails,
    skippedRoleEmails,
    summary: {
      totalRows: rows.length,
      validRows: validRows.length,
      importableRows: validRows.length,
      invalidRows,
      duplicatesInFile,
      blocked,
      roleAddresses,
      noMailServer: 0,
      namesCleaned,
    },
  };
}

async function findExistingEmails(userId: string, emails: string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  for (let i = 0; i < emails.length; i += 500) {
    const chunk = emails.slice(i, i + 500);
    const found = await prisma.lead.findMany({
      where: { userId, email: { in: chunk } },
      select: { email: true },
    });
    for (const row of found) existing.add(row.email);
  }
  return existing;
}

export class LeadIntakeService {
  async preview(userId: string, input: IntakeInput): Promise<LeadIntakePreview> {
    if (input.campaignId) {
      const campaign = await prisma.campaign.findFirst({ where: { id: input.campaignId, userId }, select: { id: true } });
      if (!campaign) throw new Error('Target campaign not found on your account');
    }
    const { rows, columns, sourceName } = await extractRows(input);
    const blocklist = await prisma.blocklist.findMany({ where: { userId } });
    const prepared = prepareRows(rows, columns, input.mapping, blocklist, input.roleAddressMode === 'skip' ? 'skip' : 'allow');
    if (prepared.validRows.length === 0) {
      throw new Error('No usable email addresses were found in this list. Check that the email column is right, then try again.');
    }
    const existing = await findExistingEmails(userId, prepared.emails);
    const alreadyInWorkspace = prepared.validRows.filter((r) => existing.has(r.email)).length;
    const importable = prepared.validRows.filter((r) => !existing.has(r.email));
    const mailServers = await checkMailServers(importable.map((r) => r.email));
    const noMxDomains = new Set(mailServers.domains.filter((d) => !d.hasMx).map((d) => d.domain));
    const mailServerKnown = new Set(mailServers.domains.map((d) => d.domain));
    const noMailServer = importable.filter((r) => {
      const domain = r.email.split('@')[1];
      return mailServerKnown.has(domain) && noMxDomains.has(domain);
    }).length;

    const previewRowSet = new Set(importable.slice(0, 50).map((r) => r.email));
    return {
      sourceName,
      columns,
      mapping: prepared.mapping,
      summary: {
        ...prepared.summary,
        importableRows: importable.length,
        alreadyInWorkspace,
        noMailServer,
      },
      rows: prepared.validRows
        .filter((r) => previewRowSet.has(r.email))
        .map((r) => ({
          email: r.email,
          name: r.name,
          company: r.company,
          position: r.position,
          roleAddress: r.roleAddress,
          hasMailServer: !noMxDomains.has(r.email.split('@')[1] || ''),
        })),
      roleAddressSamples: prepared.roleAddressSamples,
      mailServers,
    };
  }

  async import(userId: string, input: IntakeInput): Promise<{ summary: IntakeSummary; imported: number; importedEmails: string[]; skipped: IntakeSkippedEmails & { alreadyInWorkspaceEmails: string[]; invalidRows: number }; jobId: string; campaignId: string | null }> {
    const campaignId = input.campaignId || null;
    if (campaignId) {
      const campaign = await prisma.campaign.findFirst({ where: { id: campaignId, userId }, select: { id: true } });
      if (!campaign) throw new Error('Target campaign not found on your account');
    }
    const { rows, columns, sourceName } = await extractRows(input);
    const blocklist = await prisma.blocklist.findMany({ where: { userId } });
    const prepared = prepareRows(rows, columns, input.mapping, blocklist, input.roleAddressMode === 'skip' ? 'skip' : 'allow');
    const existing = await findExistingEmails(userId, prepared.emails);
    const toImport = prepared.validRows.filter((r) => !existing.has(r.email));
    const mailServers = await checkMailServers(toImport.map((r) => r.email));
    const noMxDomains = new Set(mailServers.domains.filter((d) => !d.hasMx).map((d) => d.domain));
    const mailServerKnown = new Set(mailServers.domains.map((d) => d.domain));
    const noMailServer = toImport.filter((r) => {
      const domain = r.email.split('@')[1];
      return mailServerKnown.has(domain) && noMxDomains.has(domain);
    }).length;

    if (toImport.length > 0) {
      await planGuardService.assertLeadCapacity(userId, toImport.length);
    }

    let inserted = 0;
    for (let i = 0; i < toImport.length; i += 500) {
      const chunk = toImport.slice(i, i + 500).map((r) => ({
        userId,
        email: r.email,
        name: r.name,
        company: r.company,
        position: r.position,
        campaignId,
        outreachStatus: campaignId ? 'PENDING' : null,
        verificationStatus: 'UNVERIFIED',
        ...(r.customAttributes ? { customAttributes: r.customAttributes as any } : {}),
      }));
      const result = await prisma.lead.createMany({ data: chunk, skipDuplicates: true });
      inserted += result.count;
    }

    const existingCount = prepared.validRows.length - toImport.length;
    const summary: IntakeSummary = {
      ...prepared.summary,
      importableRows: inserted,
      alreadyInWorkspace: existingCount + (toImport.length - inserted),
      noMailServer,
    };

    const job = await prisma.uploadJob.create({
      data: {
        userId,
        filename: sourceName,
        blobUrl: 'intake://reviewed-list',
        status: 'COMPLETED',
        totalRows: summary.totalRows,
        validLeads: inserted,
        invalidLeads: summary.invalidRows,
        blockedLeads: summary.blocked,
        duplicates: summary.duplicatesInFile + summary.alreadyInWorkspace,
        campaignId,
        columnMapping: JSON.stringify(prepared.mapping),
      },
    });

    if (inserted > 0) {
      void trackEvent({ userId, event: 'leads_added', source: 'lead_intake', properties: { insertedCount: inserted, jobId: job.id, roleAddresses: summary.roleAddresses } });
    }
    if (campaignId && inserted > 0) {
      Promise.resolve(reconcileCampaignQueue(campaignId, userId)).catch(() => {});
    }

    const alreadyInWorkspaceEmails = prepared.validRows.filter((r) => existing.has(r.email)).map((r) => r.email);
    return {
      summary,
      imported: inserted,
      importedEmails: toImport.map((r) => r.email),
      skipped: {
        blockedEmails: prepared.blockedEmails,
        duplicateInFileEmails: prepared.duplicateInFileEmails,
        roleAddressEmails: prepared.skippedRoleEmails,
        alreadyInWorkspaceEmails,
        invalidRows: summary.invalidRows,
      },
      jobId: job.id,
      campaignId,
    };
  }
}

export const leadIntakeService = new LeadIntakeService();
