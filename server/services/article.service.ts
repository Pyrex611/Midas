import prisma from '../lib/prisma';
import { aiService } from './ai.service';
import { skillsService } from './skills.service';
import { knowledgeBaseService } from './knowledgeBase.service';
import { planGuardService } from './billing/planGuard.service';
import { parseModelJson } from '../lib/safeJson';
import { findUnverifiedClaims, overlapScore } from '../lib/articleChecks';
import { logger } from '../config/logger';
import { imageGenerationService } from './imageGeneration.service';

export interface ArticleInput {
  userId: string;
  topic: string;
  keywords?: string[];
  audience?: string;
  gongId?: string | null;
  targetWords?: number;
}

type Outline = { title: string; slug?: string; metaDescription?: string; sections: Array<{ heading: string; points: string[] }>; faq?: string[]; imageQueries?: string[] };

const RULES = 'Never invent statistics, quotes, studies, names or sources. Use only facts from the provided context; if a fact is missing, speak in general terms instead. Plain markdown paragraphs, no headings inside a section.';

class ArticleService {
  private async ask(prompt: string, userId: string, valid: (raw: string) => boolean): Promise<string> {
    const raw = await aiService.completeValidated(prompt, 'Follow the instructions exactly.', userId, valid);
    if (!raw) throw new Error('The AI could not complete a step of the article after retrying on every available model. No credits were used.');
    return raw;
  }

  /** Outline first, then section by section, then intro, conclusion and FAQ. Every step retries across models. */
  async write(input: ArticleInput) {
    const words = Math.min(2500, Math.max(600, input.targetWords || 1200));
    const [cfg, kb] = await Promise.all([
      skillsService.getWorkspaceSkillSettings(input.userId, input.gongId),
      knowledgeBaseService.buildPromptContext(input.userId, { gongId: input.gongId }).catch(() => null),
    ]);
    const context = kb ? String(kb).slice(0, 6000) : '';
    const style = `${cfg.voicePersona ? `Voice persona: ${JSON.stringify(cfg.voicePersona)}\n` : ''}${cfg.antiSlopEnabled && cfg.bannedLexicon?.length ? `Never use these phrases: ${cfg.bannedLexicon.join(', ')}\n` : ''}`;
    const brief = `Topic: ${input.topic}\nAudience: ${input.audience || 'general readers'}\nTarget keywords: ${(input.keywords || []).join(', ') || 'none given'}\n${context ? `\nFacts you may use:\n${context}\n` : '\n(No reference facts were provided; stay general and do not state numbers.)\n'}${style}`;

    const outlineRaw = await this.ask(
      `${brief}\nPlan an article of about ${words} words that satisfies the search intent behind the topic.\nReturn strict JSON: {"title":"","slug":"","metaDescription":"under 155 characters","sections":[{"heading":"","points":["",""]}],"faq":["3 real reader questions"],"imageQueries":["2 short photo search phrases"]}\nUse 4 to 6 sections.`,
      input.userId, (r) => (parseModelJson<Outline>(r)?.sections?.length || 0) >= 3);
    const outline = parseModelJson<Outline>(outlineRaw)!;
    const sections = outline.sections.slice(0, 6);

    const parts: string[] = [];
    const done: string[] = [];
    for (const s of sections) {
      let text = await this.ask(
        `${brief}\nArticle title: ${outline.title}\nSections already written: ${done.join('; ') || 'none'}\nWrite ONLY the body of the section "${s.heading}" covering: ${s.points.join('; ')}.\nAbout ${Math.round(words / (sections.length + 2))} words. ${RULES}`,
        input.userId, (r) => r.trim().length > 150 && !r.trim().startsWith('{'));
      if (cfg.antiSlopEnabled) text = (await skillsService.enforceAntiSlop(outline.title, text, cfg.bannedLexicon, input.userId)).body;
      parts.push(`## ${s.heading}\n\n${text.trim()}`);
      done.push(s.heading);
    }

    const intro = (await this.ask(`${brief}\nWrite a 2-paragraph introduction for "${outline.title}" that promises what the sections cover (${done.join(', ')}). ${RULES}`, input.userId, (r) => r.trim().length > 120)).trim();
    const outro = (await this.ask(`${brief}\nWrite a short conclusion (1 paragraph) with one clear next step for "${outline.title}". ${RULES}`, input.userId, (r) => r.trim().length > 60)).trim();

    let faqMd = '';
    if (outline.faq?.length) {
      const faqRaw = await this.ask(`${brief}\nAnswer each question in 2 to 3 sentences. ${RULES}\nQuestions: ${JSON.stringify(outline.faq.slice(0, 4))}\nReturn strict JSON: {"faq":[{"q":"","a":""}]}`, input.userId, (r) => (parseModelJson<any>(r)?.faq?.length || 0) > 0).catch(() => '');
      const faq = faqRaw ? parseModelJson<{ faq: Array<{ q: string; a: string }> }>(faqRaw)?.faq : null;
      if (faq?.length) faqMd = `\n\n## Frequently asked questions\n\n${faq.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}`;
    }

    const body = `${intro}\n\n${parts.join('\n\n')}\n\n${outro}${faqMd}`;
    const slug = String(outline.slug || outline.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72);

    const [published] = await Promise.all([
      prisma.newsletterBroadcast.findMany({ where: { userId: input.userId, status: { not: 'DRAFT' }, slug: { not: null } }, select: { subject: true, slug: true }, orderBy: { createdAt: 'desc' }, take: 40 }),
    ]);
    const internalLinkSuggestions = published
      .map((p) => ({ title: p.subject, slug: p.slug as string, score: overlapScore(`${input.topic} ${outline.title}`, p.subject) }))
      .filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(({ title, slug: s }) => ({ title, slug: s }));

    await planGuardService.consumeAiCredits(input.userId, 3, true);
    logger.info({ userId: input.userId, words: body.split(/\s+/).length }, '[ARTICLE] Generated');
    return {
      subject: outline.title,
      slug: slug || `article-${Date.now()}`,
      excerpt: intro.slice(0, 160),
      seoDescription: String(outline.metaDescription || intro).slice(0, 155),
      body,
      claimsToVerify: findUnverifiedClaims(body, context),
      internalLinkSuggestions,
      imageQueries: (outline.imageQueries || []).slice(0, 2),
    };
  }

