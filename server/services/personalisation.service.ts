import { contextResolverService, NormalizedProspectContext } from './contextResolver.service';

export interface ComplianceOptions {
  companyName?: string | null;
  physicalAddress?: string | null;
  customOptOutText?: string | null;
  managePreferencesUrl?: string | null;
  artifacts?: Record<string, { url: string; type: string; title: string }>;
  eventProperties?: Record<string, any> | null;
  eventName?: string | null;
  recipient?: any;
}

const DEFAULT_FALLBACKS: Record<string, string> = {
  name: 'there',
  fullname: 'there',
  firstname: 'there',
  first_name: 'there',
  lastname: '',
  last_name: '',
  company: 'your company',
  companyname: 'your company',
  company_name: 'your company',
  position: 'your role',
  role: 'your role',
  title: 'your role',
  sendername: 'The Team',
  sender_name: 'The Team',
};

export class PersonalisationService {
  /** Small seeded generator: the same lead and draft always pick the same wording, so a preview matches what is sent. */
  private rng(seed: string): () => number {
    let h = 1779033703 ^ seed.length;
    for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /** Picks one option from {a|b|c} groups. {{variable}} tags are set aside first so they are never mistaken for choices. */
  private resolveSpintax(text: string, rand: () => number = Math.random): string {
    const held: string[] = [];
    let result = text.replace(/\{\{[^}]*\}\}/g, (m) => `\u0001${held.push(m) - 1}\u0002`);
    const spintaxRegex = /\{([^{}]+?\|[^{}]+?)\}/g;
    let iterations = 0;
    while (spintaxRegex.test(result) && iterations < 50) {
      result = result.replace(spintaxRegex, (_, choices) => {
        const options = choices.split('|');
        return options[Math.floor(rand() * options.length)] || '';
      });
      iterations++;
    }
    return result.replace(/\u0001(\d+)\u0002/g, (_m, i) => held[Number(i)]);
  }

