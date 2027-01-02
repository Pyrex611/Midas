import prisma from '../lib/prisma';
import { artifactService } from './artifact.service';
import { safePublicFetch } from '../lib/ssrfGuard';

export type ColdSendCheck = { ok: true } | { ok: false; error: string };

// shortcut: Mailgun cold-outreach lock is temporarily disabled (requested 2027-01-02); re-enable per INSTRUCTIONS.md.
const COLD_BLOCKED_PROVIDERS: Record<string, string> = {
  resend: 'Resend',
};

export function checkColdSendProvider(espProvider?: string | null): ColdSendCheck {
  const raw = String(espProvider || '').trim().toLowerCase();
  const provider = raw || 'mailgun';
  // shortcut: Mailgun cold lock temporarily disabled per INSTRUCTIONS.md.
  if (raw === 'smtp' || raw === 'mailgun') return { ok: true };
  const blockedName = COLD_BLOCKED_PROVIDERS[provider];
  if (blockedName) {
    return {
      ok: false,
      error:
        `${blockedName} does not allow unscheduled cold outreach. Cold campaigns can only send through a mailbox connected by Custom SMTP. ` +
        'Connect your mailbox in Domains with Custom SMTP, assign it to this campaign, then try again. MIDAS will not switch providers for you.',
    };
  }
  return {
    ok: false,
    error:
      'This sending mailbox does not use Custom SMTP. Cold campaigns can only send through a mailbox connected by Custom SMTP. ' +
      'Connect your mailbox in Domains with Custom SMTP, assign it to this campaign, then try again.',
  };
}

export function checkColdSendPreflight(input: {
  providers?: Array<string | null | undefined>;
  physicalAddress?: string | null;
  hasOptOut: boolean;
}): ColdSendCheck {
  if (input.hasOptOut !== true) {
    return {
      ok: false,
      error: 'Every cold email needs a working opt-out link. Restore the unsubscribe footer before launching this campaign.',
    };
  }
  for (const provider of input.providers || []) {
    const providerCheck = checkColdSendProvider(provider);
    if (providerCheck.ok === false) return providerCheck;
  }
  if (!input.physicalAddress || input.physicalAddress.trim().length < 5) {
    return {
      ok: false,
      error:
        'Add your registered business postal address in Profile → Workspace Settings before launching a cold campaign. ' +
        'CAN-SPAM requires it on every commercial email.',
    };
  }
  return { ok: true };
}

export interface ComplianceGrade {
  score: number;
  rating: 'OPTIMAL' | 'ACCEPTABLE' | 'AT_RISK' | 'CRITICAL';
  metrics: {
    spamScore: number;
    diversityPermutations: number;
    hasPhysicalAddress: boolean;
    hasUnsubscribeMechanism: boolean;
    hasSpamTriggers: boolean;
    spamTriggersFound: string[];
    checkedLinksCount: number;
    brokenLinks: Array<{ url: string; reason: string }>;
    warnings: string[];
  };
}

