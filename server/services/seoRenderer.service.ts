import { PLAN_TIERS } from './billing/plans';
import { getDashboardBasePath } from '../lib/urls';
import { emailTemplateService } from './emailTemplate.service';

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ComparisonSpec {
  slug: 'instantly' | 'smartlead' | 'beehiiv' | 'lemlist' | 'woodpecker' | 'mailchimp' | 'convertkit';
  competitorName: string;
  headline: string;
  answerBlock: string;
  rows: Array<{ capability: string; midas: string; competitor: string }>;
}

const COMPARISONS: Record<ComparisonSpec['slug'], ComparisonSpec> = {
  instantly: {
    slug: 'instantly',
    competitorName: 'Instantly.ai',
    headline: 'MIDAS vs Instantly.ai: Unified Outbound & Newsletter Infrastructure',
    answerBlock:
      'MIDAS combines multi-mailbox cold outbound rotation with permission-based Town Crier newsletter channels, Shadow-DOM embed modals, and a native MCP server in one codebase. Unlike Instantly.ai, MIDAS supports bring-your-own Mailgun, Resend, and custom SMTP domains with bounded 5-send sweep pacing and Knowledge Base grounded AI State-Graph replies starting free on Scout.',
    rows: [
      { capability: 'Cold Mailbox Rotation & Warmup Quotas', midas: 'Sender-level warmup + atomic daily slot claims', competitor: 'Multi-inbox rotation' },
      { capability: 'Permission-Based Newsletters & Lead Magnets', midas: 'Built-in Town Crier Gongs + Shadow-DOM embeds', competitor: 'Cold outreach only' },
      { capability: 'Bring-Your-Own ESP (Mailgun / Resend / SMTP)', midas: 'Native AES-256-GCM encrypted EspRouter', competitor: 'SMTP / IMAP mailbox connections' },
      { capability: 'AI Agent Integration (MCP & SDKs)', midas: 'Remote POST /api/mcp + TS/React & Python SDKs', competitor: 'REST API / Webhooks only' },
      { capability: 'Entry Pricing', midas: 'Scout Free Forever (2,000 emails/mo) · Chief $35/mo', competitor: 'Paid plans starting ~$37/mo' },
    ],
  },
  smartlead: {
    slug: 'smartlead',
    competitorName: 'Smartlead.ai',
    headline: 'MIDAS vs Smartlead: Deliverability Guardrails & Developer Ergonomics',
    answerBlock:
      'MIDAS provides Smartlead-grade multi-sender rotation alongside automated 5%-bounce circuit breakers, Apple Mail Privacy Protection open filtering, and Knowledge Base grounded AI objection handling. Beyond cold sales, MIDAS adds Town Crier Gong channels, tracked smart Artifacts, and an authenticated MCP server so developers can automate outbound and audience workflows programmatically.',
    rows: [
      { capability: 'Anti-Burst Sweep Pacing', midas: 'Bounded <=5 sends/tick + 20s sender cooldown + CronLock', competitor: 'Queue scheduling' },
      { capability: 'Bot & Apple MPP Open Filtering', midas: 'Automatic AS714 (17.0.0.0/8) + <4s scanner filtering', competitor: 'Open tracking toggles' },
      { capability: 'Out-of-Office Sequence Freezing', midas: 'AI State-Graph extracts return date (OOO_FROZEN)', competitor: 'OOO reply detection' },
      { capability: 'Embedded Capture Modals & Autoresponders', midas: '1-line widget.js + progressive profiling + Cart Recovery', competitor: 'Not included' },
      { capability: 'Developer Ecosystem', midas: '@midas-aem/client, midas-aem (PyPI), OpenAPI 3.1, MCP', competitor: 'REST API + Webhooks' },
    ],
  },
  beehiiv: {
    slug: 'beehiiv',
    competitorName: 'Beehiiv',
    headline: 'MIDAS vs Beehiiv: Headless Newsletter Gongs + Hosted Web Archives',
    answerBlock:
      'MIDAS Town Crier combines headless, Shadow-DOM embeddable newsletter forms (with match-host color palettes and Cart Recovery) with SEO-indexed hosted Gong web archives and RSS 2.0 feeds. Each Gong isolates sending onto a dedicated brand mailbox, triggers sub-60s welcome autoresponders, and connects natively to B2B outbound sequences.',
    rows: [
      { capability: 'Website Integration Model', midas: 'Shadow-DOM modal/inline embed + match-host palette + Next.js proxy', competitor: 'Hosted portal / iframe embeds' },
      { capability: 'Hosted Archives & RSS 2.0', midas: 'Built-in /g/:handle/:slug pages + RSS 2.0 + JSON-LD', competitor: 'Hosted publication site' },
      { capability: 'Cold B2B Outbound & Behavioral Events', midas: 'Full multi-step Spintax + POST /api/events/track', competitor: 'Not designed for cold outbound' },
      { capability: 'Welcome Autoresponder & Cart Recovery', midas: 'Sub-60s welcome + partial capture recovery engine', competitor: 'Automation workflows (paid tiers)' },
      { capability: 'Programmatic AI Control', midas: 'Remote MCP server + @midas-aem/client + Python SDK', competitor: 'REST API' },
    ],
  },
  lemlist: {
    slug: 'lemlist',
    competitorName: 'lemlist',
    headline: 'MIDAS vs lemlist: Developer-Native Outbound & Audience Infrastructure',
    answerBlock:
      'MIDAS offers lemlist-style personalized outbound sequencing with Spintax and multi-sender rotation while adding developer-first infrastructure: a stateless remote MCP server for Claude Code and Cursor, official TypeScript/React and Python SDKs, Knowledge Base grounded reply handling, and built-in Town Crier newsletter channels starting free on Scout.',
    rows: [
      { capability: 'AI Agent Control (MCP & SDKs)', midas: 'Native Streamable HTTP MCP + @midas-aem/client + PyPI SDK', competitor: 'REST API + Webhooks' },
      { capability: 'Newsletter & Waitlist Capture', midas: 'Built-in Town Crier Gongs + Shadow-DOM embeds + Cart Recovery', competitor: 'Cold outreach only' },
      { capability: 'Automated Domain Circuit Breakers', midas: 'Auto-pauses domains at >=5% bounce or >=0.3% complaint rate', competitor: 'Bounce monitoring' },
      { capability: 'Bring-Your-Own ESP Flexibility', midas: 'Mailgun, Resend (newsletters/events), Custom SMTP', competitor: 'Connected email accounts' },
      { capability: 'Entry Pricing', midas: 'Scout Free Forever (2,000 emails/mo) · Chief $35/mo', competitor: 'Starts ~$55–$69/mo/user' },
    ],
  },
  woodpecker: {
    slug: 'woodpecker',
    competitorName: 'Woodpecker',
    headline: 'MIDAS vs Woodpecker: Paced Outbound + Behavioral Event Automation',
    answerBlock:
      'MIDAS matches Woodpecker on strict agency deliverability protection—atomic sender-level daily quotas, 20-second cooldowns, and OOO sequence freezing—while uniting cold outreach, behavioral SaaS event emails (POST /api/events/track), and Shadow-DOM newsletter capture under one flat workspace tier.',
    rows: [
      { capability: 'Queue Safety & Cooldowns', midas: 'Postgres SKIP LOCKED + CronLock + 20s sender cooldown', competitor: 'Adaptive sending' },
      { capability: 'SaaS Behavioral Event Triggers', midas: 'Native POST /api/events/track + delayed rules', competitor: 'Cold email sequences only' },
      { capability: 'Knowledge Base & Link Health Audit', midas: 'Indexes PDF/DOCX/URLs + live HTTP link check pre-send', competitor: 'Basic deliverability checks' },
      { capability: 'Remote MCP + Hosted Archives', midas: 'Included on all plans (Scout Free onward)', competitor: 'Not available' },
      { capability: 'Agency Domain Scaling', midas: 'Syndicate supports up to 100 domains & 250 senders ($99/mo)', competitor: 'Per-slot / per-addon pricing' },
    ],
  },
  mailchimp: {
    slug: 'mailchimp',
    competitorName: 'Mailchimp',
    headline: 'MIDAS vs Mailchimp: Modern Developer Embeds, Cart Recovery & Outbound',
    answerBlock:
      'MIDAS replaces bloated Mailchimp templates with 1-line Shadow-DOM modals (using write-only midas_pk_ keys and match-host palettes), automatic signup Cart Recovery, Zero-CLI Next.js proxies, and bring-your-own Mailgun/Resend economics—while also giving B2B teams full cold prospecting sequences in the same dashboard.',
    rows: [
      { capability: 'Developer Integration DX', midas: 'export { POST } from "@midas-aem/client/next" + Remote MCP', competitor: 'Legacy REST SDK / heavyweight embeds' },
      { capability: 'Progressive Capture Cart Recovery', midas: 'Built-in email-first Step 1 partial capture + 1-click resume', competitor: 'E-commerce store plugin required' },
      { capability: 'Host-Matching Design', midas: 'Auto-samples host CSS variables & colors in Shadow DOM', competitor: 'Iframe / hardcoded CSS forms' },
      { capability: 'Cold B2B Sales Outreach', midas: 'Native multi-sender rotation & AI State-Graph replies', competitor: 'Strictly prohibited' },
      { capability: 'Free Tier & Pricing Transparency', midas: 'Scout Free (2,000 emails/mo, 1,000 subscribers)', competitor: 'Free tier capped at 500 contacts' },
    ],
  },
  convertkit: {
    slug: 'convertkit',
    competitorName: 'Kit (ConvertKit)',
    headline: 'MIDAS vs Kit (ConvertKit): Headless Gongs, Artifacts & SaaS Events',
    answerBlock:
      'MIDAS gives technical founders and SaaS teams Kit-style subscriber tagging, hosted archives with RSS 2.0 feeds, and sub-60s welcome lead-magnet delivery (via smart Artifact links or MIME attachments), plus programmable behavioral triggers, Remote MCP control, and Shadow-DOM embeds that match any product UI automatically.',
    rows: [
      { capability: 'Lead-Magnet Delivery', midas: 'Tracked {{artifact:slug}} smart links & MIME attachments', competitor: 'Single incentive email file' },
      { capability: 'Product & SaaS Event Emails', midas: 'Native POST /api/events/track + idempotency keys', competitor: 'Basic tag/purchase webhooks' },
      { capability: 'Progressive Form Recovery', midas: 'Captures email on Step 1 & nudges incomplete signups', competitor: 'Submit-only forms' },
      { capability: 'Hosted Pages & Preference Center', midas: 'SSR /g/:handle/:slug + RSS 2.0 + /p/:token cadence UI', competitor: 'Creator profile & broadcasts' },
      { capability: 'AI Agent & MCP Support', midas: 'Built-in Remote MCP + @midas-aem/client + Python SDK', competitor: 'REST API only' },
    ],
  },
};

