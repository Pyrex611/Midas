// Picks the most informative same-site pages to import into a knowledge base.
const PRIORITY = /(about|service|solution|product|pricing|portfolio|work|case|project|team|faq|how|feature|docs?|offer)/i;
const SKIP = /\.(png|jpe?g|gif|svg|webp|ico|css|js|pdf|zip|mp4|xml|json)(\?|$)|^(mailto|tel|javascript):|\/(login|signin|sign-in|signup|cart|checkout|privacy|terms|cookie)/i;

export function pickSiteLinks(html: string, startUrl: string, max: number): string[] {
  const base = new URL(startUrl);
  const seen = new Set<string>([base.origin + base.pathname.replace(/\/$/, '')]);
  const found: string[] = [];
  for (const m of html.matchAll(/<a\s[^>]*href\s*=\s*["']([^"'#]+)["']/gi)) {
    if (SKIP.test(m[1])) continue;
    let u: URL;
    try { u = new URL(m[1], base); } catch { continue; }
    if (u.hostname.replace(/^www\./, '') !== base.hostname.replace(/^www\./, '')) continue;
    const key = u.origin + u.pathname.replace(/\/$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(key);
  }
  const score = (u: string) => (PRIORITY.test(u) ? 0 : 1) * 100 + u.split('/').length;
  return found.sort((a, b) => score(a) - score(b)).slice(0, max);
}
