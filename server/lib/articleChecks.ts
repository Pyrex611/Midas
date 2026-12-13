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
