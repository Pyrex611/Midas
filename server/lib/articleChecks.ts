// Deterministic checks for AI-written articles: surface claims a human must verify before publishing.
const CLAIM = /(\d[\d,.]*\s?(%|percent|x\b|times)|\$\s?\d|\b(19|20)\d{2}\b|according to|studies show|research shows|survey|report(?:s|ed)? (?:that|by)|statistics)/i;

export function findUnverifiedClaims(body: string, sourceContext: string, max = 10): string[] {
  const source = (sourceContext || '').toLowerCase();
  const sentences = String(body || '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
  const flagged: string[] = [];
  for (const s of sentences) {
    if (!CLAIM.test(s)) continue;
    const numbers = s.match(/\d[\d,.]*/g) || [];
    const supported = numbers.length > 0 && numbers.every((n) => source.includes(n.toLowerCase()));
    if (!supported) flagged.push(s.trim().slice(0, 220));
    if (flagged.length >= max) break;
  }
  return flagged;
}

export function overlapScore(a: string, b: string): number {
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-z]{4,}/g) || []);
  const wa = words(a), wb = words(b);
  let n = 0; wa.forEach((w) => { if (wb.has(w)) n++; });
  return n;
}

export interface ArticleReadinessCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn';
  detail: string;
}

export interface ArticleReadiness {
  score: number;
  checks: ArticleReadinessCheck[];
}

/** Pre-publish profile: answer-first opening, table, sourced numbers, FAQ, 3–5 links and clean copy. */
export function evaluatePublishReadiness(input: {
  body: string;
  claimsToVerify?: string[];
  bannedHits?: string[];
}): ArticleReadiness {
  const body = String(input.body || '');
  const claims = input.claimsToVerify || [];
  const bannedHits = input.bannedHits || [];
  const checks: ArticleReadinessCheck[] = [];

  const firstParagraph = body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !block.startsWith('#') && !block.startsWith('|') && !block.startsWith('-'));
  const firstLen = firstParagraph ? firstParagraph.length : 0;
  checks.push({
    id: 'answer-first',
    label: 'Answer first',
    status: firstLen >= 40 && firstLen <= 500 ? 'pass' : 'warn',
    detail:
      firstLen >= 40 && firstLen <= 500
        ? 'Opens with a direct answer in the first paragraph.'
        : 'Open with a one- or two-sentence answer (aim for 40–500 characters).',
  });

  checks.push({
    id: 'verified-claims',
    label: 'Sourced numbers',
    status: claims.length === 0 ? 'pass' : 'warn',
    detail: claims.length === 0 ? 'Every number traces to your knowledge base.' : `${claims.length} claim(s) are not backed by your knowledge base.`,
  });

  const hasTable = /\n\s*\|.+\|\s*\n\s*\|[\s:|-]+\|/.test(body);
  checks.push({
    id: 'table',
    label: 'Table or checklist',
    status: hasTable ? 'pass' : 'warn',
    detail: hasTable ? 'Includes a scannable table.' : 'Add a comparison or checklist table readers can scan.',
  });

  const faqMatch = body.match(/#{2,3}\s*(frequently asked questions|faq)\b/i);
  const faqQuestions = faqMatch ? (body.slice((faqMatch.index || 0)).match(/\n#{3}\s+.+/g) || []).length : 0;
  checks.push({
    id: 'faq',
    label: 'FAQ',
    status: faqQuestions >= 2 ? 'pass' : 'warn',
    detail: faqQuestions >= 2 ? `${faqQuestions} reader questions answered.` : 'Add an FAQ section with at least two real reader questions.',
  });

  const linkCount = (body.match(/\[[^\]]+\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g) || []).length;
  checks.push({
    id: 'internal-links',
    label: 'Links',
    status: linkCount >= 3 && linkCount <= 5 ? 'pass' : 'warn',
    detail: linkCount >= 3 && linkCount <= 5 ? `${linkCount} links included.` : `Found ${linkCount} link(s); aim for 3–5 useful links.`,
  });

  checks.push({
    id: 'clean-copy',
    label: 'Clean copy',
    status: bannedHits.length === 0 ? 'pass' : 'warn',
    detail: bannedHits.length === 0 ? 'No banned phrases found.' : `Remove banned phrases: ${bannedHits.join(', ')}.`,
  });

  const passed = checks.filter((check) => check.status === 'pass').length;
  return { score: Math.round((passed / checks.length) * 100), checks };
}
