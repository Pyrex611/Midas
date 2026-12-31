import { leadIntakeService, IntakeSkippedEmails, IntakeSummary, isRoleAddress } from './leadIntake.service';

export interface PyroImportPayload {
  source?: string;
  exportId?: string;
  sentAt?: string;
  campaignId?: string | null;
  roleAddressMode?: 'skip' | 'allow';
  leads?: any[];
  rows?: Array<Record<string, any>>;
  mapping?: any;
  filename?: string;
}

export interface PyroMappedRow {
  email: string;
  name: string;
  company: string;
  position: string;
  customAttributes: Record<string, any>;
}

export interface PyroMappingOutcome {
  rows: PyroMappedRow[];
  skipped: {
    leadsWithoutContact: number;
    noEmail: number;
    invalidEmail: number;
    roleAddresses: number;
    duplicateInPayload: number;
  };
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function extractContactEmail(contact: any): string {
  return cleanEmail(contact?.email || contact?.direct_email || contact?.directEmail || contact?.work_email || contact?.workEmail || '');
}

function extractContactName(contact: any): string {
  const direct = contact?.name || contact?.full_name || contact?.fullName || contact?.fullNameLower;
  if (direct) return String(direct).trim();
  const first = contact?.first_name || contact?.firstName || '';
  const last = contact?.last_name || contact?.lastName || '';
  return `${first} ${last}`.trim();
}

function extractContactPosition(contact: any): string {
  return String(contact?.title || contact?.position || contact?.role || contact?.job_title || contact?.jobTitle || '').trim();
}

export function mapPyroExport(payload: PyroImportPayload): PyroMappingOutcome {
  const mode = payload.roleAddressMode === 'allow' ? 'allow' : 'skip';
  const skipped = { leadsWithoutContact: 0, noEmail: 0, invalidEmail: 0, roleAddresses: 0, duplicateInPayload: 0 };
  const rows: PyroMappedRow[] = [];
  const seen = new Set<string>();

  const leads = Array.isArray(payload.leads) ? payload.leads : [];
  for (const lead of leads) {
    if (!lead || typeof lead !== 'object') {
      skipped.leadsWithoutContact++;
      continue;
    }
    const contacts: any[] = [];
    const collect = (c: any) => {
      if (c && typeof c === 'object') contacts.push(c);
    };
    if (Array.isArray(lead.personnel)) lead.personnel.forEach(collect);
    if (Array.isArray(lead.contacts)) lead.contacts.forEach(collect);
    if (Array.isArray(lead.people)) lead.people.forEach(collect);
    collect(lead.decisionMaker);
    collect(lead.decision_maker);
    collect(lead.decision_maker_info);
    if (contacts.length === 0 && lead.email) {
      contacts.push({ email: lead.email, name: lead.contact_name || lead.contactName || '', title: lead.position || lead.title || '' });
    }
    if (contacts.length === 0) {
      skipped.leadsWithoutContact++;
      continue;
    }

    const company = String(lead.name || lead.clinic || lead.company || lead.clinic_name || '').trim();
    const leadId = lead.id ?? lead.lead_id ?? null;
    let addedForLead = 0;
    for (const contact of contacts) {
      const email = extractContactEmail(contact);
      if (!email) {
        skipped.noEmail++;
        continue;
      }
      if (!EMAIL_SHAPE.test(email) || /[\r\n]/.test(email)) {
        skipped.invalidEmail++;
        continue;
      }
      if (isRoleAddress(email) && mode !== 'allow') {
        skipped.roleAddresses++;
        continue;
      }
      if (seen.has(email)) {
        skipped.duplicateInPayload++;
        continue;
      }
      seen.add(email);
      const name = extractContactName(contact);
      const position = extractContactPosition(contact);
      const personnelId = contact.id ?? contact.personnel_id ?? contact.personnelId ?? null;
      rows.push({
        email,
        name,
        company,
        position,
        customAttributes: {
          source: 'pyro',
          externalId: leadId,
          pyro: {
            leadId,
            personnelId,
            exportId: payload.exportId ?? null,
            exportSource: payload.source || 'pyro',
            score: lead.score ?? null,
            niche: lead.niche ?? null,
            domain: lead.domain || lead.website || null,
            phone: contact.phone || contact.phone_e164 || lead.phone_e164 || lead.phone || null,
            city: lead.city ?? null,
            state: lead.state ?? null,
            title: position || null,
          },
        },
      });
      addedForLead++;
    }
    if (addedForLead === 0 && contacts.every((c) => !extractContactEmail(c))) skipped.leadsWithoutContact++;
  }
  return { rows, skipped };
}

export interface PyroImportResult {
  source: 'pyro';
  exportId: string | null;
  received: number;
  imported: number;
  importedEmails: string[];
  campaignId: string | null;
  jobId: string | null;
  summary: IntakeSummary | null;
  skipped: {
    leadsWithoutContact: number;
    noEmail: number;
    invalidEmail: number;
    roleAddresses: number;
    duplicateInPayload: number;
    blockedEmails: string[];
    duplicateInFileEmails: string[];
    roleAddressEmails: string[];
    alreadyInWorkspaceEmails: string[];
    invalidRows: number;
  };
}

export async function importPyroExport(userId: string, payload: PyroImportPayload): Promise<PyroImportResult> {
  const mode = payload.roleAddressMode === 'allow' ? 'allow' : 'skip';
  const usingPrebuiltRows = Array.isArray(payload.rows) && payload.rows.length > 0 && !Array.isArray(payload.leads);
  if (usingPrebuiltRows) {
    const intake = await leadIntakeService.import(userId, {
      rows: payload.rows,
      mapping: payload.mapping || null,
      campaignId: payload.campaignId || null,
      roleAddressMode: mode,
      filename: payload.filename || `pyro-export-${payload.exportId || Date.now()}.json`,
    });
    return {
      source: 'pyro',
      exportId: payload.exportId ? String(payload.exportId) : null,
      received: payload.rows!.length,
      imported: intake.imported,
      importedEmails: intake.importedEmails,
      campaignId: intake.campaignId,
      jobId: intake.jobId,
      summary: intake.summary,
      skipped: {
        leadsWithoutContact: 0,
        noEmail: 0,
        invalidEmail: 0,
        roleAddresses: 0,
        duplicateInPayload: 0,
        blockedEmails: intake.skipped.blockedEmails,
        duplicateInFileEmails: intake.skipped.duplicateInFileEmails,
        roleAddressEmails: intake.skipped.roleAddressEmails,
        alreadyInWorkspaceEmails: intake.skipped.alreadyInWorkspaceEmails,
        invalidRows: intake.skipped.invalidRows,
      },
    };
  }
  const { rows, skipped } = mapPyroExport({ ...payload, roleAddressMode: mode });
  const base: PyroImportResult = {
    source: 'pyro',
    exportId: payload.exportId ? String(payload.exportId) : null,
    received: Array.isArray(payload.leads) ? payload.leads.length : 0,
    imported: 0,
    importedEmails: [],
    campaignId: payload.campaignId || null,
    jobId: null,
    summary: null,
    skipped: {
      ...skipped,
      blockedEmails: [],
      duplicateInFileEmails: [],
      roleAddressEmails: [],
      alreadyInWorkspaceEmails: [],
      invalidRows: 0,
    },
  };
  if (rows.length === 0) return base;

  const intake = await leadIntakeService.import(userId, {
    rows,
    mapping: { email: 'email', nameMode: 'single', nameCol: 'name', companyCol: 'company', positionCol: 'position' },
    campaignId: payload.campaignId || null,
    roleAddressMode: mode,
    filename: `pyro-export-${payload.exportId || Date.now()}.json`,
  });
  const intakeSkipped: IntakeSkippedEmails = {
    blockedEmails: intake.skipped.blockedEmails,
    duplicateInFileEmails: intake.skipped.duplicateInFileEmails,
    roleAddressEmails: intake.skipped.roleAddressEmails,
  };
  return {
    ...base,
    imported: intake.imported,
    importedEmails: intake.importedEmails,
    campaignId: intake.campaignId,
    jobId: intake.jobId,
    summary: intake.summary,
    skipped: {
      ...base.skipped,
      blockedEmails: intakeSkipped.blockedEmails,
      duplicateInFileEmails: intakeSkipped.duplicateInFileEmails,
      roleAddressEmails: intakeSkipped.roleAddressEmails,
      alreadyInWorkspaceEmails: intake.skipped.alreadyInWorkspaceEmails,
      invalidRows: intake.skipped.invalidRows,
    },
  };
}
