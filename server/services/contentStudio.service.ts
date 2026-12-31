import { aiService } from './ai.service';
import { skillsService } from './skills.service';
import { knowledgeBaseService } from './knowledgeBase.service';
import { planGuardService } from './billing/planGuard.service';
import { parseModelJson } from '../lib/safeJson';
import { evaluatePublishReadiness, findUnverifiedClaims, type ArticleReadiness } from '../lib/articleChecks';

export interface ContentBriefInput {
  userId: string;
  gongId?: string | null;
  topic: string;
  audience?: string;
  tone?: string;
  keywords?: string[];
  targetWords?: number;
  notes?: string;
  onProgress?: (progress: ContentJobProgress) => void;
}

export interface ContentJobProgress {
  stage: string;
  completed?: number;
  total?: number;
}

export interface ContentDraftInput {
  subject: string;
  body: string;
}

function toSlug(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

class ContentStudioService {
  /** 3+1+1 portfolio: three full drafts plus an alternate opening and a condensed cut. */
  async generatePortfolio(input: ContentBriefInput) {
    input.onProgress?.({ stage: 'Reading knowledge base and voice settings' });
    const goalLines = [
      input.notes?.trim(),
      input.audience ? `Audience: ${input.audience}` : '',
      input.tone ? `Tone: ${input.tone}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const result = await skillsService.generatePersonalNewsletterVariants({
      userId: input.userId,
      gongId: input.gongId || null,
      topic: input.topic,
      goal: goalLines || undefined,
      contentType: 'editorial_essay',
      count: 5,
      audience: input.audience,
      tone: input.tone,
      keywords: input.keywords,
      targetWords: input.targetWords,
      onProgress: input.onProgress
        ? (completed, total) => input.onProgress!({ stage: 'Writing drafts', completed, total })
        : undefined,
    });
    return { drafts: result.variants, partial: result.partial };
  }

  async refineDraft(input: {
    userId: string;
    gongId?: string | null;
    subject: string;
    body: string;
    instruction: string;
  }): Promise<{ subject: string; body: string }> {
    const [cfg, kb] = await Promise.all([
      skillsService.getWorkspaceSkillSettings(input.userId, input.gongId || null),
      knowledgeBaseService.buildPromptContext(input.userId, { gongId: input.gongId || null }).catch(() => null),
    ]);
    const context = kb ? String(kb).slice(0, 4000) : '';
    const style = `${cfg.voicePersona ? `Voice persona: ${JSON.stringify(cfg.voicePersona)}\n` : ''}${cfg.antiSlopEnabled && cfg.bannedLexicon?.length ? `Never use these phrases: ${cfg.bannedLexicon.join(', ')}\n` : ''}`;
    const prompt = `You are MIDAS's Content Studio editor. Refine the draft below following the instruction exactly. Keep its structure, headings and {{...}} tokens. Never add statistics, quotes or sources that are not in the draft or the provided facts.
Instruction: ${input.instruction}
${style}${context ? `\nVerified facts you may use:\n${context}\n` : ''}
Current subject: ${input.subject}
Current body:
${input.body}

Return strict JSON: {"subject":"","body":""}`;

    const raw = await aiService.completeValidated(prompt, 'Return valid JSON only.', input.userId, (r) => {
      const parsed = parseModelJson<{ body?: string }>(r);
      return typeof parsed?.body === 'string' && parsed.body.trim().length >= 50;
    });
    if (!raw) throw new Error('The AI could not refine this draft. No credits were used.');

    const parsed = parseModelJson<{ subject?: string; body?: string }>(raw) || {};
    let subject = String(parsed.subject || input.subject).trim().slice(0, 300);
    let body = String(parsed.body || '').trim();
    if (cfg.antiSlopEnabled) {
      const cleaned = await skillsService.enforceAntiSlop(subject, body, cfg.bannedLexicon, input.userId);
      subject = cleaned.subject;
      body = cleaned.body;
    }
    await planGuardService.consumeAiCredits(input.userId, 1, true);
    return { subject, body };
  }

  async consolidateDrafts(input: {
    userId: string;
    gongId?: string | null;
    drafts: ContentDraftInput[];
    note?: string;
    onProgress?: (progress: ContentJobProgress) => void;
  }): Promise<{
    draft: { subject: string; slug: string; excerpt: string; seoDescription: string; body: string };
    claimsToVerify: string[];
    readiness: ArticleReadiness;
  }> {
    input.onProgress?.({ stage: 'Merging selected drafts' });
    const [cfg, kb] = await Promise.all([
      skillsService.getWorkspaceSkillSettings(input.userId, input.gongId || null),
      knowledgeBaseService.buildPromptContext(input.userId, { gongId: input.gongId || null }).catch(() => null),
    ]);
    const context = kb ? String(kb).slice(0, 5000) : '';
    const draftsBlock = input.drafts
      .slice(0, 5)
      .map((draft, index) => `--- Draft ${String.fromCharCode(65 + index)} ---\nSubject: ${draft.subject}\n${draft.body}`)
      .join('\n\n');
    const style = `${cfg.voicePersona ? `Voice persona: ${JSON.stringify(cfg.voicePersona)}\n` : ''}${cfg.antiSlopEnabled && cfg.bannedLexicon?.length ? `Never use these phrases: ${cfg.bannedLexicon.join(', ')}\n` : ''}`;
    const prompt = `Merge the drafts below into one publish-ready article. Take the strongest parts of each, keep a clear structure, and do not invent statistics, quotes or sources.${input.note ? `\nEditor note: ${input.note}` : ''}
${style}${context ? `\nVerified facts you may use:\n${context}\n` : ''}
${draftsBlock}

Return strict JSON: {"subject":"","slug":"","excerpt":"","seoDescription":"under 155 characters","body":"clean markdown"}`;

    const raw = await aiService.completeValidated(prompt, 'Return valid JSON only.', input.userId, (r) => {
      const parsed = parseModelJson<{ body?: string }>(r);
      return typeof parsed?.body === 'string' && parsed.body.trim().length >= 200;
    });
    if (!raw) throw new Error('The AI could not consolidate these drafts. No credits were used.');

    const parsed = parseModelJson<{ subject?: string; slug?: string; excerpt?: string; seoDescription?: string; body?: string }>(raw) || {};
    let subject = String(parsed.subject || input.drafts[0].subject).trim().slice(0, 300);
    let body = String(parsed.body || '').trim();
    if (cfg.antiSlopEnabled) {
      const cleaned = await skillsService.enforceAntiSlop(subject, body, cfg.bannedLexicon, input.userId);
      subject = cleaned.subject;
      body = cleaned.body;
    }
    await planGuardService.consumeAiCredits(input.userId, 2, true);

    const slug = toSlug(String(parsed.slug || subject)) || `article-${Date.now()}`;
    input.onProgress?.({ stage: 'Checking publish readiness' });
    const claimsToVerify = findUnverifiedClaims(body, context);
    const bannedHits = cfg.bannedLexicon?.length ? skillsService.detectBannedPhrases(`${subject}\n${body}`, cfg.bannedLexicon) : [];
    return {
      draft: {
        subject,
        slug,
        excerpt: String(parsed.excerpt || body.slice(0, 160)).trim().slice(0, 600),
        seoDescription: String(parsed.seoDescription || body.slice(0, 155)).trim().slice(0, 240),
        body,
      },
      claimsToVerify,
      readiness: evaluatePublishReadiness({ body, claimsToVerify, bannedHits }),
    };
  }
}

export const contentStudioService = new ContentStudioService();