export class SeoRendererService {
  private dashPath(subPath: string): string {
    const dashBase = getDashboardBasePath();
    const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
    return `${dashBase}${cleanSub}`;
  }

  private wrapPage(options: {
    baseUrl: string;
    path: string;
    title: string;
    description: string;
    schemas: object[];
    bodyHtml: string;
    rssUrl?: string;
    brandTitle?: string;
  }): string {
    const canonical = `${options.baseUrl}${options.path}`;
    const ldJsonScripts = options.schemas
      .map((s) => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`)
      .join('\n  ');
    const signupPath = this.dashPath('/signup');
    const loginPath = this.dashPath('/login');

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(options.title)}</title>
  <meta name="description" content="${esc(options.description)}" />
  <link rel="canonical" href="${esc(canonical)}" />
  <link rel="alternate" type="text/markdown" title="MIDAS LLM Index" href="${esc(options.baseUrl)}/llms.txt" />
  <link rel="alternate" type="text/markdown" title="MIDAS Markdown Docs" href="${esc(options.baseUrl)}/docs.md" />
  ${options.rssUrl ? `<link rel="alternate" type="application/rss+xml" title="${esc(options.title)} RSS" href="${esc(options.rssUrl)}" />` : ''}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${esc(options.brandTitle || 'MIDAS')}" />
  <meta property="og:title" content="${esc(options.title)}" />
  <meta property="og:description" content="${esc(options.description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  ${ldJsonScripts}
  <style>
    :root { --bg: #F3EBF6; --card: #FFFFFF; --royal: #4A2559; --royal-dark: #1F1124; --gold: #D4AF37; --muted: #7A4E7A; }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--royal-dark); line-height: 1.65; }
    header { background: rgba(255,255,255,0.92); backdrop-filter: blur(8px); border-bottom: 1px solid rgba(212,175,55,0.4); padding: 14px 24px; position: sticky; top: 0; z-index: 20; }
    .nav-wrap { max-width: 1140px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .brand { font-weight: 900; font-size: 20px; color: var(--royal); text-decoration: none; letter-spacing: 0.04em; }
    nav { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    nav a { font-size: 13px; font-weight: 700; color: var(--royal); text-decoration: none; }
    nav a:hover { text-decoration: underline; }
    nav a.cta { background: var(--royal); color: #fff; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(212,175,55,0.5); text-decoration: none; }
    nav a.cta:hover { opacity: 0.92; text-decoration: none; }
    main { max-width: 1140px; margin: 0 auto; padding: 36px 24px; }
    .card { background: var(--card); border: 1px solid rgba(212,175,55,0.4); border-radius: 20px; padding: 28px; margin-bottom: 24px; }
    h1 { font-size: 32px; line-height: 1.15; margin: 0 0 12px; color: var(--royal-dark); }
    h2 { font-size: 20px; margin: 0 0 10px; color: var(--royal); }
    h3 { font-size: 16px; margin: 0 0 6px; }
    .answer { background: #FCFAFD; border-left: 4px solid var(--gold); padding: 14px 18px; border-radius: 0 12px 12px 0; font-size: 15px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    .docs-shell { display: grid; grid-template-columns: 240px 1fr; gap: 28px; align-items: start; }
    .docs-toc { position: sticky; top: 84px; background: #fff; border: 1px solid rgba(212,175,55,0.4); border-radius: 16px; padding: 16px; font-size: 12px; }
    .docs-toc a { display: block; padding: 6px 8px; border-radius: 8px; color: var(--royal-dark); text-decoration: none; font-weight: 600; }
    .docs-toc a:hover { background: #F7F1F7; color: var(--royal); }
    .docs-toc .grp { font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin: 12px 0 4px 8px; }
    @media (max-width: 860px) { .docs-shell { grid-template-columns: 1fr; } .docs-toc { position: static; } }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 12px; border-bottom: 1px solid rgba(212,175,55,0.3); }
    th { background: #F7F1F7; color: var(--royal); font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
    pre { background: #1F1124; color: #F7F1F7; padding: 16px; border-radius: 12px; overflow-x: auto; font-size: 12.5px; line-height: 1.55; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 10px; background: var(--royal); color: #fff; font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); cursor: pointer; text-decoration: none; }
    .btn-ghost { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #fff; color: var(--royal); font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); cursor: pointer; text-decoration: none; }
    .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #F7F1F7; color: var(--royal); border: 1px solid rgba(212,175,55,0.4); }
    footer { max-width: 1140px; margin: 0 auto; padding: 24px; border-top: 1px solid rgba(212,175,55,0.35); font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
  </style>
</head>
<body>
  <header>
    <div class="nav-wrap">
      <a class="brand" href="${esc(options.baseUrl)}/">${esc(options.brandTitle || 'MIDAS')}</a>
      <nav>
        <a href="${esc(options.baseUrl)}/deliverability">Deliverability</a>
        <a href="${esc(options.baseUrl)}/deliverability-benchmarks">Benchmarks</a>
        <a href="${esc(options.baseUrl)}/pricing">Pricing</a>
        <a href="${esc(options.baseUrl)}/town-crier">Town Crier</a>
        <a href="${esc(options.baseUrl)}/docs">Docs</a>
        <a href="${esc(options.baseUrl + loginPath)}">Sign In</a>
        <a class="cta" href="${esc(options.baseUrl + signupPath)}">Start Free</a>
      </nav>
    </div>
  </header>
  <main>${options.bodyHtml}</main>
  <footer>
    <span>&copy; 2026 MIDAS Golden Email Infrastructure, By Pyrexx.</span>
    <span>
      <a href="${esc(options.baseUrl)}/vs/instantly">vs Instantly</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/smartlead">vs Smartlead</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/lemlist">vs lemlist</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/woodpecker">vs Woodpecker</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/beehiiv">vs Beehiiv</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/mailchimp">vs Mailchimp</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/convertkit">vs Kit</a>
    </span>
  </footer>
</body>
</html>`;
  }

  private organizationSchema(baseUrl: string) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'MIDAS (Pyrexx)',
      url: baseUrl,
      sameAs: ['https://github.com/Pyrex611/Midas', 'https://www.npmjs.com/package/@midas-aem/client'],
      knowsAbout: ['Email Deliverability', 'Cold Email Infrastructure', 'SPF DKIM DMARC BIMI', 'Newsletter Publishing', 'Model Context Protocol (MCP)'],
    };
  }

  private softwareSchema(baseUrl: string) {
    return {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'MIDAS Autonomous Email & Town Crier Infrastructure',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web, Node.js, Python',
      url: baseUrl,
      offers: Object.values(PLAN_TIERS).map((tier) => ({
        '@type': 'Offer',
        name: tier.displayName,
        price: String(tier.priceUsdMonthly),
        priceCurrency: 'USD',
      })),
    };
  }

  private breadcrumbSchema(baseUrl: string, items: Array<{ name: string; path: string }>) {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: item.name,
        item: `${baseUrl}${item.path}`,
      })),
    };
  }

  public renderWorkspaceDirectoryHtml(options: {
    baseUrl: string;
    handle: string;
    brandName: string;
    gongs: any[];
  }): string {
    const path = `/g/${options.handle}`;
    return this.wrapPage({
      baseUrl: options.baseUrl,
      path,
      brandTitle: options.brandName,
      title: `${options.brandName} Publications | Hosted by MIDAS`,
      description: `Browse public newsletter channels and web archives published by ${options.brandName}.`,
      schemas: [
        this.breadcrumbSchema(options.baseUrl, [
          { name: 'Home', path: '/' },
          { name: options.brandName, path },
        ]),
      ],
      bodyHtml: `
        <section class="card">
          <span class="pill">PUBLICATION DIRECTORY · /${esc(options.handle)}</span>
          <h1 style="margin-top:10px;">${esc(options.brandName)}</h1>
          <p>Select a publication channel below to read past issues, subscribe via email, or follow via RSS 2.0.</p>
        </section>
        <div class="grid">
          ${options.gongs
            .map(
              (g) => `<article class="card">
                <span class="pill">${esc((g.cadence || 'weekly').toUpperCase())}</span>
                <h2 style="margin-top:10px;"><a href="${esc(options.baseUrl)}/g/${esc(options.handle)}/${esc(g.slug)}" style="color:inherit;text-decoration:none;">${esc(g.name)}</a></h2>
                <p style="font-size:13px;opacity:0.8;">${esc(g.description || g.subheadline || '')}</p>
                <a class="btn" href="${esc(options.baseUrl)}/g/${esc(options.handle)}/${esc(g.slug)}">Read &amp; Subscribe &rarr;</a>
              </article>`
            )
            .join('')}
        </div>
      `,
    });
  }

  public renderGongArchiveHtml(options: {
    baseUrl: string;
    canonicalPath: string;
    gong: any;
    brandName: string;
    broadcasts: any[];
  }): string {
    const { baseUrl, canonicalPath, gong, brandName, broadcasts } = options;
    const rssUrl = `${baseUrl}${canonicalPath}/rss.xml`;
    const pubKey = gong.publishableKey || '';

    return this.wrapPage({
      baseUrl,
      path: canonicalPath,
      brandTitle: brandName,
      rssUrl,
      title: `${gong.name} — ${brandName}`,
      description: gong.description || gong.subheadline || `Subscribe to ${gong.name} by ${brandName}.`,
      schemas: [
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: gong.name, path: canonicalPath },
        ]),
      ],
      bodyHtml: `
        <section class="card" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:24px;align-items:center;">
          <div>
            <span class="pill">${esc((gong.cadence || 'weekly').toUpperCase())} EDITION</span>
            <h1 style="margin-top:10px;">${esc(gong.name)}</h1>
            <p>${esc(gong.description || gong.subheadline || 'Subscribe to receive curated insights directly in your inbox.')}</p>
            <p style="font-size:12px;"><a href="${esc(rssUrl)}" style="color:#4A2559;font-weight:700;">RSS 2.0 Feed</a></p>
          </div>
          <div>
            <script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async></script>
            <div
              data-town-crier-embed
              data-key="${esc(pubKey)}"
              data-gong="${esc(gong.slug)}"
              data-layout="card"
              data-theme-mode="${esc(gong.themeMode || 'custom')}"
              data-accent="${esc(gong.accentColor || '#4A2559')}"
              data-bg="${esc(gong.bgColor || '#FFFFFF')}"
              data-text="${esc(gong.textColor || '#1F1124')}"
              data-show-count="true"
              data-fields="email,name,cadence"
              data-headline="${esc(gong.headline || `Join ${gong.name}`)}"
              data-subheadline="${esc(gong.subheadline || 'Get the latest issues in your inbox.')}"
              data-button="${esc(gong.buttonText || 'Subscribe')}"
              data-branding="${gong.showMidasBranding === false ? 'false' : 'true'}">
            </div>
          </div>
        </section>

        <section class="card">
          <h2>Published Issue Archive (${broadcasts.length})</h2>
          ${
            broadcasts.length === 0
              ? '<p style="opacity:0.7;font-size:14px;">No public issues published yet. Subscribe above to receive Issue #1.</p>'
              : broadcasts
                  .map(
                    (b) => `<article style="padding:16px 0;border-bottom:1px solid rgba(212,175,55,0.28);">
                      <p style="font-size:11px;color:#7A4E7A;font-weight:700;margin:0;">${new Date(b.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p>
                      <h3 style="margin:4px 0;"><a href="${esc(baseUrl + canonicalPath)}/issues/${esc(b.id)}" style="color:#1F1124;text-decoration:none;">${esc(b.subject)}</a></h3>
                      <p style="font-size:13px;opacity:0.8;margin:4px 0 8px;">${esc(String(b.body || '').slice(0, 180).replace(/\s+/g, ' '))}...</p>
                      <a href="${esc(baseUrl + canonicalPath)}/issues/${esc(b.id)}" style="font-size:12px;font-weight:700;color:#4A2559;">Read Full Issue &rarr;</a>
                    </article>`
                  )
                  .join('')
          }
        </section>
      `,
    });
  }

  public renderIssuePermalinkHtml(options: {
    baseUrl: string;
    archivePath: string;
    issuePath: string;
    gong: any;
    broadcast: any;
    brandName: string;
    brandInitials?: string | null;
    brandColorHex?: string | null;
    logoUrl?: string | null;
  }): string {
    const { baseUrl, archivePath, issuePath, gong, broadcast, brandName } = options;
    const cleanBody = String(broadcast.body || '')
      .replace(/\{\{firstName\|([^}]+)\}\}/gi, 'there')
      .replace(/\{\{firstName\}\}/gi, 'there')
      .replace(/\{\{name\|([^}]+)\}\}/gi, 'there')
      .replace(/\{\{name\}\}/gi, 'there')
      .replace(/\{\{company\|([^}]+)\}\}/gi, 'your team')
      .replace(/\{\{company\}\}/gi, 'your team')
      .replace(/\{\{senderName\}\}/gi, brandName)
      .replace(/\{([^{}]+?\|[^{}]+?)\}/g, (_, choices) => choices.split('|')[0] || '');

    const wrappedPreview = emailTemplateService.wrapInBrandTemplate(
      cleanBody.replace(/\n/g, '<br/>'),
      {
        brandName,
        brandInitials: options.brandInitials,
        brandColorHex: options.brandColorHex || gong.accentColor,
        logoUrl: options.logoUrl,
        brandingEnabled: true,
        templateStyle: broadcast.templateStyle || gong.templateStyle || 'card',
      }
    );

    const publishedIso = new Date(broadcast.createdAt).toISOString();

    return this.wrapPage({
      baseUrl,
      path: issuePath,
      brandTitle: brandName,
      rssUrl: `${baseUrl}${archivePath}/rss.xml`,
      title: `${broadcast.subject} — ${gong.name}`,
      description: cleanBody.slice(0, 155).replace(/\s+/g, ' '),
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: broadcast.subject,
          datePublished: publishedIso,
          dateModified: publishedIso,
          author: { '@type': 'Organization', name: brandName },
        },
        this.breadcrumbSchema(baseUrl, [
          { name: gong.name, path: archivePath },
          { name: broadcast.subject, path: issuePath },
        ]),
      ],
      bodyHtml: `
        <article class="card">
          <p><a href="${esc(baseUrl + archivePath)}" style="font-size:12px;font-weight:700;color:#4A2559;text-decoration:none;">&larr; Back to ${esc(gong.name)} Archive</a></p>
          <h1>${esc(broadcast.subject)}</h1>
          <p style="font-size:12px;color:#7A4E7A;font-weight:700;">Published ${new Date(broadcast.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })} · ${esc(brandName)}</p>
          <iframe title="Newsletter Issue" srcdoc="${esc(wrappedPreview)}" style="width:100%;min-height:540px;border:1px solid rgba(212,175,55,0.35);border-radius:14px;background:#fff;" sandbox=""></iframe>
        </article>
        <section class="card">
          <h2>Subscribe to ${esc(gong.name)}</h2>
          <script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async></script>
          <div data-town-crier-embed data-key="${esc(gong.publishableKey || '')}" data-gong="${esc(gong.slug)}" data-layout="horizontal" data-fields="email,name"></div>
        </section>
      `,
    });
  }

  public buildRssXml(options: {
    baseUrl: string;
    archivePath: string;
    gong: any;
    brandName: string;
    broadcasts: any[];
  }): string {
    const { baseUrl, archivePath, gong, brandName, broadcasts } = options;
    const channelLink = `${baseUrl}${archivePath}`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(gong.name)} — ${esc(brandName)}</title>
    <link>${esc(channelLink)}</link>
    <description>${esc(gong.description || gong.subheadline || `Updates from ${gong.name}`)}</description>
    <atom:link href="${esc(channelLink)}/rss.xml" rel="self" type="application/rss+xml" />
