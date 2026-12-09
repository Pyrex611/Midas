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

export class PersonalisationService {
  private resolveSpintax(text: string): string {
    const spintaxRegex = /\{([^{}]+?\|[^{}]+?)\}/g;
    let result = text;
    let iterations = 0;
    const maxIterations = 50;

    while (spintaxRegex.test(result) && iterations < maxIterations) {
      result = result.replace(spintaxRegex, (_, choices) => {
        const options = choices.split('|');
        return options[Math.floor(Math.random() * options.length)] || '';
      });
      iterations++;
    }
    return result;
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

  private resolveAllVariables(text: string, ctx: NormalizedProspectContext): string {
    const defaultFallbacks: Record<string, string> = {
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
      return defaultFallbacks[key.toLowerCase()] ?? '';
    });

    // 3. Single-brace known variable compatibility ({name|there}, {company}) without breaking Spintax {A|B}
    for (const [k, def] of Object.entries(defaultFallbacks)) {
      const singlePipe = new RegExp(`\\{${k}\\|([^}]+)\\}`, 'gi');
      output = output.replace(singlePipe, (_m, fb) => this.lookupPathValue(ctx, k) || String(fb).trim());

      const singlePlain = new RegExp(`\\{${k}\\}`, 'gi');
      output = output.replace(singlePlain, () => this.lookupPathValue(ctx, k) ?? def);
    }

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
  ): { subject: string; body: string } {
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

    pSubject = this.resolveAllVariables(pSubject, ctx);
    pBody = this.resolveAllVariables(pBody, ctx);

    pSubject = this.resolveArtifacts(pSubject, compliance?.artifacts);
    pBody = this.resolveArtifacts(pBody, compliance?.artifacts);

    if (!reference) {
      pBody = pBody.split('\n').filter((line) => !line.includes('reference_company')).join('\n');
    } else {
      pBody = pBody.replace(/\{\{?reference_company\}?\}/gi, 'a recent partner');
      pSubject = pSubject.replace(/\{\{?reference_company\}?\}/gi, 'a recent partner');
    }

    pSubject = this.resolveSpintax(pSubject);
    pBody = this.resolveSpintax(pBody);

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

    return { subject: pSubject, body: pBody };
  }
}

export const personalisationService = new PersonalisationService();