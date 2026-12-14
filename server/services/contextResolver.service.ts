import { cleanPersonName, greetingFirstName } from '../lib/nameClean';
import prisma from '../lib/prisma';

export type RichnessTier = 'RICH' | 'STANDARD' | 'MINIMAL';

export interface NormalizedProspectContext {
  identity: {
    fullName: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string | null;
    company: string | null;
    timezone: string | null;
    location: string | null;
  };
  enrichment: {
    summary: string | null;
    industry: string | null;
    painPoints: string[];
    personalizationHook: string | null;
    recentAchievement: string | null;
  };
  signals: {
    latestEvent: string | null;
    source: string | null;
    summary: string | null;
    attributes: Record<string, string | number | boolean>;
  };
  custom: Record<string, any>;
  sender: {
    name: string;
    companyName: string | null;
  };
  richnessTier: RichnessTier;
}

export interface CampaignCoverageReport {
  totalLeads: number;
  richCount: number;
  standardCount: number;
  minimalCount: number;
  hasNamePct: number;
  hasCompanyPct: number;
  hasRolePct: number;
  hasEnrichmentPct: number;
  hasSignalPct: number;
  availableKeys: string[];
}

function cleanStr(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const t = val.trim();
  if (!t || /^(n\/a|none|null|undefined|-|unknown)$/i.test(t)) return null;
  return t;
}

function pickFirstString(sources: Array<Record<string, any> | null | undefined>, keys: string[]): string | null {
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const key of keys) {
      const val = cleanStr(src[key]);
      if (val) return val;
    }
  }
  return null;
}

function flattenPrimitiveAttributes(
  sources: Array<Record<string, any> | null | undefined>
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        out[k] = v;
      }
    }
  }
  return out;
}

export class ContextResolverService {
  public resolve(input: {
    lead?: any;
    recipient?: any;
    eventProperties?: Record<string, any> | null;
    eventName?: string | null;
    senderName?: string | null;
    companyName?: string | null;
  }): NormalizedProspectContext {
    const lead = input.lead || {};
    const rec = input.recipient || {};

    const enriched =
      lead.enrichedData && typeof lead.enrichedData === 'object' && !Array.isArray(lead.enrichedData)
        ? (lead.enrichedData as Record<string, any>)
        : {};
    const signalData =
      lead.signalData && typeof lead.signalData === 'object' && !Array.isArray(lead.signalData)
        ? (lead.signalData as Record<string, any>)
        : {};
    const customAttrs =
      lead.customAttributes && typeof lead.customAttributes === 'object' && !Array.isArray(lead.customAttributes)
        ? (lead.customAttributes as Record<string, any>)
        : {};
    const recMeta =
      rec.metadata && typeof rec.metadata === 'object' && !Array.isArray(rec.metadata)
        ? (rec.metadata as Record<string, any>)
        : {};
    const eventProps =
      input.eventProperties && typeof input.eventProperties === 'object' && !Array.isArray(input.eventProperties)
        ? input.eventProperties
        : {};

    const allMetaSources = [eventProps, signalData, customAttrs, recMeta, enriched];

    const email = cleanStr(lead.email || rec.email || eventProps.email) || '';
    const fullName = cleanPersonName(
      cleanStr(lead.name || rec.name) ||
      pickFirstString(allMetaSources, ['fullName', 'full_name', 'name'])
    );

    const explicitFirst = pickFirstString(allMetaSources, ['firstName', 'first_name', 'fname']);
    const explicitLast = pickFirstString(allMetaSources, ['lastName', 'last_name', 'lname']);

    const firstName =
      cleanPersonName(explicitFirst) ||
      greetingFirstName(fullName);
    const lastName =
      cleanPersonName(explicitLast) ||
      (fullName && fullName.includes(' ') ? fullName.split(/\s+/).filter((p) => !/^(?:dr|mr|mrs|ms|miss|prof)\.?$/i.test(p)).slice(1).join(' ') || null : null);

    const company =
      cleanStr(lead.company) ||
      pickFirstString(allMetaSources, ['company', 'companyName', 'company_name', 'organization', 'account']);

    const role =
      cleanStr(lead.position) ||
      pickFirstString(allMetaSources, ['position', 'jobTitle', 'job_title', 'title', 'role']);

    const timezone = cleanStr(lead.timezone) || pickFirstString(allMetaSources, ['timezone']);
    const location = pickFirstString(allMetaSources, ['location', 'city', 'country']);

    const summary = cleanStr(enriched.companySummary || enriched.summary);
    const industry = cleanStr(enriched.industry);
    const painPoints = Array.isArray(enriched.likelyPainPoints)
      ? enriched.likelyPainPoints.map(String).filter(Boolean)
      : [];
    const personalizationHook = cleanStr(enriched.personalizationHook || enriched.hook);
    const recentAchievement = cleanStr(
      enriched.recentAchievementOrFocus || enriched.recentAchievement || signalData.recentAchievement
    );

    const latestEvent =
      cleanStr(input.eventName || signalData.latestEvent || signalData.eventName);
    const signalSource = cleanStr(signalData.source || eventProps.source);
    const signalSummary = cleanStr(
      signalData.summary ||
        eventProps.signal_summary ||
        eventProps.summary ||
        signalData.signal_summary
    );

    const mergedAttributes = flattenPrimitiveAttributes([
      customAttrs,
      recMeta,
      signalData.properties && typeof signalData.properties === 'object' ? signalData.properties : signalData,
      eventProps,
    ]);

    const hasUltraSignal = Boolean(signalSummary || personalizationHook || recentAchievement || summary);
    const hasStandardIdentity = Boolean(company || role || (fullName && fullName.toLowerCase() !== 'there'));

    let richnessTier: RichnessTier = 'MINIMAL';
    if (hasUltraSignal && (company || role || fullName)) {
      richnessTier = 'RICH';
    } else if (hasUltraSignal || hasStandardIdentity) {
      richnessTier = 'STANDARD';
    }

    return {
      identity: {
        fullName,
        firstName,
        lastName,
        email,
        role,
        company,
        timezone,
        location,
      },
      enrichment: {
        summary,
        industry,
        painPoints,
        personalizationHook,
        recentAchievement,
      },
      signals: {
        latestEvent,
        source: signalSource,
        summary: signalSummary,
        attributes: mergedAttributes,
      },
      custom: { ...recMeta, ...customAttrs, ...eventProps },
      sender: {
        name: cleanStr(input.senderName) || 'The Team',
        companyName: cleanStr(input.companyName),
      },
      richnessTier,
    };
  }