  private lookupPathValue(ctx: NormalizedProspectContext, rawPath: string): string | null {
    const p = rawPath.trim();
    const lower = p.toLowerCase();

    const directMap: Record<string, string | null | undefined> = {
      name: ctx.identity.fullName,
      fullname: ctx.identity.fullName,
      'identity.fullname': ctx.identity.fullName,
      firstname: ctx.identity.firstName,
      first_name: ctx.identity.firstName,
      'identity.firstname': ctx.identity.firstName,
      lastname: ctx.identity.lastName,
      last_name: ctx.identity.lastName,
      'identity.lastname': ctx.identity.lastName,
      email: ctx.identity.email,
      'identity.email': ctx.identity.email,
      company: ctx.identity.company,
      companyname: ctx.identity.company,
      company_name: ctx.identity.company,
      'identity.company': ctx.identity.company,
      position: ctx.identity.role,
      role: ctx.identity.role,
      title: ctx.identity.role,
      'identity.role': ctx.identity.role,
      location: ctx.identity.location,
      'identity.location': ctx.identity.location,
      sendername: ctx.sender.name,
      sender_name: ctx.sender.name,
      'sender.name': ctx.sender.name,
      company_specialization: ctx.enrichment.industry || ctx.enrichment.summary,
      'enrichment.industry': ctx.enrichment.industry,
      'enrichment.summary': ctx.enrichment.summary,
      personalization_hook: ctx.enrichment.personalizationHook,
      'enrichment.personalizationhook': ctx.enrichment.personalizationHook,
      recent_achievement: ctx.enrichment.recentAchievement,
      'enrichment.recentachievement': ctx.enrichment.recentAchievement,
      signal_summary: ctx.signals.summary,
      'signals.summary': ctx.signals.summary,
      'signals.latestevent': ctx.signals.latestEvent,
      'signals.source': ctx.signals.source,
    };

    if (lower in directMap) {
      return directMap[lower] || null;
    }

    if (lower.startsWith('signals.') || lower.startsWith('signal.') || lower.startsWith('event.') || lower.startsWith('custom.')) {
      const subKey = p.split('.').slice(1).join('.');
      const val = ctx.signals.attributes[subKey] ?? ctx.custom[subKey];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val);
      }
      return null;
    }

    const flatVal = ctx.signals.attributes[p] ?? ctx.custom[p];
    if (flatVal !== undefined && flatVal !== null && String(flatVal).trim() !== '') {
      return String(flatVal);
    }
    return null;
  }

  private evaluateConditionals(text: string, ctx: NormalizedProspectContext): string {
    let output = text;
    const ifElseRegex = /\{\{#if\s+([a-zA-Z0-9_.]+)\}\}([\s\S]*?)\{\{else\}\}([\s\S]*?)\{\{\/if\}\}/gi;
    const ifOnlyRegex = /\{\{#if\s+([a-zA-Z0-9_.]+)\}\}([\s\S]*?)\{\{\/if\}\}/gi;

    let guard = 0;
    while ((ifElseRegex.test(output) || ifOnlyRegex.test(output)) && guard < 15) {
      output = output.replace(ifElseRegex, (_m, pathKey, truthyBranch, falsyBranch) => {
        return this.lookupPathValue(ctx, pathKey) ? truthyBranch : falsyBranch;
      });
      output = output.replace(ifOnlyRegex, (_m, pathKey, truthyBranch) => {
        return this.lookupPathValue(ctx, pathKey) ? truthyBranch : '';
      });
      guard++;
    }
    return output;
  }

  /** Single-brace compatibility ({name|there}, {company}) must run before Spintax, or `|` reads it as a choice. */
  private resolveSingleBraceVariables(text: string, ctx: NormalizedProspectContext): string {
    const held: string[] = [];
    let output = text.replace(/\{\{[^}]*\}\}/g, (m) => `\u0001${held.push(m) - 1}\u0002`);
    for (const [k, def] of Object.entries(DEFAULT_FALLBACKS)) {
      const singlePipe = new RegExp(`\\{${k}\\|([^}]+)\\}`, 'gi');
      output = output.replace(singlePipe, (_m, fb) => this.lookupPathValue(ctx, k) || String(fb).trim());

      const singlePlain = new RegExp(`\\{${k}\\}`, 'gi');
      output = output.replace(singlePlain, () => this.lookupPathValue(ctx, k) ?? def);
    }
    return output.replace(/\u0001(\d+)\u0002/g, (_m, i) => held[Number(i)]);
  }

  private resolveAllVariables(text: string, ctx: NormalizedProspectContext, missing?: Set<string>): string {
    let output = text;

    // 1. {{var|fallback}}
    output = output.replace(/\{\{([a-zA-Z0-9_.]+)\|([^}]+)\}\}/g, (_m, key, fallback) => {
      if (key.toLowerCase().startsWith('artifact:')) return _m;
      return this.lookupPathValue(ctx, key) || String(fallback).trim();
    });

    // 2. {{var}}
    output = output.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_m, key) => {
      if (key.toLowerCase().startsWith('artifact:')) return _m;
      const val = this.lookupPathValue(ctx, key);
      if (val !== null) return val;
      const fallback = DEFAULT_FALLBACKS[key.toLowerCase()];
      if (fallback === undefined) missing?.add(key); // no value and no default: the caller can hold the send
      return fallback ?? '';
    });

    return output;
  }

  private resolveArtifacts(
    text: string,
    artifacts?: Record<string, { url: string; type: string; title: string }>
  ): string {
    if (!artifacts) return text;
    return text.replace(/\{\{artifact:([a-z0-9_-]+)\}\}/gi, (_match, rawSlug) => {
      const entry = artifacts[String(rawSlug).toLowerCase()];
      return entry ? entry.url : '';
    });
  }

  personalise(
    lead: any,
    subject: string,
    body: string,
    reference?: string | null,
    senderName?: string | null,
    unsubscribeUrl?: string | null,
    compliance?: ComplianceOptions
  ): { subject: string; body: string; unresolved: string[] } {
    const ctx = contextResolverService.resolve({
      lead,
      recipient: compliance?.recipient,
      eventProperties: compliance?.eventProperties,
      eventName: compliance?.eventName,
      senderName,
      companyName: compliance?.companyName,
    });

    let pSubject = this.evaluateConditionals(subject, ctx);
    let pBody = this.evaluateConditionals(body, ctx);

    pSubject = this.resolveSingleBraceVariables(pSubject, ctx);
    pBody = this.resolveSingleBraceVariables(pBody, ctx);

    // Wording choices use a seeded generator, so a preview matches what is sent.
    const rand = this.rng(`${lead?.id || lead?.email || ''}|${subject}|${body.length}`);
    pSubject = this.resolveSpintax(pSubject, rand);
    pBody = this.resolveSpintax(pBody, rand);

    const missing = new Set<string>();
    pSubject = this.resolveAllVariables(pSubject, ctx, missing);
    pBody = this.resolveAllVariables(pBody, ctx, missing);

    pSubject = this.resolveArtifacts(pSubject, compliance?.artifacts);
    pBody = this.resolveArtifacts(pBody, compliance?.artifacts);

    if (!reference) {
      pBody = pBody.split('\n').filter((line) => !line.includes('reference_company')).join('\n');
    } else {
      pBody = pBody.replace(/\{\{?reference_company\}?\}/gi, 'a recent partner');
      pSubject = pSubject.replace(/\{\{?reference_company\}?\}/gi, 'a recent partner');
    }

    // Anything still in double braces had no value and no fallback. Report it so the caller can hold the send.
    const unresolved = Array.from(new Set([
      ...missing,
      ...[...`${pSubject}\n${pBody}`.matchAll(/\{\{\s*([A-Za-z_][\w.]*)[^}]*\}\}/g)].map((m) => m[1]),
    ]));

    // Strip any leftover unresolved double-brace tags & tidy whitespace artifacts
    pSubject = pSubject.replace(/\{\{[^}]+\}\}/g, '').replace(/[ \t]{2,}/g, ' ').trim();
    pBody = pBody
      .replace(/\{\{[^}]+\}\}/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (unsubscribeUrl) {
      const optOutLabel = compliance?.customOptOutText || "Don't want to receive these emails?";
      const legalLines: string[] = [];

      if (compliance?.companyName || compliance?.physicalAddress) {
        const entity = [compliance.companyName, compliance.physicalAddress].filter(Boolean).join(' · ');
        legalLines.push(entity);
      }

      if (compliance?.managePreferencesUrl) {
        legalLines.push(`Manage Preferences: ${compliance.managePreferencesUrl} · Unsubscribe: ${unsubscribeUrl}`);
      } else {
        legalLines.push(`${optOutLabel} Unsubscribe: ${unsubscribeUrl}`);
      }
      pBody = `${pBody}\n\n---\n${legalLines.join('\n')}`;
    }

    return { subject: pSubject, body: pBody, unresolved };
  }
}

export const personalisationService = new PersonalisationService();