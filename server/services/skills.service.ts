import prisma from '../lib/prisma';
import { aiService } from './ai.service';
import { knowledgeBaseService } from './knowledgeBase.service';
import { artifactService } from './artifact.service';
import { complianceService } from './compliance.service';
import { contextResolverService, CampaignCoverageReport } from './contextResolver.service';
import { planGuardService } from './billing/planGuard.service';
import { logger } from '../config/logger';
import { normalizeEmailBody } from '../lib/emailFormat';

export const DEFAULT_BANNED_LEXICON = [
  'delve',
  'delve into',
  'seamless',
  'seamlessly',
  'game-changer',
  'game changer',
  'revolutionary',
  'synergy',
  'leverage',
  'unlock',
  'robust solution',
  'testament to',
  'in today’s fast-paced',
  "in today's fast-paced",
  'tapestry',
  'elevate',
  'cutting-edge',
  'i hope this finds you well',
  'hope this email finds you well',
  'circle back',
  'touch base',
  'paradigm shift',
];

export interface VoicePersona {
  tone?: string;
  sentenceStyle?: string;
  openerPreference?: string;
  signatureStyle?: string;
  guidelines?: string;
}

export class SkillsService {
  public async getWorkspaceSkillSettings(userId: string, gongId?: string | null) {
    const [settings, gong] = await Promise.all([
      prisma.userSettings.findUnique({ where: { userId } }),
      gongId ? prisma.gong.findFirst({ where: { id: gongId, userId } }) : Promise.resolve(null),
    ]);

    const antiSlopEnabled =
      gong ? gong.antiSlopEnabled : settings ? settings.antiSlopEnabled : true;

    const customBanned = [
      ...(settings?.bannedLexicon || []),
      ...(gong?.bannedLexicon || []),
    ].map((w) => w.toLowerCase().trim()).filter(Boolean);

    const bannedLexicon = Array.from(new Set([...DEFAULT_BANNED_LEXICON, ...customBanned]));
    const voicePersona = (gong?.voicePersona || settings?.voicePersona || null) as VoicePersona | null;
    const authorName = settings?.defaultAuthorName || settings?.companyName || 'The Team';

    return { antiSlopEnabled, bannedLexicon, voicePersona, authorName };
  }