  public async analyzeCampaignCoverage(campaignId: string): Promise<CampaignCoverageReport> {
    const leads = await prisma.lead.findMany({
      where: { campaignId },
      select: {
        name: true,
        email: true,
        company: true,
        position: true,
        timezone: true,
        enrichedData: true,
        signalData: true,
        customAttributes: true,
      },
      take: 500,
    });

    if (leads.length === 0) {
      return {
        totalLeads: 0,
        richCount: 0,
        standardCount: 0,
        minimalCount: 0,
        hasNamePct: 0,
        hasCompanyPct: 0,
        hasRolePct: 0,
        hasEnrichmentPct: 0,
        hasSignalPct: 0,
        availableKeys: [],
      };
    }

    let richCount = 0;
    let standardCount = 0;
    let minimalCount = 0;
    let nameHits = 0;
    let companyHits = 0;
    let roleHits = 0;
    let enrichHits = 0;
    let signalHits = 0;
    const keySet = new Set<string>();

    for (const l of leads) {
      const ctx = this.resolve({ lead: l });
      if (ctx.richnessTier === 'RICH') richCount++;
      else if (ctx.richnessTier === 'STANDARD') standardCount++;
      else minimalCount++;

      if (ctx.identity.firstName) nameHits++;
      if (ctx.identity.company) companyHits++;
      if (ctx.identity.role) roleHits++;
      if (ctx.enrichment.personalizationHook || ctx.enrichment.summary || ctx.enrichment.recentAchievement) {
        enrichHits++;
      }
      if (ctx.signals.summary || Object.keys(ctx.signals.attributes).length > 0) {
        signalHits++;
      }
      for (const k of Object.keys(ctx.signals.attributes)) {
        keySet.add(k);
      }
    }

    const total = leads.length;
    return {
      totalLeads: total,
      richCount,
      standardCount,
      minimalCount,
      hasNamePct: Math.round((nameHits / total) * 100),
      hasCompanyPct: Math.round((companyHits / total) * 100),
      hasRolePct: Math.round((roleHits / total) * 100),
      hasEnrichmentPct: Math.round((enrichHits / total) * 100),
      hasSignalPct: Math.round((signalHits / total) * 100),
      availableKeys: Array.from(keySet).slice(0, 20),
    };
  }

  public selectBestDraftForLead<T extends { id: string; personalizationTier?: string | null }>(
    drafts: T[],
    context: NormalizedProspectContext
  ): T | null {
    if (!drafts || drafts.length === 0) return null;

    const targetTier =
      context.richnessTier === 'RICH'
        ? 'ULTRA'
        : context.richnessTier === 'STANDARD'
        ? 'STANDARD'
        : 'MINIMAL';

    const exactMatches = drafts.filter((d) => (d.personalizationTier || 'STANDARD') === targetTier);
    if (exactMatches.length > 0) {
      return exactMatches[Math.floor(Math.random() * exactMatches.length)];
    }

    if (targetTier === 'ULTRA') {
      const std = drafts.filter((d) => (d.personalizationTier || 'STANDARD') === 'STANDARD');
      if (std.length > 0) return std[Math.floor(Math.random() * std.length)];
    }

    if (targetTier === 'STANDARD') {
      const min = drafts.filter((d) => d.personalizationTier === 'MINIMAL');
      if (min.length > 0) return min[Math.floor(Math.random() * min.length)];
    }

    const fallbackSafe = drafts.filter((d) => d.personalizationTier !== 'ULTRA');
    if (fallbackSafe.length > 0) {
      return fallbackSafe[Math.floor(Math.random() * fallbackSafe.length)];
    }

    return drafts[0];
  }
}

export const contextResolverService = new ContextResolverService();