const HIGH_RISK_TRIGGERS = [
  '100% free', '100% satisfied', 'act now', 'all natural', 'apply now', 'as seen on',
  'bad credit', 'best price', 'big bucks', 'billion dollars', 'buy direct', 'call now',
  'cancel at any time', 'cash bonus', 'certified', 'cheap', 'claim', 'clearance',
  'click here', 'compare rates', 'congratulations', 'credit card offers', 'cures',
  'dear friend', 'direct email', 'direct marketing', 'discount', 'double your income',
  'earn extra cash', 'earn money', 'eliminate debt', 'exclusive deal', 'expect to earn',
  'extra income', 'fast cash', 'financial freedom', 'free consultation', 'free gift',
  'free info', 'free membership', 'free preview', 'free quote', 'free sample', 'free trial',
  'full refund', 'get out of debt', 'get paid', 'giveaway', 'guaranteed', 'hidden assets',
  'income from home', 'increase sales', 'instant', 'investment', 'join millions',
  'lowest price', 'make money', 'million dollars', 'miracle', 'money back', 'mortgage rates',
  'multi-level marketing', 'no catch', 'no cost', 'no credit check', 'no experience',
  'no fees', 'no gimmick', 'no hidden costs', 'no interest', 'no investment', 'no obligation',
  'no purchase necessary', 'no risk', 'no strings attached', 'not spam', 'obligation',
  'once in a lifetime', 'one time', 'online marketing', 'open immediately', 'order now',
  'pennies a day', 'potential earnings', 'prize', 'promise', 'pure profit', 'refund',
  'remove', 'reverse aging', 'risk free', 'save big', 'save money', 'score',
  'see for yourself', 'special promotion', 'stop snoring', 'terms and conditions',
  "this isn't spam", 'unlimited', 'unsecured credit', 'urgent', 'valuable', 'viagra',
  'vicodin', 'warranty', 'weight loss', 'while supplies last', 'win', 'winner', 'winning',
  'work from home', 'you have been selected', 'your income',
];

export class ComplianceService {
  checkColdSendPreflight(input: {
    providers?: Array<string | null | undefined>;
    physicalAddress?: string | null;
    hasOptOut: boolean;
  }): ColdSendCheck {
    return checkColdSendPreflight(input);
  }

  checkColdSendProvider(espProvider?: string | null): ColdSendCheck {
    return checkColdSendProvider(espProvider);
  }

  calculateSpintaxPermutations(text: string): number {
    const spintaxRegex = /\{([^{}]+)\}/g;
    let match;
    let permutations = 1;
    let count = 0;

    while ((match = spintaxRegex.exec(text)) !== null) {
      const options = match[1].split('|').filter(Boolean);
      if (options.length > 0) {
        permutations *= options.length;
        count++;
      }
      if (count > 20) break;
    }

    return permutations;
  }