  public detectBannedPhrases(text: string, bannedLexicon: string[]): string[] {
    const lower = text.toLowerCase();
    const hits: string[] = [];
    for (const phrase of bannedLexicon) {
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(lower)) {
        hits.push(phrase);
      }
    }
    return hits;
  }

  public async enforceAntiSlop(
    subject: string,
    body: string,
    bannedLexicon: string[],
    userId?: string
  ): Promise<{ subject: string; body: string; removedPhrases: string[] }> {
    const hits = this.detectBannedPhrases(`${subject}\n${body}`, bannedLexicon);
    if (hits.length === 0) {
      return { subject, body, removedPhrases: [] };
    }

    try {
      const rewritePrompt = `Rewrite the following subject and email body to sound crisp, concrete, and unmistakably human.
CRITICAL: You MUST completely eliminate these AI-slop phrases: ${hits.join(', ')}.
Preserve all {{...}} variable tags, {{#if ...}} conditional blocks, {{artifact:...}} links, and {A|B} Spintax intact.

Subject: ${subject}
Body:
${body}

Return strict JSON: {"subject": "...", "body": "..."}`;

      const raw = await aiService.completeWithCritiqueProvider(
        rewritePrompt,
        'You are a ruthless editor. Remove all corporate/AI slop. Output valid JSON only.',
        userId
      );
      const parsed = this.extractJson(raw);
      if (parsed?.subject?.trim() && parsed?.body?.trim()) {
        return {
          subject: parsed.subject.trim(),
          body: parsed.body.trim(),
          removedPhrases: hits,
        };
      }
    } catch (err: any) {
      logger.warn({ err: err?.message }, '[SKILLS] Anti-slop AI rewrite fallback to deterministic cleanup');
    }

    return { subject, body, removedPhrases: hits };
  }

  public async extractVoicePersona(samples: string[], userId: string): Promise<VoicePersona> {
    if (!samples || samples.length === 0) {
      throw new Error('Provide at least one writing sample');
    }

    await planGuardService.consumeAiCredits(userId, 1, true);

    const prompt = `Analyze these authentic writing samples from the author and extract their Voice Persona as strict JSON:
{
  "tone": "2-4 word description (e.g. crisp, technical, candid)",
  "sentenceStyle": "sentence rhythm and length pattern",
  "openerPreference": "how they start emails/articles",
  "signatureStyle": "how they close",
  "guidelines": "3 concrete rules to mimic their exact voice"
}

Samples:
${samples.map((s, i) => `--- Sample ${i + 1} ---\n${s.slice(0, 1500)}`).join('\n\n')}`;

    const raw = await aiService.complete(prompt, 'Extract Voice Persona JSON only.', userId);
    return this.extractJson(raw) as VoicePersona;
  }

  /**
   * Intelligent Multi-Draft Portfolio Generator:
   * Analyzes real prospect variable coverage inside the campaign and automatically generates:
   * - If rich signals/enrichment exist: 3 ULTRA-personalized variants, 1 STANDARD middle variant, 1 MINIMAL zero-variable variant.
   * - If minimal/email-only CSV: 1 STANDARD variant + 2 MINIMAL zero-variable variants (no wasted broken placeholders).
   */
  public async generateAdaptiveOutboundPortfolio(options: {
    campaignId: string;
    userId: string;
    tone?: string;
    saveToDb?: boolean;
  }): Promise<{
    coverage: CampaignCoverageReport;
    drafts: Array<{
      id?: string;
      personalizationTier: 'ULTRA' | 'STANDARD' | 'MINIMAL';
      subject: string;
      body: string;
      deliverabilityScore: number;
    }>;
  }> {
    const campaign = await prisma.campaign.findFirst({
      where: { id: options.campaignId, userId: options.userId },
    });
    if (!campaign) throw new Error('Campaign not found');

    const ownerId = campaign.userId;
    const [coverage, skillCfg, kbContext, artifactContext] = await Promise.all([
      contextResolverService.analyzeCampaignCoverage(campaign.id),
      this.getWorkspaceSkillSettings(ownerId),
      knowledgeBaseService.buildPromptContext(ownerId, { campaignId: campaign.id }).catch(() => null),
      artifactService.buildArtifactsPromptContext(ownerId, { campaignId: campaign.id }).catch(() => null),
    ]);

    const hasUltraProspects =
      coverage.totalLeads === 0 ||
      coverage.richCount > 0 ||
      coverage.hasSignalPct > 0 ||
      coverage.hasEnrichmentPct > 0;

    const targetSpec = hasUltraProspects
      ? [
          { tier: 'ULTRA' as const, count: 3, directive: 'Use deep signal/enrichment hooks ({{signals.summary}}, {{enrichment.personalizationHook}}, {{company|your team}}, {{#if ...}} guards).' },
          { tier: 'STANDARD' as const, count: 1, directive: 'Middle-ground: use only {{firstName|there}}, {{company|your team}}, {{role|your role}} with Spintax.' },
          { tier: 'MINIMAL' as const, count: 1, directive: 'Zero-variable pure copy: rely on NO prospect variables other than optional {{firstName|there}}; must read naturally even with only an email address.' },
        ]
      : [
          { tier: 'STANDARD' as const, count: 1, directive: 'Balanced copy using {{firstName|there}} and {{company|your team}}.' },
          { tier: 'MINIMAL' as const, count: 2, directive: 'Zero-variable copy relying on strong ICP pain + mechanism + soft CTA without needing company/signal fields.' },
        ];

    const voiceBlock = skillCfg.voicePersona
      ? `\nAuthor Voice Persona: ${JSON.stringify(skillCfg.voicePersona)}`
      : '';
    const antiSlopRule = skillCfg.antiSlopEnabled
      ? `\nFORBIDDEN PHRASES (NEVER USE): ${skillCfg.bannedLexicon.join(', ')}`
      : '';

    const results: Array<{
      id?: string;
      personalizationTier: 'ULTRA' | 'STANDARD' | 'MINIMAL';
      subject: string;
      body: string;
      deliverabilityScore: number;
    }> = [];

    for (const group of targetSpec) {
      for (let i = 0; i < group.count; i++) {
        await planGuardService.consumeAiCredits(ownerId, 1, true);

        const prompt = `You are MIDAS's internal OutboundEmailSkill (exact same deliverability skill used internally).
Task: Write Initial Cold Email #${i + 1} for tier "${group.tier}" in a ${options.tone || 'direct, peer-to-peer'} tone.

Campaign Name: ${campaign.name}
Campaign Goal/Context: ${campaign.context || campaign.objective || 'B2B Outreach'}
Target CTA / Tool: ${campaign.targetTool || 'Low-friction question'}
Reference Case Study: ${campaign.reference || 'None'}
Cohort Variable Coverage: ${JSON.stringify(coverage)}
${kbContext ? `\n${kbContext}` : ''}
${artifactContext ? `\n${artifactContext}` : ''}
${voiceBlock}
${antiSlopRule}

TIER DIRECTIVE (${group.tier}):
${group.directive}

HARD DELIVERABILITY RULES:
- Total body MUST be under 80 words.
- Use Spintax {Option A|Option B|Option C} for openings and transitions.
- Soft CTA only (no "15 minutes on Tuesday").
- End with {{senderName}}.

Return strict JSON: {"subject": "...", "body": "..."}`;

        const raw = await aiService.completeValidated(prompt, 'Output valid JSON only.', ownerId, (r) => {
          const p = this.extractJson(r);
          return String(p?.body || '').trim().length >= 40;
        });
        if (!raw) continue; // never save an empty draft; the caller reports how many were produced
        let parsed = this.extractJson(raw);
        let subj = String(parsed.subject || `Quick question`).trim();
        let body = normalizeEmailBody(String(parsed.body || ''));

        if (skillCfg.antiSlopEnabled) {
          const cleaned = await this.enforceAntiSlop(subj, body, skillCfg.bannedLexicon, ownerId);
          subj = cleaned.subject;
          body = normalizeEmailBody(cleaned.body);
        }

        const grade = await complianceService.gradeEmail(ownerId, subj, body);

        let createdId: string | undefined;
        if (options.saveToDb !== false) {
          const saved = await prisma.draft.create({
            data: {
              userId: ownerId,
              campaignId: campaign.id,
              subject: subj,
              body,
              tone: options.tone || 'professional',
              useCase: 'initial',
              personalizationTier: group.tier,
            },
          });
          createdId = saved.id;
        }

        results.push({
          id: createdId,
          personalizationTier: group.tier,
          subject: subj,
          body,
          deliverabilityScore: grade.score,
        });
      }
    }

    if (results.length === 0) throw new Error('The AI could not produce a usable draft after retrying on every available model. Please try again in a moment.');
    return { coverage, drafts: results };
  }

  public async generatePersonalNewsletterVariants(options: {
    userId: string;
    gongId?: string | null;
    topic: string;
    goal?: string;
    contentType?: 'personal_newsletter' | 'editorial_essay' | 'product_update';
    sampleDraft?: string;
    count?: number;
    audience?: string;
    tone?: string;
    keywords?: string[];
    targetWords?: number;
    onProgress?: (completed: number, total: number) => void;
  }) {
    const count = Math.min(5, Math.max(1, options.count || 3));
    const [skillCfg, kbContext, artifactContext, gong, favorites] = await Promise.all([
      this.getWorkspaceSkillSettings(options.userId, options.gongId),
      knowledgeBaseService.buildPromptContext(options.userId, { gongId: options.gongId }).catch(() => null),
      artifactService.buildArtifactsPromptContext(options.userId, { gongId: options.gongId }).catch(() => null),
      options.gongId ? prisma.gong.findFirst({ where: { id: options.gongId, userId: options.userId } }) : Promise.resolve(null),
      prisma.newsletterBroadcast.findMany({
        where: { userId: options.userId, isFavorite: true },
        orderBy: { createdAt: 'desc' },
        take: 2,
        select: { subject: true, body: true },
      }),
    ]);

    const angles = [
      { label: 'Candid Story & Insight', instruction: 'Personal first-person narrative with a sharp concrete lesson.' },
      { label: 'Tactical Breakdown', instruction: 'Structured actionable playbook with bullet points and direct takeaways.' },
      { label: 'Contrarian Essay', instruction: 'Challenge common industry advice concisely with clear reasoning.' },
      // Content Studio's 3+1+1 portfolio: an alternate opening and a condensed cut alongside the three main drafts.
      { label: 'Alternate Opening', instruction: 'Write only a punchy alternative opening (two short paragraphs, about 120 words) that can replace the opening of any draft. Keep the body short and clearly labelled.' },
      { label: 'Condensed Cut', instruction: 'Write a condensed 350-word teaser version with three short sections and one clear call to action.' },
    ].slice(0, count);

    let completedDrafts = 0;
    const settled = await Promise.allSettled(
      angles.map(async (angle) => {
        try {
        // Credits are charged only for variants that actually come back usable (see below).
        const prompt = `You are MIDAS's PersonalNewsletterSkill (the exact Anti-Slop editorial engine we run internally).
Publication: ${gong?.name || 'Personal Newsletter'} (${gong?.description || 'Direct insights for readers'})
Topic / Prompt: ${options.topic}
Goal: ${options.goal || 'Deliver high-signal value and invite replies'}
Format: ${options.contentType || 'personal_newsletter'}
Angle: ${angle.label} — ${angle.instruction}
${options.audience ? `Audience: ${options.audience}` : ''}
${options.tone ? `Tone: ${options.tone}` : ''}
${options.keywords?.length ? `Target keywords: ${options.keywords.join(', ')}` : ''}
${options.targetWords ? `Target length: about ${options.targetWords} words` : ''}
${options.sampleDraft ? `\nReference Draft / Notes:\n${options.sampleDraft.slice(0, 1500)}` : ''}
${favorites.length ? `\nPast Favorited Issues by Author:\n${favorites.map((f) => `Subject: ${f.subject}\n${f.body.slice(0, 500)}`).join('\n---\n')}` : ''}
${kbContext ? `\n${kbContext}` : ''}
${artifactContext ? `\n${artifactContext}` : ''}
${skillCfg.voicePersona ? `\nVoice Persona: ${JSON.stringify(skillCfg.voicePersona)}` : ''}
${skillCfg.antiSlopEnabled ? `\nFORBIDDEN PHRASES: ${skillCfg.bannedLexicon.join(', ')}` : ''}

Support {{firstName|there}} and {{artifact:slug}} where helpful.
Return strict JSON:
{
  "subject": "compelling non-clickbait subject",
  "slug": "url-safe-lowercase-slug",
  "excerpt": "1-2 sentence preview teaser",
  "seoDescription": "under 155 char SEO meta summary",
  "body": "clean, readable issue body in plain/markdown paragraphs"
}`;

        const raw = await aiService.completeValidated(prompt, 'Output valid JSON only.', options.userId, (r) => String(this.extractJson(r)?.body || '').trim().length >= 200);
        if (!raw) throw new Error(`The AI could not write the "${angle.label}" version.`);
        await planGuardService.consumeAiCredits(options.userId, 1, true);
        let parsed = this.extractJson(raw);
        let subject = String(parsed.subject || options.topic).trim();
        let body = String(parsed.body || '').trim();

        if (skillCfg.antiSlopEnabled) {
          const cleaned = await this.enforceAntiSlop(subject, body, skillCfg.bannedLexicon, options.userId);
          subject = cleaned.subject;
          body = cleaned.body;
        }

        const slug = String(parsed.slug || subject)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 72);

        return {
          angle: angle.label,
          subject,
          slug: slug || `issue-${Date.now()}`,
          excerpt: String(parsed.excerpt || body.slice(0, 150)).trim(),
          seoDescription: String(parsed.seoDescription || body.slice(0, 155)).trim(),
          body,
        };
        } finally {
          completedDrafts += 1;
          options.onProgress?.(completedDrafts, angles.length);
        }
      })
    );

    const variants = settled.filter((r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled').map((r) => r.value);
    if (variants.length === 0) throw new Error('The AI could not write this piece after retrying on every available model. No credits were used. Please try again in a moment.');
    return { variants, partial: variants.length < angles.length };
  }

  private extractJson(raw: string): any {
    const cleaned = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]);
    } catch {
      return {};
    }
  }
}

export const skillsService = new SkillsService();