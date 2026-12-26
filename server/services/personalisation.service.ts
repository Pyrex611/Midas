import { contextResolverService, NormalizedProspectContext } from './contextResolver.service';
import { AdaptiveFormat, escapeHtml } from '../lib/adaptiveTemplates';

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

export interface TemplateRenderOptions {
  format?: AdaptiveFormat;
  defaults?: Record<string, unknown> | null;
  artifacts?: Record<string, { url: string; type: string; title: string }>;
  eventProperties?: Record<string, any> | null;
  eventName?: string | null;
  recipient?: any;
  senderName?: string | null;
  companyName?: string | null;
}

export interface TemplateRenderResult {
  content: string;
  values: Record<string, string>;
  unresolved: string[];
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

  private valueToString(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed ? trimmed : null;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
      const parts = value.map((item) => this.valueToString(item)).filter((item): item is string => Boolean(item));
      return parts.length ? parts.join(', ') : null;
    }
    return null;
  }

  private lookupRecord(record: Record<string, any> | undefined | null, key: string): unknown {
    if (!record || typeof record !== 'object') return undefined;
    if (Object.prototype.hasOwnProperty.call(record, key)) return record[key];
    const lower = key.toLowerCase();
    const match = Object.keys(record).find((k) => k.toLowerCase() === lower);
    return match ? record[match] : undefined;
  }

  private normalizeDefaults(defaults?: Record<string, unknown> | null): Record<string, string> {
    const out: Record<string, string> = {};
    if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults)) return out;
    for (const [key, raw] of Object.entries(defaults)) {
      const value = this.valueToString(raw);
      if (value !== null) out[key] = value;
    }
    return out;
  }

  private unquoteFallback(raw: unknown): string {
    let text = String(raw ?? '').trim();
    if (text.length >= 2) {
      const first = text[0];
      const last = text[text.length - 1];
      if ((first === '"' || first === "'") && first === last) {
        text = text.slice(1, -1);
      }
    }
    return text.trim();
  }

  private lookupPathValue(
    ctx: NormalizedProspectContext,
    rawPath: string,
    defaults?: Record<string, string>
  ): string | null {
    const p = rawPath.trim();
    const lower = p.toLowerCase();
    const attr = (key: string) =>
      this.valueToString(this.lookupRecord(ctx.signals.attributes, key)) ??
      this.valueToString(this.lookupRecord(ctx.custom, key));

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
      niche: ctx.enrichment.industry ?? attr('niche') ?? attr('industry'),
      industry: ctx.enrichment.industry ?? attr('industry') ?? attr('niche'),
      company_specialization: ctx.enrichment.industry || ctx.enrichment.summary,
      'enrichment.industry': ctx.enrichment.industry ?? attr('industry') ?? attr('niche'),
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
      const mapped = directMap[lower];
      if (mapped) return mapped;
      const fallback = this.lookupRecord(defaults, p);
      return this.valueToString(fallback);
    }

    if (lower.startsWith('signals.') || lower.startsWith('signal.') || lower.startsWith('event.') || lower.startsWith('custom.')) {
      const subKey = p.split('.').slice(1).join('.');
      const val = attr(subKey);
      if (val !== null) return val;
      const fallback = this.lookupRecord(defaults, subKey) ?? this.lookupRecord(defaults, p);
      return this.valueToString(fallback);
    }

    const flatVal = attr(p);
    if (flatVal !== null) return flatVal;

    const fallback = this.lookupRecord(defaults, p);
    return this.valueToString(fallback);
  }

  private evaluateCondition(
    expression: string,
    ctx: NormalizedProspectContext,
    defaults?: Record<string, string>
  ): boolean {
    const expr = String(expression ?? '').trim();
    const comparison = expr.match(/^([A-Za-z0-9_.]+)\s*(===|!==|==|!=)\s*(.+)$/);
    if (comparison) {
      const actual = (this.lookupPathValue(ctx, comparison[1], defaults) || '').trim().toLowerCase();
      const expected = this.unquoteFallback(comparison[3]).toLowerCase();
      const equal = actual === expected;
      return comparison[2].startsWith('=') ? equal : !equal;
    }
    const value = this.lookupPathValue(ctx, expr, defaults);
    return Boolean(value && value.trim());
  }

  private evaluateConditionals(
    text: string,
    ctx: NormalizedProspectContext,
    defaults?: Record<string, string>
  ): string {
    let output = text;
    const ifElseRegex = /\{\{#if\s+([^}]+?)\s*\}\}([\s\S]*?)\{\{\s*else\s*\}\}([\s\S]*?)\{\{\s*\/if\s*\}\}/gi;
    const ifOnlyRegex = /\{\{#if\s+([^}]+?)\s*\}\}([\s\S]*?)\{\{\s*\/if\s*\}\}/gi;

    let guard = 0;
    while (guard < 15) {
      const before = output;
      output = output.replace(ifElseRegex, (_m, condition, truthyBranch, falsyBranch) => {
        return this.evaluateCondition(condition, ctx, defaults) ? truthyBranch : falsyBranch;
      });
      output = output.replace(ifOnlyRegex, (_m, condition, truthyBranch) => {
        return this.evaluateCondition(condition, ctx, defaults) ? truthyBranch : '';
      });
      if (output === before) break;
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
      output = output.replace(singlePipe, (_m, fb) => this.lookupPathValue(ctx, k) || this.unquoteFallback(fb));

      const singlePlain = new RegExp(`\\{${k}\\}`, 'gi');
      output = output.replace(singlePlain, () => this.lookupPathValue(ctx, k) ?? def);
    }
    return output.replace(/\u0001(\d+)\u0002/g, (_m, i) => held[Number(i)]);
  }

  private resolveAllVariables(
    text: string,
    ctx: NormalizedProspectContext,
    opts: {
      missing?: Set<string>;
      values?: Record<string, string>;
      escape?: (value: string) => string;
      defaults?: Record<string, string>;
    } = {}
  ): string {
    const { missing, values, escape, defaults } = opts;
    const formatValue = (key: string, chosen: string) => {
      if (values) values[key] = chosen;
      return escape ? escape(chosen) : chosen;
    };

    // 1. {{var|fallback}}
    let output = text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\|\s*([^}]*?)\s*\}\}/g, (match, key, rawFallback) => {
      if (key.toLowerCase() === 'reference_company') return match;
      const value = this.lookupPathValue(ctx, key, defaults);
      const chosen = value !== null && value !== '' ? value : this.unquoteFallback(rawFallback);
      return formatValue(key, chosen);
    });

    // 2. {{var}}
    output = output.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key) => {
      if (key.toLowerCase() === 'reference_company') return match;
      const keyLower = key.toLowerCase();
      const val = this.lookupPathValue(ctx, key, defaults);
      if (val !== null) return formatValue(key, val);
      const fallback = DEFAULT_FALLBACKS[keyLower];
      if (fallback === undefined) missing?.add(key); // no value and no default: the caller can hold the send
      return formatValue(key, fallback ?? '');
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
    pSubject = this.resolveAllVariables(pSubject, ctx, { missing });
    pBody = this.resolveAllVariables(pBody, ctx, { missing });

    pSubject = this.resolveArtifacts(pSubject, compliance?.artifacts);
    pBody = this.resolveArtifacts(pBody, compliance?.artifacts);

    if (!reference) {
      pBody = pBody.split('\n').filter((line) => !line.includes('reference_company')).join('\n');
    } else {
      pBody = pBody.replace(/\{\{\s*reference_company\s*\}\}|\{reference_company\}/gi, 'a recent partner');
      pSubject = pSubject.replace(/\{\{\s*reference_company\s*\}\}|\{reference_company\}/gi, 'a recent partner');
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

  /** Renders an adaptive artifact template without unsubscribe footers, returning the exact values each recipient saw. */
  renderTemplate(lead: any, template: string, options: TemplateRenderOptions = {}): TemplateRenderResult {
    const ctx = contextResolverService.resolve({
      lead,
      recipient: options.recipient,
      eventProperties: options.eventProperties,
      eventName: options.eventName,
      senderName: options.senderName,
      companyName: options.companyName,
    });
    const defaults = this.normalizeDefaults(options.defaults);
    const isHtml = options.format === 'HTML';
    const escape = isHtml ? escapeHtml : undefined;

    let output = this.evaluateConditionals(template, ctx, defaults);
    output = this.resolveSingleBraceVariables(output, ctx);

    const rand = this.rng(`${lead?.id || lead?.email || ''}|${template.length}`);
    output = this.resolveSpintax(output, rand);

    const missing = new Set<string>();
    const values: Record<string, string> = {};
    output = this.resolveAllVariables(output, ctx, { missing, values, escape, defaults });
    output = this.resolveArtifacts(output, options.artifacts);

    const unresolved = Array.from(new Set([
      ...missing,
      ...[...output.matchAll(/\{\{\s*([A-Za-z_][\w.]*)[^}]*\}\}/g)].map((m) => m[1]),
    ]));
    output = output
      .replace(/\{\{[^}]*\}\}/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return { content: output, values, unresolved };
  }
}

export const personalisationService = new PersonalisationService();