  scanSpamTriggers(text: string): string[] {
    const found: string[] = [];
    const normalized = text.toLowerCase();

    for (const trigger of HIGH_RISK_TRIGGERS) {
      const regex = new RegExp(`\\b${trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (regex.test(normalized)) {
        found.push(trigger);
      }
    }

    return found;
  }

  private async checkEmbeddedLinksHealth(
    userId: string,
    text: string
  ): Promise<{ checkedLinksCount: number; brokenLinks: Array<{ url: string; reason: string }> }> {
    const artifacts = await artifactService.getArtifactMapForUser(userId).catch(() => ({} as Record<string, any>));
    const unresolvedArtifactSlugs: string[] = [];

    const resolvedText = text.replace(/\{\{artifact:([a-z0-9_-]+)\}\}/gi, (_m, slug) => {
      const key = String(slug).toLowerCase();
      const entry = artifacts[key];
      if (!entry?.url) {
        unresolvedArtifactSlugs.push(key);
        return '';
      }
      return entry.url;
    });

    const brokenLinks: Array<{ url: string; reason: string }> = unresolvedArtifactSlugs.map((s) => ({
      url: `{{artifact:${s}}}`,
      reason: 'Artifact slug not found in workspace',
    }));

    const matches = resolvedText.match(/https?:\/\/[^\s<>"')]+/gi) || [];
    const uniqueUrls = Array.from(
      new Set<string>(matches.map((u) => u.replace(/[.,;:!?]+$/, '')))
    ).slice(0, 5);

    const results = await Promise.all(
      uniqueUrls.map(async (targetUrl) => {
        try {
          let res = await safePublicFetch(targetUrl, {
            method: 'HEAD',
            allowRedirects: true,
            maxRedirects: 3,
            timeoutMs: 2_500,
          });
          if (res.status === 405 || res.status === 403) {
            res = await safePublicFetch(targetUrl, {
              method: 'GET',
              allowRedirects: true,
              maxRedirects: 3,
              timeoutMs: 2_500,
            });
          }
          if (res.status >= 400) {
            return { url: targetUrl, reason: `HTTP ${res.status}` };
          }
          return null;
        } catch (err: any) {
          return { url: targetUrl, reason: err?.message || 'Unreachable URL' };
        }
      })
    );

    for (const r of results) {
      if (r) brokenLinks.push(r);
    }

    return {
      checkedLinksCount: uniqueUrls.length + unresolvedArtifactSlugs.length,
      brokenLinks,
    };
  }

  async gradeEmail(
    userId: string,
    subject: string,
    body: string
  ): Promise<ComplianceGrade> {
    const warnings: string[] = [];
    let score = 100;

    const subjectTriggers = this.scanSpamTriggers(subject);
    const bodyTriggers = this.scanSpamTriggers(body);
    const allTriggers = Array.from(new Set([...subjectTriggers, ...bodyTriggers]));

    if (allTriggers.length > 0) {
      const penalty = Math.min(35, allTriggers.length * 10);
      score -= penalty;
      warnings.push(`Contains ${allTriggers.length} high-risk spam trigger phrase(s): ${allTriggers.slice(0, 3).join(', ')}${allTriggers.length > 3 ? '...' : ''}`);
    }

    if (subject.length > 60) {
      score -= 5;
      warnings.push('Subject line is over 60 characters; risks mobile truncation.');
    }
    if (subject === subject.toUpperCase() && subject.replace(/[^a-zA-Z]/g, '').length > 5) {
      score -= 15;
      warnings.push('Subject line is written in all-caps; severe spam penalty.');
    }
    if ((subject.match(/!|\?/g) || []).length > 1) {
      score -= 5;
      warnings.push('Subject line contains multiple exclamation or question marks.');
    }

    const bodyWords = body.trim().split(/\s+/).filter(Boolean).length;
    if (bodyWords > 85 && !body.includes('Unsubscribe:')) {
      score -= 5;
      warnings.push(`Cold email body is ${bodyWords} words. Aim for <= 80 words for peak 2026 reply rates.`);
    }

    const permutations = this.calculateSpintaxPermutations(body);
    if (permutations === 1) {
      score -= 10;
      warnings.push('No Spintax variations detected. All prospects receive identical templates, increasing fingerprinting risk.');
    } else if (permutations < 6) {
      score -= 5;
      warnings.push(`Low Spintax diversity (${permutations} variants). Aim for at least 10+ permutations.`);
    }

    const [settings, linkCheck] = await Promise.all([
      prisma.userSettings.findUnique({ where: { userId } }),
      this.checkEmbeddedLinksHealth(userId, `${subject}\n${body}`),
    ]);

    const hasPhysicalAddress = Boolean(settings?.physicalAddress && settings.physicalAddress.trim().length > 5);
    if (!hasPhysicalAddress) {
      score -= 15;
      warnings.push('CAN-SPAM Non-Compliance: Missing registered physical business postal address in Workspace Settings.');
    }

    if (linkCheck.brokenLinks.length > 0) {
      score -= Math.min(25, linkCheck.brokenLinks.length * 10);
      for (const b of linkCheck.brokenLinks) {
        warnings.push(`Broken or unresolved link detected (${b.url} -> ${b.reason}).`);
      }
    }

    let rating: ComplianceGrade['rating'] = 'OPTIMAL';
    if (score < 55) rating = 'CRITICAL';
    else if (score < 75) rating = 'AT_RISK';
    else if (score < 90) rating = 'ACCEPTABLE';

    return {
      score: Math.max(0, score),
      rating,
      metrics: {
        spamScore: allTriggers.length,
        diversityPermutations: permutations,
        hasPhysicalAddress,
        hasUnsubscribeMechanism: true,
        hasSpamTriggers: allTriggers.length > 0,
        spamTriggersFound: allTriggers,
        checkedLinksCount: linkCheck.checkedLinksCount,
        brokenLinks: linkCheck.brokenLinks,
        warnings,
      },
    };
  }
}

export const complianceService = new ComplianceService();