${broadcasts
  .map((b) => {
    const itemUrl = `${channelLink}/issues/${b.id}`;
    return `    <item>
      <title>${esc(b.subject)}</title>
      <link>${esc(itemUrl)}</link>
      <guid isPermaLink="true">${esc(itemUrl)}</guid>
      <pubDate>${new Date(b.createdAt).toUTCString()}</pubDate>
      <description>${esc(String(b.body || '').slice(0, 600))}</description>
    </item>`;
  })
  .join('\n')}
  </channel>
</rss>`;
  }

  public renderPreferenceCenterHtml(options: {
    baseUrl: string;
    token: string;
    recipient: any;
    gongs: any[];
    subscriptions: any[];
    brandName: string;
    savedMessage?: string | null;
  }): string {
    const { baseUrl, token, recipient, gongs, subscriptions, brandName, savedMessage } = options;
    const activeGongSet = new Set<string>(
      subscriptions.filter((s) => s.status === 'SUBSCRIBED').map((s) => s.gongId)
    );
    if (recipient.gongId && recipient.status === 'SUBSCRIBED' && subscriptions.length === 0) {
      activeGongSet.add(recipient.gongId);
    }

    return this.wrapPage({
      baseUrl,
      path: `/p/${token}`,
      brandTitle: brandName,
      title: `Manage Email Preferences — ${brandName}`,
      description: `Update your newsletter frequency and publication channels for ${brandName}.`,
      schemas: [],
      bodyHtml: `
        <section class="card" style="max-width:620px;margin:0 auto;">
          <span class="pill">SUBSCRIBER PREFERENCE CENTER</span>
          <h1 style="margin-top:10px;font-size:26px;">Manage Your Subscriptions</h1>
          <p style="font-size:13px;color:#7A4E7A;">Subscriber: <strong>${esc(recipient.email)}</strong> · Status: <strong>${esc(recipient.status)}</strong></p>
          ${savedMessage ? `<div style="padding:12px 16px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;color:#065f46;font-weight:700;font-size:13px;margin-bottom:16px;">✓ ${esc(savedMessage)}</div>` : ''}
          <form method="POST" action="${esc(baseUrl)}/p/${esc(token)}" style="display:flex;flex-direction:column;gap:16px;">
            <div>
              <label style="display:block;font-size:11px;font-weight:800;text-transform:uppercase;color:#7A4E7A;margin-bottom:6px;">Display Name</label>
              <input type="text" name="name" value="${esc(recipient.name || '')}" style="width:100%;padding:10px 14px;border-radius:10px;border:1px solid rgba(212,175,55,0.45);font-size:14px;" />
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:800;text-transform:uppercase;color:#7A4E7A;margin-bottom:6px;">Preferred Digest Frequency</label>
              <select name="cadence" style="width:100%;padding:10px 14px;border-radius:10px;border:1px solid rgba(212,175,55,0.45);font-size:14px;background:#fff;">
                ${['daily', 'weekly', 'biweekly', 'monthly']
                  .map((c) => `<option value="${c}" ${recipient.cadence === c ? 'selected' : ''}>${c.charAt(0).toUpperCase() + c.slice(1)}</option>`)
                  .join('')}
              </select>
            </div>
            <div>
              <label style="display:block;font-size:11px;font-weight:800;text-transform:uppercase;color:#7A4E7A;margin-bottom:8px;">Subscribed Channels</label>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${gongs
                  .map(
                    (g) => `<label style="display:flex;align-items:center;gap:10px;padding:12px;border:1px solid rgba(212,175,55,0.35);border-radius:12px;background:#FCFAFD;cursor:pointer;">
                      <input type="checkbox" name="gongIds" value="${esc(g.id)}" ${activeGongSet.has(g.id) && recipient.status !== 'UNSUBSCRIBED' ? 'checked' : ''} />
                      <div>
                        <strong style="font-size:14px;">${esc(g.name)}</strong>
                        <div style="font-size:12px;color:#7A4E7A;">${esc(g.description || `${g.cadence} edition`)}</div>
                      </div>
                    </label>`
                  )
                  .join('')}
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;padding-top:12px;border-top:1px solid rgba(212,175,55,0.3);">
              <button type="submit" name="action" value="save" class="btn">Save Email Preferences</button>
              <button type="submit" name="action" value="unsubscribe_all" class="btn-ghost" style="color:#be123c;border-color:#fda4af;">Unsubscribe from All</button>
            </div>
          </form>
        </section>
      `,
    });
  }

  public renderPricingHtml(baseUrl: string): string {
    const tiers = Object.values(PLAN_TIERS);
    const signupUrl = `${baseUrl}${this.dashPath('/signup')}`;
    return this.wrapPage({
      baseUrl,
      path: '/pricing',
      title: 'MIDAS Pricing — Scout Free Forever, Chief $35/mo, Syndicate $99/mo',
      description: 'Transparent SaaS infrastructure tiers for cold outbound and Town Crier newsletters.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Pricing', path: '/pricing' }]),
      ],
      bodyHtml: `
        <section class="card">
          <span class="pill">FOUNDING OPERATOR PRICING</span>
          <h1 style="margin-top:10px;">MIDAS Infrastructure Pricing</h1>
          <div class="answer">
            MIDAS offers three infrastructure tiers: Scout ($0 forever for 2,000 emails/month, 1 domain, 2 mailboxes, and 2 Gongs), Chief ($35/month founding rate for 15,000 emails/month, 10 domains, autonomous AI auto-replies, and custom tracking CNAMEs), and Syndicate ($99/month for 100,000 emails/month across 100 domains).
          </div>
          <table>
            <thead><tr><th>Plan Tier</th><th>Monthly Price</th><th>Monthly Emails</th><th>Leads / Subscribers</th><th>Domains / Senders / Gongs</th><th>AI Credits / mo</th></tr></thead>
            <tbody>
              ${tiers
                .map(
                  (t) => `<tr><td><strong>${esc(t.displayName)}</strong></td><td>$${t.priceUsdMonthly}/mo${t.priceUsdAnnual ? ` ($${t.priceUsdAnnual}/yr)` : ''}</td><td>${t.monthlyEmails.toLocaleString()}</td><td>${t.maxLeads.toLocaleString()} / ${t.maxSubscribers.toLocaleString()}</td><td>${t.maxDomains} / ${t.maxSenders} / ${t.maxGongs}</td><td>${t.monthlyAiCredits.toLocaleString()} (+ BYO key)</td></tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn" href="${esc(signupUrl)}">Start Free on Scout &rarr;</a>
            <a class="btn-ghost" href="${esc(baseUrl)}/book-demo">Book Architecture Demo</a>
          </div>
        </section>
      `,
    });
  }

  public renderBenchmarksHtml(baseUrl: string): string {
    const publishedDate = '2026-11-29';
    return this.wrapPage({
      baseUrl,
      path: '/deliverability-benchmarks',
      title: 'MIDAS Deliverability Architecture & Pacing Benchmarks (2026)',
      description: 'Engineering benchmarks covering bounded 5-send sweep pacing, 20-second cooldowns, Apple MPP filtering, and 5%/0.3% circuit breakers.',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: 'MIDAS Deliverability Architecture & Pacing Benchmarks',
          datePublished: publishedDate,
          dateModified: publishedDate,
          author: { '@type': 'Organization', name: 'MIDAS Engineering' },
        },
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Deliverability Benchmarks', path: '/deliverability-benchmarks' }]),
      ],
      bodyHtml: `
        <article class="card">
          <p style="font-size:12px;color:#7A4E7A;font-weight:700;">ENGINEERING REPORT · UPDATED ${publishedDate}</p>
          <h1>Deliverability Architecture &amp; Pacing Benchmarks</h1>
          <div class="answer">
            MIDAS enforces strict transport invariants instead of bulk send loops: each cron sweep claims at most 5 emails via PostgreSQL SKIP LOCKED, enforces a 20-second minimum per-sender cooldown, and halts domains automatically at a 5.0% bounce rate or 0.3% spam complaint threshold.
          </div>
          <table>
            <thead><tr><th>Safeguard</th><th>Enforced Threshold</th><th>Operational Effect</th></tr></thead>
            <tbody>
              <tr><td>Bounded Sweep Size</td><td>5 emails / tick (max 10)</td><td>Eliminates burst spikes across Gmail &amp; Microsoft 365 relays</td></tr>
              <tr><td>Per-Sender Cooldown</td><td>20 seconds minimum</td><td>Prevents rapid connection bursts from a single mailbox</td></tr>
              <tr><td>Cart Recovery Cooldown</td><td>14-day per-email cap</td><td>Prevents public form spam-bombing across abandoned sessions</td></tr>
              <tr><td>Domain Circuit Breaker</td><td>&ge; 5.0% bounce or &ge; 0.3% complaint</td><td>Transitions domain to paused_health_risk &amp; fires urgent webhook</td></tr>
              <tr><td>Bot &amp; Apple MPP Filter</td><td>17.0.0.0/8 + &lt;4s + proxy UAs</td><td>Excludes automated scanners from humanOpenCount snapshots</td></tr>
            </tbody>
          </table>
          <p style="margin-top:16px;font-size:13px;">See also: <a href="${esc(baseUrl)}/deliverability" style="color:#4A2559;font-weight:700;">MIDAS Deliverability Architecture Overview &rarr;</a></p>
        </article>
      `,
    });
  }

  public renderComparisonHtml(baseUrl: string, slug: string): string | null {
    const spec = COMPARISONS[slug as ComparisonSpec['slug']];
    if (!spec) return null;
    const signupUrl = `${baseUrl}${this.dashPath('/signup')}`;

    return this.wrapPage({
      baseUrl,
      path: `/vs/${spec.slug}`,
      title: `${spec.headline} | MIDAS`,
      description: spec.answerBlock,
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: `MIDAS vs ${spec.competitorName}`, path: `/vs/${spec.slug}` }]),
      ],
      bodyHtml: `
        <section class="card">
          <h1>${esc(spec.headline)}</h1>
          <div class="answer">${esc(spec.answerBlock)}</div>
          <table>
            <thead><tr><th>Capability</th><th>MIDAS</th><th>${esc(spec.competitorName)}</th></tr></thead>
            <tbody>
              ${spec.rows.map((r) => `<tr><td><strong>${esc(r.capability)}</strong></td><td>${esc(r.midas)}</td><td>${esc(r.competitor)}</td></tr>`).join('')}
            </tbody>
          </table>
          <div style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn" href="${esc(signupUrl)}">Switch to MIDAS Free &rarr;</a>
            <a class="btn-ghost" href="${esc(baseUrl)}/book-demo">Book Migration Demo</a>
          </div>
        </section>
      `,
    });
  }

  public renderDocsHtml(baseUrl: string): string {
    const dashUrl = `${baseUrl}${this.dashPath('/')}`;
    return this.wrapPage({
      baseUrl,
      path: '/docs',
      title: 'MIDAS Developer Documentation — SDKs, Publishable Keys, MCP & Behavioral Events',
      description: 'Complete developer manual for @midas-aem/client, Zero-CLI Next.js proxy, midas_pk_ Shadow-DOM embeds, Cart Recovery, Behavioral Events API, REST endpoints, and Remote MCP.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Developer Docs', path: '/docs' }]),
      ],
      bodyHtml: `
        <div class="docs-shell">
          <aside class="docs-toc">
            <div class="grp">Getting Started</div>
            <a href="#overview">Architecture Overview</a>
            <a href="#env-vars">Environment Variables</a>
            <a href="#auth-planes">Auth Planes &amp; Scopes</a>
            <a href="#ts-sdk">Node / TS SDK &amp; Sandbox</a>
            <a href="#python-sdk">Python SDK (midas-aem)</a>
            <div class="grp">Town Crier &amp; Embeds</div>
            <a href="#widget">HTML Widget &amp; Palettes</a>
            <a href="#nextjs-proxy">Next.js Proxy &amp; React</a>
            <a href="#progressive">Progressive Profiling &amp; Recovery</a>
            <a href="#hosted">Hosted Archives, RSS &amp; /p</a>
            <div class="grp">REST API &amp; AI Agents</div>
            <a href="#events">Behavioral Events API</a>
            <a href="#outbound">Campaigns, Leads &amp; Artifacts</a>
            <a href="#workspace">Domains, KB &amp; Inbox</a>
            <a href="#mcp">Remote MCP &amp; Discovery</a>
            <a href="#webhooks">Webhooks &amp; HMAC</a>
            <a href="#cli">CLI &amp; Status Codes</a>
          </aside>

          <div>
            <section id="overview" class="card">
              <span class="pill">DEVELOPER REFERENCE · v3.4</span>
              <h1 style="margin-top:10px;">MIDAS Developer Documentation</h1>
              <div class="answer">
                Integrate MIDAS via write-only Gong Publishable Keys (<code>midas_pk_...</code>), the Zero-CLI <code>@midas-aem/client/next</code> App Router proxy, the Python SDK (<code>midas-aem</code>), Behavioral Events API (<code>POST /api/events/track</code>), scoped REST APIs, or the stateless Streamable HTTP MCP server at <code>${esc(baseUrl)}/api/mcp</code>.
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <a class="btn" href="${esc(dashUrl)}">Open Dashboard &rarr;</a>
                <a class="btn-ghost" href="${esc(baseUrl)}/docs.md">Markdown (/docs.md)</a>
                <a class="btn-ghost" href="${esc(baseUrl)}/openapi.json">OpenAPI 3.1</a>
                <a class="btn-ghost" href="${esc(baseUrl)}/llms.txt">llms.txt</a>
              </div>
            </section>

            <section id="env-vars" class="card">
              <h2>Environment Variable Matrix</h2>
              <table>
                <thead><tr><th>Variable</th><th>Exposure</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>MIDAS_API_KEY</code></td><td><strong>Server-Only Secret</strong></td><td>Scoped secret key (<code>midas_live_...</code>) for SDKs, Next.js proxy, Events, MCP &amp; CLI.</td></tr>
                  <tr><td><code>MIDAS_PUBLISHABLE_KEY</code></td><td><strong>Browser Safe</strong></td><td>Per-Gong write-only key (<code>midas_pk_...</code>) for HTML/Webflow/Vite embeds.</td></tr>
                  <tr><td><code>MIDAS_BASE_URL</code></td><td>Server / Client</td><td>Target MIDAS host (<code>${esc(baseUrl)}</code>).</td></tr>
                  <tr><td><code>MIDAS_WEBHOOK_SECRET</code></td><td><strong>Server-Only Secret</strong></td><td>Signing secret (<code>whsec_...</code>) to verify <code>X-Midas-Signature</code>.</td></tr>
                </tbody>
              </table>
            </section>

            <section id="auth-planes" class="card">
              <h2>Auth Planes &amp; Permission Scopes</h2>
              <table>
                <thead><tr><th>Plane</th><th>Credential</th><th>Authorized Surfaces</th></tr></thead>
                <tbody>
                  <tr><td>Publishable Gong Key</td><td><code>Bearer midas_pk_...</code></td><td>Single-contact <code>POST /api/public/town-crier/subscribe</code> &amp; <code>/capture-partial</code>, plus <code>GET /gongs/:key/config</code> &amp; <code>/count</code>. Rejects bulk/campaigns/private routes.</td></tr>
                  <tr><td>Secret API Key</td><td><code>Bearer midas_live_...</code></td><td><code>/api/campaigns/*</code>, <code>/api/leads/*</code>, <code>/api/artifacts/*</code>, <code>/api/sandbox/*</code>, <code>/api/domains/*</code>, <code>/api/knowledge/*</code>, <code>/api/inbox/*</code>, <code>/api/events/*</code>, <code>/api/public/town-crier/*</code>, <code>/api/mcp</code>.</td></tr>
                </tbody>
              </table>
              <p style="font-size:12px;color:#7A4E7A;margin-top:10px;">
                Scopes: <code>*</code>, <code>campaigns:read|write|*</code>, <code>leads:read|write|*</code>, <code>town_crier:read|write|send|*</code>, <code>events:read|write|*</code>, <code>domains:read|write|*</code>, <code>knowledge:read|write|*</code>, <code>inbox:read|write|*</code>, <code>analytics:read</code>.
              </p>
            </section>

            <section id="ts-sdk" class="card">
              <h2>Node.js / TypeScript SDK (<code>@midas-aem/client</code> v1.3)</h2>
              <pre>npm install @midas-aem/client
npx @midas-aem/client init</pre>
              <pre>import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient({
  apiKey: process.env.MIDAS_API_KEY,
  baseUrl: '${esc(baseUrl)}',
});

await midas.sendSandboxTest({ subject: 'Hello from MIDAS' });
await midas.subscribe({ email: 'alex@acme.com', gongId: 'weekly-alpha', cadence: 'weekly' });
await midas.trackEvent({ email: 'alex@acme.com', eventName: 'trial.expiring', properties: { daysLeft: 3 } });
await midas.dispatchCampaign('campaign_cuid_123');</pre>
            </section>

            <section id="python-sdk" class="card">
              <h2>Python SDK (<code>midas-aem</code>)</h2>
              <pre>pip install midas-aem

from midas_aem import MidasClient, AsyncMidasClient, verify_webhook_signature

client = MidasClient(api_key="midas_live_...", base_url="${esc(baseUrl)}")
client.subscribe(email="lead@acme.com", name="Alex Mercer", gong_id="weekly-alpha")
client.send_sandbox_test()</pre>
            </section>

            <section id="widget" class="card">
              <h2>HTML Drop-In Widget, Palettes &amp; Typo Guard</h2>
              <pre>&lt;script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async&gt;&lt;/script&gt;

&lt;button
  data-town-crier-modal
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="weekly-alpha"
  data-theme-mode="match-host"
  data-progressive-steps="true"
  data-show-count="true"&gt;
  Subscribe
&lt;/button&gt;

&lt;div data-town-crier-embed data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-layout="horizontal"&gt;&lt;/div&gt;</pre>
            </section>

            <section id="nextjs-proxy" class="card">
              <h2>Zero-CLI Next.js Proxy &amp; React SDK</h2>
              <pre>// 1. app/api/midas/subscribe/route.ts
export { POST } from '@midas-aem/client/next';

// 2. components/SubscribeCTA.tsx
'use client';
import { MidasModal, MidasEmbed } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    &lt;MidasModal endpoint="/api/midas/subscribe" gongId="weekly-alpha" themeMode="match-host"&gt;
      Subscribe
    &lt;/MidasModal&gt;
  );
}</pre>
            </section>

            <section id="progressive" class="card">
              <h2>Progressive Profiling &amp; Cart Recovery</h2>
              <p style="font-size:13px;">Anchor <code>email</code> first and pass <code>data-progressive-steps="true"</code>. On blur, step continuation, or tab close (<code>pagehide</code>), partial entries checkpoint to <code>POST /api/public/town-crier/capture-partial</code>. Abandoned captures receive a 1-click completion nudge (14-day cooldown per email).</p>
            </section>

            <section id="hosted" class="card">
              <h2>Hosted Gong Pages, RSS 2.0 &amp; Self-Serve Preferences</h2>
              <table>
                <thead><tr><th>Endpoint</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>GET /g/:handle</code> &amp; <code>/g/:handle/:gongSlug</code></td><td>Public newsletter directory, subscribe form &amp; issue archive</td></tr>
                  <tr><td><code>GET /g/:handle/:gongSlug/issues/:id</code></td><td>SEO-indexed permalink with Article JSON-LD</td></tr>
                  <tr><td><code>GET /g/:handle/:gongSlug/rss.xml</code></td><td>RSS 2.0 syndication feed</td></tr>
                  <tr><td><code>GET | POST /p/:token</code></td><td>Self-serve subscriber cadence &amp; channel preference center</td></tr>
                </tbody>
              </table>
            </section>

            <section id="events" class="card">
              <h2>Behavioral &amp; Transactional Events API</h2>
              <pre>curl -X POST "${esc(baseUrl)}/api/events/track" \\
  -H "Authorization: Bearer midas_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"founder@acme.com","eventName":"trial.started","idempotencyKey":"tr_1","properties":{"plan":"Chief"}}'</pre>
            </section>

            <section id="outbound" class="card">
              <h2>Campaigns, Leads &amp; Artifacts REST API</h2>
              <table>
                <thead><tr><th>Endpoint</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>GET / POST /api/campaigns</code></td><td>List sequences or create one (supports <code>Idempotency-Key</code>)</td></tr>
                  <tr><td><code>POST /api/campaigns/:id/leads</code> &amp; <code>/dispatch-now</code></td><td>Attach owned leads &amp; trigger bounded &le;5-send sweep</td></tr>
                  <tr><td><code>POST /api/leads/upload</code> &amp; <code>POST /api/leads/:id/enrich</code></td><td>CSV/XLSX ingestion &amp; B2B domain enrichment</td></tr>
                  <tr><td><code>POST /api/artifacts/link</code> &amp; <code>/upload</code></td><td>Create tracked <code>{{artifact:slug}}</code> links or MIME attachments</td></tr>
                  <tr><td><code>POST /api/sandbox/test-send</code></td><td>Zero-Setup Sandbox test email to account owner email</td></tr>
                </tbody>
              </table>
            </section>

            <section id="workspace" class="card">
              <h2>Domains, Knowledge Base &amp; Inbox REST API</h2>
              <table>
                <thead><tr><th>Endpoint</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>GET / POST /api/domains</code> &amp; <code>/:id/dns-inspect</code></td><td>Connect Mailgun/Resend/SMTP domains &amp; run SPF/DKIM/DMARC checks</td></tr>
                  <tr><td><code>GET /api/knowledge</code> &amp; <code>POST /api/knowledge/bases</code></td><td>Manage Knowledge Bases (URL scrapes, playbooks, PDF/DOCX/MD)</td></tr>
                  <tr><td><code>GET /api/inbox</code> &amp; <code>POST /api/inbox/:leadId/reply</code></td><td>Read unified threads filtered by domain/sender &amp; reply</td></tr>
                </tbody>
              </table>
            </section>

            <section id="mcp" class="card">
              <h2>Remote MCP Server &amp; AI Agent Discovery</h2>
              <p style="font-size:13px;">Stateless Streamable HTTP JSON-RPC 2.0 endpoint: <code>POST ${esc(baseUrl)}/api/mcp</code> (<code>Authorization: Bearer midas_live_...</code>).</p>
              <pre>{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_KEY",
        "MIDAS_BASE_URL": "${esc(baseUrl)}"
      }
    }
  }
}</pre>
            </section>

            <section id="webhooks" class="card">
              <h2>Webhooks &amp; HMAC-SHA256 Verification</h2>
              <p style="font-size:13px;">Events: <code>lead.replied</code>, <code>gong.subscribed</code>, <code>gong.abandoned</code>, <code>event.tracked</code>, <code>deliverability.circuit_tripped</code>, <code>deal.booked</code>. Verify <code>X-Midas-Signature</code> via <code>MidasClient.verifyWebhookSignature(rawBody, sig, secret)</code>.</p>
            </section>

            <section id="cli" class="card">
              <h2>CLI &amp; HTTP Status Codes</h2>
              <pre>npx @midas-aem/client init
MIDAS_API_KEY=midas_live_... npx @midas-aem/client mcp
node cli/midas.js stats</pre>
              <p style="font-size:12px;color:#7A4E7A;">Status codes: <code>400</code> validation/blocklist, <code>401</code> invalid key/token, <code>403</code> missing scope or PlanGuard limit, <code>409</code> duplicate/idempotency conflict, <code>413</code> &gt;16KB metadata, <code>429</code> rate/quota cap, <code>503</code> 15s upstream timeout.</p>
            </section>
          </div>
        </div>
      `,
    });
  }

  public buildRobotsTxt(baseUrl: string): string {
    const dashBase = getDashboardBasePath();
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /p/',
    ];
    if (dashBase) lines.push(`Disallow: ${dashBase}/`);
    lines.push('', `Sitemap: ${baseUrl}/sitemap.xml`);
    return lines.join('\n');
  }

  public buildSitemapXml(baseUrl: string, dynamicPaths: string[] = []): string {
    const today = new Date().toISOString().split('T')[0];
    const staticUrls = [
      { path: '/', priority: '1.0', freq: 'weekly' },
      { path: '/pricing', priority: '0.9', freq: 'weekly' },
      { path: '/deliverability-benchmarks', priority: '0.8', freq: 'monthly' },
      { path: '/docs', priority: '0.9', freq: 'weekly' },
      { path: '/vs/instantly', priority: '0.8', freq: 'monthly' },
      { path: '/vs/smartlead', priority: '0.8', freq: 'monthly' },
      { path: '/vs/lemlist', priority: '0.8', freq: 'monthly' },
      { path: '/vs/woodpecker', priority: '0.8', freq: 'monthly' },
      { path: '/vs/beehiiv', priority: '0.8', freq: 'monthly' },
      { path: '/vs/mailchimp', priority: '0.8', freq: 'monthly' },
      { path: '/vs/convertkit', priority: '0.8', freq: 'monthly' },
      ...dynamicPaths.map((p) => ({ path: p, priority: '0.7', freq: 'weekly' })),
    ];

    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticUrls
  .map(
    (u) => `  <url>
    <loc>${esc(baseUrl + u.path)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;
  }

  public buildLlmsTxt(baseUrl: string): string {
    return `# MIDAS — Golden Email & Audience Infrastructure

> Dual-engine email infrastructure combining deliverability-protected cold B2B sequences with Town Crier Gong newsletters, write-only Publishable Keys (midas_pk_), Cart Recovery, Hosted Web Archives + RSS 2.0, Behavioral Events API, and Remote MCP.

## Core Documentation & Machine Specs
- [Full Markdown Documentation](${baseUrl}/docs.md): Complete SDK, Zero-CLI Next.js Proxy, widget, Cart Recovery, Behavioral Events, and MCP reference.
- [OpenAPI 3.1 Specification](${baseUrl}/openapi.json): REST API schema for Bearer midas_live_ and midas_pk_ integrations.
- [Full Combined LLM Context](${baseUrl}/llms-full.txt): Single-file technical manual for coding agents.

## Public Overview & Comparisons
- [Platform Overview](${baseUrl}/): Dual-engine architecture summary.
- [Pricing & Quotas](${baseUrl}/pricing): Scout ($0), Chief ($35/mo), and Syndicate ($99/mo).
- [Deliverability Benchmarks](${baseUrl}/deliverability-benchmarks): Bounded 5-send sweeps, 20s cooldowns, Apple MPP filtering, and circuit breakers.
- [Comparisons](${baseUrl}/vs/instantly): Also available at /vs/smartlead, /vs/lemlist, /vs/woodpecker, /vs/beehiiv, /vs/mailchimp, /vs/convertkit.

## Remote MCP & SDKs
- Remote MCP Endpoint: \`POST ${baseUrl}/api/mcp\` (\`Authorization: Bearer midas_live_...\`)
- Stdio MCP Bridge: \`MIDAS_API_KEY=midas_live_... npx @midas-aem/client mcp\`
- Node/React/Next.js SDK: \`npm install @midas-aem/client\`
- Python SDK: \`pip install midas-aem\`
`;
  }

  public buildDocsMarkdown(baseUrl: string): string {
    return `# MIDAS Developer Manual (v3.4)

Base URL: \`${baseUrl}\`
- Secret Server Key: \`Authorization: Bearer midas_live_YOUR_SECRET_KEY\`
- Publishable Browser Key: \`Authorization: Bearer midas_pk_YOUR_GONG_KEY\` (write-only single-contact ingestion pinned to 1 Gong)

## Environment Variables
- \`MIDAS_API_KEY\`: Server-only secret key (\`midas_live_...\`)
- \`MIDAS_PUBLISHABLE_KEY\`: Public browser key (\`midas_pk_...\`)
- \`MIDAS_BASE_URL\`: Target MIDAS host (\`${baseUrl}\`)
- \`MIDAS_WEBHOOK_SECRET\`: Webhook signing secret (\`whsec_...\`)

## 1. Zero-CLI Next.js Proxy & SDK
\`\`\`typescript
// app/api/midas/subscribe/route.ts
export { POST } from '@midas-aem/client/next';
\`\`\`

\`\`\`typescript
import { MidasClient } from '@midas-aem/client';
const midas = new MidasClient();
await midas.subscribe({ email: 'alex@acme.com', gongId: 'weekly-alpha', cadence: 'weekly' });
await midas.trackEvent({ email: 'alex@acme.com', eventName: 'trial.started', properties: { plan: 'chief' } });
\`\`\`

## 2. Town Crier Public Endpoints & Hosted Pages
- \`GET /api/public/town-crier/gongs/:key/config\` & \`/count\`: Live Gong palette/config & zero-PII subscriber count.
- \`POST /api/public/town-crier/subscribe\` (\`midas_pk_\` or \`midas_live_\`): Subscribe contact + trigger welcome autoresponder + cross-engine cold pause.
- \`POST /api/public/town-crier/capture-partial\` (\`midas_pk_\` or \`midas_live_\`): Partial progressive capture for Cart Recovery.
- \`GET /api/public/town-crier/recover/:resumeToken?complete=1\`: 1-click Cart Recovery completion.
- \`GET /api/public/town-crier/subscribers/status\` & \`PATCH /subscribers/preferences\` (\`midas_live_\`).
- \`GET /g/:handle/:gongSlug\`, \`/issues/:broadcastId\`, \`/rss.xml\`, \`GET|POST /p/:token\`.

## 3. Open Scoped APIs (\`midas_live_\` OR Session JWT)
- \`/api/campaigns/*\` (\`campaigns:read|write\`)
- \`/api/leads/*\` (\`leads:read|write\`)
- \`/api/artifacts/*\` (\`campaigns:read|write\`)
- \`/api/sandbox/*\` (\`campaigns:read|write\`)
- \`/api/domains/*\` (\`domains:read|write\`)
- \`/api/knowledge/*\` (\`knowledge:read|write\`)
- \`/api/inbox/*\` (\`inbox:read|write\`)
- \`/api/events/track\` & \`/api/events/rules\` (\`events:read|write\`)
- \`POST /api/mcp\` (Stateless Streamable HTTP JSON-RPC 2.0)
`;
  }

  public buildLlmsFullTxt(baseUrl: string): string {
    return `${this.buildLlmsTxt(baseUrl)}\n\n---\n\n${this.buildDocsMarkdown(baseUrl)}`;
  }

  public buildOpenApiSpec(baseUrl: string): object {
    return {
      openapi: '3.1.0',
      info: {
        title: 'MIDAS Autonomous Email & Town Crier API',
        version: '3.4.0',
        description: 'Deliverability-first outbound sequences, Town Crier Gong newsletters, Cart Recovery, Behavioral Events API, Hosted Archives, and Remote MCP.',
      },
      servers: [{ url: baseUrl }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', description: 'Secret key (midas_live_...) or Publishable key (midas_pk_...)' },
        },
      },
      security: [{ bearerAuth: [] }],
      paths: {
        '/api/public/town-crier/subscribe': { post: { summary: 'Subscribe contact (midas_pk_ or midas_live_)', responses: { '201': { description: 'Subscribed' } } } },
        '/api/public/town-crier/capture-partial': { post: { summary: 'Checkpoint partial progressive capture', responses: { '200': { description: 'Captured' } } } },
        '/api/public/town-crier/subscribers/status': { get: { summary: 'Check subscriber status & Gongs (midas_live_)', responses: { '200': { description: 'Status' } } } },
        '/api/public/town-crier/subscribers/preferences': { patch: { summary: 'Update subscriber cadence & Gongs (midas_live_)', responses: { '200': { description: 'Updated' } } } },
        '/api/events/track': { post: { summary: 'Track behavioral event and trigger transactional/campaign rules', responses: { '201': { description: 'Processed' } } } },
        '/api/events/rules': { get: { summary: 'List trigger rules', responses: { '200': { description: 'Rules' } } }, post: { summary: 'Create trigger rule', responses: { '201': { description: 'Created' } } } },
        '/api/domains': { get: { summary: 'List domains (domains:read)', responses: { '200': { description: 'Domains' } } } },
        '/api/knowledge': { get: { summary: 'List Knowledge Bases (knowledge:read)', responses: { '200': { description: 'Knowledge Bases' } } } },
        '/api/inbox': { get: { summary: 'List inbox threads (inbox:read)', responses: { '200': { description: 'Threads' } } } },
        '/api/campaigns': { get: { summary: 'List campaigns', responses: { '200': { description: 'Campaigns' } } }, post: { summary: 'Create campaign', responses: { '201': { description: 'Created' } } } },
        '/api/mcp': { post: { summary: 'Stateless Streamable HTTP MCP JSON-RPC 2.0', responses: { '200': { description: 'JSON-RPC' } } } },
      },
    };
  }
}

export const seoRendererService = new SeoRendererService();