  /**
   * Image suggestions for an article: stock photos from Unsplash when UNSPLASH_ACCESS_KEY is set,
   * otherwise (only when `generateImage` is explicitly requested) a context-aware AI-generated image.
   * Failures degrade to an empty list.
   */
  async suggestImages(
    queries: string[],
    opts?: {
      userId?: string;
      generateImage?: boolean;
      context?: { title?: string; summary?: string; audience?: string; niche?: string; keywords?: string[]; brandColors?: string[] };
    }
  ): Promise<Array<{ url: string; alt: string; credit: string; creditUrl: string; creditsUsed?: number }>> {
    const key = process.env.UNSPLASH_ACCESS_KEY;
    if (key && queries.length) {
      try {
        const res = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(queries[0])}&per_page=3&orientation=landscape`, { headers: { Authorization: `Client-ID ${key}` }, signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const data: any = await res.json();
          const stock = (data.results || []).slice(0, 3).map((p: any) => ({ url: p.urls?.regular, alt: p.alt_description || queries[0], credit: p.user?.name || 'Unsplash', creditUrl: `${p.user?.links?.html || 'https://unsplash.com'}?utm_source=midas&utm_medium=referral` }));
          if (stock.length) return stock;
        }
      } catch {}
    }
    if (!opts?.userId || !opts?.generateImage) return [];
    try {
      const image = await imageGenerationService.generate(opts.userId, {
        title: opts.context?.title || queries[0],
        summary: opts.context?.summary,
        sectionHeading: queries[0] && opts.context?.title ? queries[0] : undefined,
        audience: opts.context?.audience,
        niche: opts.context?.niche,
        keywords: [...(opts.context?.keywords || []), ...queries].slice(0, 8),
        brandColors: opts.context?.brandColors,
      });
      return [{ url: image.url, alt: image.alt, credit: 'AI-generated with MIDAS', creditUrl: '', creditsUsed: image.creditsUsed }];
    } catch {
      return [];
    }
  }
}

export const articleService = new ArticleService();
