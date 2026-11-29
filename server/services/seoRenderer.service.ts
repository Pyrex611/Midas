import { PLAN_TIERS } from './billing/plans';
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
      'MIDAS combines multi-mailbox cold outbound rotation with permission-based Town Crier newsletter channels, Shadow DOM embed modals, and a native remote MCP server in one platform. Unlike Instantly.ai, MIDAS supports bring-your-own Mailgun, Resend, and custom SMTP domains with bounded 5-send sweep pacing and Knowledge Base grounded AI State-Graph replies starting free on Scout.',
    rows: [
      { capability: 'Cold Mailbox Rotation & Warmup Quotas', midas: 'Sender-level warmup + atomic daily slot claims', competitor: 'Multi-inbox rotation' },
      { capability: 'Permission-Based Newsletters & Lead Magnets', midas: 'Built-in Town Crier Gongs + Shadow-DOM embeds', competitor: 'Cold outreach only' },
      { capability: 'Bring-Your-Own ESP (Mailgun / Resend / SMTP)', midas: 'Native AES-256-GCM encrypted EspRouter', competitor: 'SMTP / IMAP mailbox connections' },
      { capability: 'AI Agent Integration (MCP & SDKs)', midas: 'Remote POST /api/mcp + @midas-aem/client + Python SDK', competitor: 'REST API / Webhooks only' },
      { capability: 'Entry Pricing', midas: 'Scout Free Forever (2,000 emails/mo) · Chief $35/mo', competitor: 'Paid plans starting ~$37/mo' },
    ],
  },
  smartlead: {
    slug: 'smartlead',
    competitorName: 'Smartlead.ai',
    headline: 'MIDAS vs Smartlead: Deliverability Guardrails & Developer Ergonomics',
    answerBlock:
      'MIDAS provides Smartlead-grade multi-sender rotation alongside automated 5%-bounce circuit breakers, Apple Mail Privacy Protection open filtering, and Knowledge Base grounded AI objection handling. Beyond cold sales, MIDAS adds Town Crier Gong channels, Shadow DOM embeds, tracked Artifacts, and a remote MCP server so developers and AI agents can automate outbound and audience workflows programmatically.',
    rows: [
      { capability: 'Anti-Burst Sweep Pacing', midas: 'Bounded <=5 sends/tick + 20s sender cooldown + CronLock', competitor: 'Queue scheduling' },
      { capability: 'Bot & Apple MPP Open Filtering', midas: 'Automatic AS714 (17.0.0.0/8) + <4s scanner filtering', competitor: 'Open tracking toggles' },
      { capability: 'Out-of-Office Sequence Freezing', midas: 'AI State-Graph extracts return date (OOO_FROZEN)', competitor: 'OOO reply detection' },
      { capability: 'Embedded Capture Modals & Autoresponders', midas: '1-line Shadow DOM widget.js + Cart Recovery', competitor: 'Not included' },
      { capability: 'Developer Ecosystem', midas: '@midas-aem/client, midas-aem (PyPI), OpenAPI 3.1, MCP', competitor: 'REST API + Webhooks' },
    ],
  },
  beehiiv: {
    slug: 'beehiiv',
    competitorName: 'Beehiiv',
    headline: 'MIDAS vs Beehiiv: Headless Shadow-DOM Newsletters + Hosted Archives',
    answerBlock:
      'MIDAS Town Crier combines headless, Shadow-DOM embeddable newsletter modals (with match-host color palettes, Next.js App Router proxy, and Cart Recovery) with SEO-indexed hosted Gong web archives and RSS 2.0 feeds. Each Gong isolates sending onto a dedicated brand mailbox, triggers sub-60s welcome autoresponders, and connects natively to B2B outbound sequences.',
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
      'MIDAS offers lemlist-style personalized outbound sequencing with Spintax and multi-sender rotation while adding developer-first infrastructure: a remote MCP server for Claude Code and Cursor, official TypeScript/React and Python SDKs, Knowledge Base grounded reply handling, and built-in Town Crier newsletter channels starting free on Scout.',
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
      .map((s) => `<script type="application/ld+json">${JSON.stringify(s)}</script>`)
      .join('\n  ');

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
  <meta property="og:image" content="${esc(options.baseUrl)}/og.png" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  <meta name="twitter:image" content="${esc(options.baseUrl)}/og.png" />
  ${ldJsonScripts}
  <style>
    :root { --bg: #F3EBF6; --card: #FFFFFF; --royal: #4A2559; --royal-dark: #1F1124; --gold: #D4AF37; --muted: #7A4E7A; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--royal-dark); line-height: 1.65; }
    header { background: #fff; border-bottom: 1px solid rgba(212,175,55,0.4); padding: 16px 24px; position: sticky; top: 0; z-index: 50; }
    .nav-wrap { max-width: 1140px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .brand { font-weight: 900; font-size: 20px; color: var(--royal); text-decoration: none; letter-spacing: 0.04em; }
    nav a { margin-left: 16px; font-size: 13px; font-weight: 700; color: var(--royal); text-decoration: none; }
    nav a.cta { background: var(--royal); color: #fff; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(212,175,55,0.5); }
    main { max-width: 1140px; margin: 0 auto; padding: 36px 24px; }
    .docs-layout { display: grid; grid-template-columns: 240px 1fr; gap: 24px; align-items: start; }
    @media (max-width: 860px) { .docs-layout { grid-template-columns: 1fr; } }
    .docs-sidebar { background: #fff; border: 1px solid rgba(212,175,55,0.4); border-radius: 18px; padding: 18px; position: sticky; top: 84px; }
    .docs-sidebar a { display: block; padding: 8px 10px; border-radius: 8px; font-size: 13px; font-weight: 700; color: var(--royal-dark); text-decoration: none; }
    .docs-sidebar a.active, .docs-sidebar a:hover { background: #F7F1F7; color: var(--royal); }
    .card { background: var(--card); border: 1px solid rgba(212,175,55,0.4); border-radius: 20px; padding: 28px; margin-bottom: 22px; box-shadow: 0 4px 20px -2px rgba(31,17,36,0.05); }
    h1 { font-size: 30px; line-height: 1.15; margin: 0 0 12px; color: var(--royal-dark); }
    h2 { font-size: 20px; margin: 0 0 10px; color: var(--royal); }
    h3 { font-size: 16px; margin: 0 0 6px; }
    .answer { background: #FCFAFD; border-left: 4px solid var(--gold); padding: 14px 18px; border-radius: 0 12px 12px 0; font-size: 15px; margin-bottom: 18px; line-height: 1.6; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 12px; border-bottom: 1px solid rgba(212,175,55,0.3); }
    th { background: #F7F1F7; color: var(--royal); font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
    pre { background: #1F1124; color: #F7F1F7; padding: 16px; border-radius: 12px; overflow-x: auto; font-size: 13px; line-height: 1.5; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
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
        <a href="${esc(options.baseUrl)}/">Home</a>
        <a href="${esc(options.baseUrl)}/playground">Playground</a>
        <a href="${esc(options.baseUrl)}/deliverability">Deliverability</a>
        <a href="${esc(options.baseUrl)}/pricing">Pricing</a>
        <a href="${esc(options.baseUrl)}/docs">Docs</a>
        <a class="cta" href="${esc(options.baseUrl)}/dashboard/signup">Start Free</a>
      </nav>
    </div>
  </header>
  <main>${options.bodyHtml}</main>
  <footer>
    <span>&copy; 2026 MIDAS Autonomous Email Infrastructure · Pyrexx</span>
    <span>
      <a href="${esc(options.baseUrl)}/docs/mcp-server">MCP Server</a> &middot;
      <a href="${esc(options.baseUrl)}/docs/shadow-dom-embeds">Shadow DOM SDK</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/instantly">vs Instantly</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/smartlead">vs Smartlead</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/beehiiv">vs Beehiiv</a> &middot;
      <a href="${esc(options.baseUrl)}/llms.txt">llms.txt</a>
    </span>
  </footer>
</body>
</html>`;
  }

  private organizationSchema(baseUrl: string) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'MIDAS (Pyrexx Technologies Inc.)',
      url: baseUrl,
      sameAs: [
        'https://github.com/Pyrex611/Midas',
        'https://github.com/PyrexxAI/midas-mcp',
        'https://github.com/PyrexxAI/midas-python',
        'https://www.npmjs.com/package/@midas-aem/client',
        'https://pypi.org/project/midas-aem/',
      ],
      knowsAbout: [
        'Cold Email Infrastructure',
        'Model Context Protocol (MCP) Server',
        'Shadow DOM Newsletter Embeds',
        'Email Deliverability',
        'SPF DKIM DMARC BIMI',
      ],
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
      featureList: [
        'Model Context Protocol (MCP) Remote & Stdio Server',
        'Shadow DOM Newsletter & Signup Modal Embeds (@midas-aem/client)',
        'Multi-Mailbox Cold Email Sequence Rotation & Warmup',
        'AI Reply Triage & Out-of-Office Sequence Freezing',
        'Behavioral Transactional Email Triggers & Cart Recovery',
      ],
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

  private docsSidebarHtml(baseUrl: string, activePath: string): string {
    const links = [
      { path: '/docs', label: 'Overview & Quickstart' },
      { path: '/docs/mcp-server', label: 'MCP Server (Remote + CLI)' },
      { path: '/docs/shadow-dom-embeds', label: 'Shadow DOM Embeds & Proxy' },
      { path: '/docs/outbound-api', label: 'Cold Outbound Sequences API' },
      { path: '/docs/events-and-webhooks', label: 'Behavioral Events & Webhooks' },
    ];

    return `<aside class="docs-sidebar">
      <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#7A4E7A;margin-bottom:8px;">Developer Docs</div>
      ${links
        .map(
          (l) =>
            `<a href="${esc(baseUrl + l.path)}" class="${activePath === l.path ? 'active' : ''}">${esc(l.label)}</a>`
        )
        .join('')}
      <div style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(212,175,55,0.3);font-size:12px;">
        <a href="${esc(baseUrl)}/docs.md" target="_blank" rel="noreferrer">docs.md &rarr;</a>
        <a href="${esc(baseUrl)}/openapi.json" target="_blank" rel="noreferrer">openapi.json &rarr;</a>
        <a href="${esc(baseUrl)}/llms-full.txt" target="_blank" rel="noreferrer">llms-full.txt &rarr;</a>
      </div>
    </aside>`;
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
    return this.wrapPage({
      baseUrl,
      path: '/pricing',
      title: 'MIDAS Pricing — Scout Free Forever, Chief $35/mo, Syndicate $99/mo',
      description: 'Transparent SaaS infrastructure tiers for cold outbound sequences, Shadow DOM newsletters, and MCP automation.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Pricing', path: '/pricing' }]),
      ],
      bodyHtml: `
        <section class="card">
          <h1>MIDAS Infrastructure Pricing</h1>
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
          <div style="margin-top:24px;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn" href="${esc(baseUrl)}/dashboard/signup">Start Free on Scout &rarr;</a>
            <a class="btn-ghost" href="${esc(baseUrl)}/book-demo">Book a Consultation</a>
          </div>
        </section>
      `,
    });
  }

  public renderBenchmarksHtml(baseUrl: string): string {
    const publishedDate = '2026-11-28';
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
          <div style="margin-top:24px;">
            <a class="btn" href="${esc(baseUrl)}/deliverability">View Outreach Architecture &rarr;</a>
          </div>
        </article>
      `,
    });
  }

  public renderComparisonHtml(baseUrl: string, slug: string): string | null {
    const spec = COMPARISONS[slug as ComparisonSpec['slug']];
    if (!spec) return null;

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
          <div style="margin-top:24px;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn" href="${esc(baseUrl)}/dashboard/signup">Start Free on Scout &rarr;</a>
            <a class="btn-ghost" href="${esc(baseUrl)}/pricing">Compare Plans</a>
          </div>
        </section>
      `,
    });
  }

  public renderDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs',
      title: 'MIDAS Developer Documentation — Cold Email API, Shadow DOM SDK & MCP Server',
      description:
        'Official documentation for MIDAS (@midas-aem/client, midas-aem Python SDK), remote MCP server, Shadow DOM newsletter embeds, cold outbound sequences, and behavioral events.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Docs', path: '/docs' }]),
      ],
      bodyHtml: `
        <div class="docs-layout">
          ${this.docsSidebarHtml(baseUrl, '/docs')}
          <div>
            <section class="card">
              <span class="pill">DEVELOPER PLATFORM (v3.4)</span>
              <h1 style="margin-top:10px;">MIDAS Developer Documentation</h1>
              <div class="answer">
                MIDAS provides autonomous cold email infrastructure and Town Crier Shadow DOM newsletter channels via REST APIs, official TypeScript/React (<code>@midas-aem/client</code>) and Python (<code>midas-aem</code>) SDKs, a Zero-CLI Next.js proxy, and a remote Streamable HTTP MCP server at <code>${esc(baseUrl)}/api/mcp</code>.
              </div>
              <div class="grid">
                <div>
                  <h3><a href="${esc(baseUrl)}/docs/mcp-server" style="color:inherit;">1. MCP Server &amp; AI Agents &rarr;</a></h3>
                  <p style="font-size:13px;">Connect Claude Code, Cursor, or Codex over Streamable HTTP or stdio to manage Gongs, campaigns, and sandbox tests.</p>
                </div>
                <div>
                  <h3><a href="${esc(baseUrl)}/docs/shadow-dom-embeds" style="color:inherit;">2. Shadow DOM Embeds &amp; Proxy &rarr;</a></h3>
                  <p style="font-size:13px;">Drop-in Web Components with <code>midas_pk_</code> keys, <code>match-host</code> theming, Cart Recovery, and 1-line Next.js proxy.</p>
                </div>
                <div>
                  <h3><a href="${esc(baseUrl)}/docs/outbound-api" style="color:inherit;">3. Cold Outbound Sequences &rarr;</a></h3>
                  <p style="font-size:13px;">Multi-mailbox rotation, BYO Mailgun/SMTP, 5-send sweep pacing, Knowledge Base AI replies, and OOO freeze.</p>
                </div>
                <div>
                  <h3><a href="${esc(baseUrl)}/docs/events-and-webhooks" style="color:inherit;">4. Behavioral Events &amp; Webhooks &rarr;</a></h3>
                  <p style="font-size:13px;">Real-time transactional triggers (<code>POST /api/events/track</code>) and HMAC-SHA256 webhook verification.</p>
                </div>
              </div>
            </section>

            <section class="card">
              <h2>Quickstart &amp; Environment Matrix</h2>
              <pre>npm install @midas-aem/client
npx @midas-aem/client init

# Python SDK (sync &amp; async)
pip install midas-aem</pre>
              <table>
                <thead><tr><th>Environment Variable</th><th>Scope</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>MIDAS_API_KEY</code></td><td>Server Secret</td><td>Bearer <code>midas_live_...</code> key for SDKs, Next.js proxy, Events API, MCP &amp; CLI</td></tr>
                  <tr><td><code>MIDAS_PUBLISHABLE_KEY</code></td><td>Public Browser</td><td>Write-only <code>midas_pk_...</code> key pinned to 1 Gong channel for HTML/Webflow embeds</td></tr>
                  <tr><td><code>MIDAS_BASE_URL</code></td><td>Server / Client</td><td>Target MIDAS host (<code>${esc(baseUrl)}</code>)</td></tr>
                  <tr><td><code>MIDAS_WEBHOOK_SECRET</code></td><td>Server Secret</td><td>HMAC signing secret (<code>whsec_...</code>) for verifying <code>X-Midas-Signature</code></td></tr>
                </tbody>
              </table>
            </section>

            <section class="card">
              <h2>Zero-Setup Sandbox Test (Send Live Without DNS)</h2>
              <p style="font-size:13px;">Verify your API key and envelope rendering immediately by sending a test email strictly to your own workspace account inbox:</p>
              <pre>curl -X POST "${esc(baseUrl)}/api/sandbox/test-send" \\
  -H "Authorization: Bearer midas_live_YOUR_SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"subject":"Hello from MIDAS Sandbox"}'</pre>
            </section>
          </div>
        </div>
      `,
    });
  }

  public renderMcpDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/mcp-server',
      title: 'MIDAS MCP Server — Connect Cold Email & Newsletter Tools to Claude & Cursor',
      description:
        'Use MIDAS as a remote Streamable HTTP MCP server or local npx @midas-aem/client mcp stdio bridge for Claude Code, Cursor, and Codex.',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: 'MIDAS Model Context Protocol (MCP) Server Documentation',
          datePublished: '2026-11-28',
          dateModified: '2026-11-29',
          author: { '@type': 'Organization', name: 'MIDAS Engineering' },
        },
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Docs', path: '/docs' },
          { name: 'MCP Server', path: '/docs/mcp-server' },
        ]),
      ],
      bodyHtml: `
        <div class="docs-layout">
          ${this.docsSidebarHtml(baseUrl, '/docs/mcp-server')}
          <div>
            <section class="card">
              <span class="pill">MODEL CONTEXT PROTOCOL (MCP 2025-03-26)</span>
              <h1 style="margin-top:10px;">MIDAS MCP Server for AI Coding &amp; Growth Agents</h1>
              <div class="answer">
                MIDAS exposes a stateless Streamable HTTP MCP server at <code>POST ${esc(baseUrl)}/api/mcp</code> and a zero-config stdio bridge via <code>npx -y @midas-aem/client mcp</code>. AI agents like Claude Code, Cursor, and Windsurf can inspect 7 scope-guarded email tools, create Gong newsletter channels, emit behavioral events, check cold campaign health, and generate Shadow DOM embed snippets.
              </div>
              <p style="font-size:13px;">Discovery methods (<code>initialize</code>, <code>ping</code>, <code>tools/list</code>) are publicly readable for MCP inspectors; <code>tools/call</code> enforces scoped <code>Bearer midas_live_...</code> authorization.</p>
            </section>

            <section class="card">
              <h2>1. Claude Code &amp; Cursor Configuration (<code>.mcp.json</code>)</h2>
              <pre>{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_SECRET_KEY",
        "MIDAS_BASE_URL": "${esc(baseUrl)}"
      }
    }
  }
}</pre>
              <h3 style="margin-top:18px;">Remote Streamable HTTP Endpoint</h3>
              <pre>URL: ${esc(baseUrl)}/api/mcp
Method: POST (JSON-RPC 2.0)
Header: Authorization: Bearer midas_live_YOUR_SECRET_KEY
Manifest: ${esc(baseUrl)}/.well-known/mcp.json</pre>
            </section>

            <section class="card">
              <h2>2. Exposed MCP Tools (7 Scoped Capabilities)</h2>
              <table>
                <thead><tr><th>Tool Name</th><th>Required Scope</th><th>Action</th></tr></thead>
                <tbody>
                  <tr><td><code>midas_create_gong_channel</code></td><td><code>town_crier:write</code></td><td>Create a Gong newsletter channel with publishable key &amp; welcome autoresponder</td></tr>
                  <tr><td><code>midas_get_embed_snippet</code></td><td><code>town_crier:read</code></td><td>Generate pre-filled Shadow DOM modal, React, and Next.js proxy snippets</td></tr>
                  <tr><td><code>midas_subscribe_contact</code></td><td><code>town_crier:write</code></td><td>Subscribe contact onto a Gong &amp; trigger cross-engine cold-outreach shield</td></tr>
                  <tr><td><code>midas_track_event</code></td><td><code>events:write</code></td><td>Track behavioral SaaS event to trigger transactional or sequence rules</td></tr>
                  <tr><td><code>midas_send_sandbox_test</code></td><td><code>campaigns:write</code></td><td>Dispatch live Zero-Setup Sandbox test email to workspace owner inbox</td></tr>
                  <tr><td><code>midas_get_campaign_health</code></td><td><code>campaigns:read</code></td><td>Audit cold campaign queue counts, active senders, and deliverability alerts</td></tr>
                  <tr><td><code>midas_create_artifact</code></td><td><code>campaigns:write</code></td><td>Register a tracked <code>{{artifact:slug}}</code> smart link resource</td></tr>
                </tbody>
              </table>
            </section>
          </div>
        </div>
      `,
    });
  }

  public renderShadowDomDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/shadow-dom-embeds',
      title: 'Shadow DOM Newsletter Embeds & Next.js Proxy — @midas-aem/client',
      description:
        'Why MIDAS uses encapsulated Shadow DOM Web Components instead of iframes for newsletter embeds, plus match-host CSS sampling, Cart Recovery, and Next.js App Router proxy.',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: 'Shadow DOM Newsletter Embeds & Next.js Proxy Architecture',
          datePublished: '2026-11-28',
          dateModified: '2026-11-29',
          author: { '@type': 'Organization', name: 'MIDAS Engineering' },
        },
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Docs', path: '/docs' },
          { name: 'Shadow DOM Embeds', path: '/docs/shadow-dom-embeds' },
        ]),
      ],
      bodyHtml: `
        <div class="docs-layout">
          ${this.docsSidebarHtml(baseUrl, '/docs/shadow-dom-embeds')}
          <div>
            <section class="card">
              <span class="pill">SHADOW DOM WEB COMPONENTS &amp; CART RECOVERY</span>
              <h1 style="margin-top:10px;">Shadow DOM Newsletter Embeds &amp; Next.js Proxy</h1>
              <div class="answer">
                Unlike iframe embeds (Substack, Beehiiv) that clip modals and look foreign on your site, MIDAS mounts forms inside an encapsulated Shadow DOM root via <code>widget.js</code> and <code>@midas-aem/client/react</code>. Forms inherit zero host CSS collisions, auto-sample your site's palette via <code>match-host</code>, validate typos inline, and checkpoint step-1 partial captures for Cart Recovery.
              </div>
            </section>

            <section class="card">
              <h2>1. 1-Line HTML Modal &amp; Inline Embed (Safe <code>midas_pk_</code> Key)</h2>
              <pre>&lt;script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async&gt;&lt;/script&gt;

&lt;!-- Shadow-DOM Modal Trigger --&gt;
&lt;button
  data-town-crier-modal
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="weekly-alpha"
  data-theme-mode="match-host"
  data-progressive-steps="true"
  data-fields="email,name,cadence"&gt;
  Subscribe
&lt;/button&gt;

&lt;!-- Inline Horizontal Bar + Live Reader Counter --&gt;
&lt;div data-town-crier-embed data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-layout="horizontal" data-theme-mode="match-host" data-show-count="true"&gt;&lt;/div&gt;</pre>
            </section>

            <section class="card">
              <h2>2. Zero-CLI Next.js App Router Proxy + React Modal</h2>
              <pre>// app/api/midas/subscribe/route.ts
export { POST } from '@midas-aem/client/next';

// components/SubscribeCTA.tsx
'use client';
import { MidasModal } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    &lt;MidasModal
      endpoint="/api/midas/subscribe"
      gongId="weekly-alpha"
      themeMode="match-host"
      progressiveSteps
      developerToggle
    &gt;
      Join Newsletter
    &lt;/MidasModal&gt;
  );
}</pre>
            </section>
          </div>
        </div>
      `,
    });
  }

  public renderOutboundDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/outbound-api',
      title: 'Cold Email Outbound API — Rotation, Warmup & AI Reply Triage | MIDAS',
      description:
        'Automate B2B cold outreach sequences via REST API and TypeScript/Python SDKs with multi-sender rotation, bounded 5-send sweeps, Spintax, and OOO sequence freezing.',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: 'MIDAS Cold Email Outbound Sequences & Deliverability API',
          datePublished: '2026-11-28',
          dateModified: '2026-11-29',
          author: { '@type': 'Organization', name: 'MIDAS Engineering' },
        },
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Docs', path: '/docs' },
          { name: 'Outbound API', path: '/docs/outbound-api' },
        ]),
      ],
      bodyHtml: `
        <div class="docs-layout">
          ${this.docsSidebarHtml(baseUrl, '/docs/outbound-api')}
          <div>
            <section class="card">
              <span class="pill">COLD SEQUENCE INFRASTRUCTURE</span>
              <h1 style="margin-top:10px;">Cold Outbound Sequences &amp; Deliverability API</h1>
              <div class="answer">
                MIDAS decouples DNS Domain identities from individual Sender mailboxes, rotating outbound campaigns round-robin in bounded 5-send sweeps with 20-second cooldowns and atomic daily quota claims. Incoming replies run through a Knowledge Base grounded AI State-Graph that freezes cadences on Out-of-Office and drafts contextual objection responses.
              </div>
            </section>

            <section class="card">
              <h2>Core Outbound Endpoints (<code>Bearer midas_live_...</code>)</h2>
              <table>
                <thead><tr><th>Endpoint</th><th>Scope</th><th>Purpose</th></tr></thead>
                <tbody>
                  <tr><td><code>GET / POST /api/campaigns</code></td><td><code>campaigns:read|write</code></td><td>List or create outreach sequence (supports <code>Idempotency-Key</code>)</td></tr>
                  <tr><td><code>POST /api/campaigns/:id/leads</code></td><td><code>campaigns:write</code></td><td>Enroll verified leads and reconcile sequential queue steps</td></tr>
                  <tr><td><code>POST /api/campaigns/:id/dispatch-now</code></td><td><code>campaigns:write</code></td><td>Trigger bounded queue sweep (&le; 5 emails per tick)</td></tr>
                  <tr><td><code>POST /api/campaigns/:id/drafts/grade</code></td><td><code>campaigns:read</code></td><td>Audit spam lexicon, Spintax permutations, postal address &amp; link health</td></tr>
                  <tr><td><code>POST /api/leads/:id/enrich</code></td><td><code>leads:write</code></td><td>Synthesize corporate snapshot &amp; opener personalization hook</td></tr>
                  <tr><td><code>GET / POST /api/domains</code></td><td><code>domains:read|write</code></td><td>Connect Mailgun / Resend / SMTP domains, inspect DNS &amp; BIMI</td></tr>
                </tbody>
              </table>
            </section>
          </div>
        </div>
      `,
    });
  }

  public renderEventsWebhooksDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/events-and-webhooks',
      title: 'Behavioral Events API & HMAC Webhooks — MIDAS',
      description:
        'Trigger instant or delayed transactional emails from SaaS product events and verify outbound MIDAS HMAC-SHA256 webhooks.',
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'TechArticle',
          headline: 'MIDAS Behavioral Events & HMAC Webhooks Documentation',
          datePublished: '2026-11-28',
          dateModified: '2026-11-29',
          author: { '@type': 'Organization', name: 'MIDAS Engineering' },
        },
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Docs', path: '/docs' },
          { name: 'Events & Webhooks', path: '/docs/events-and-webhooks' },
        ]),
      ],
      bodyHtml: `
        <div class="docs-layout">
          ${this.docsSidebarHtml(baseUrl, '/docs/events-and-webhooks')}
          <div>
            <section class="card">
              <span class="pill">BEHAVIORAL TRIGGERS &amp; SIGNED WEBHOOKS</span>
              <h1 style="margin-top:10px;">Behavioral Events API &amp; CRM Webhooks</h1>
              <div class="answer">
                Emit product lifecycle events to <code>POST ${esc(baseUrl)}/api/events/track</code> with optional <code>idempotencyKey</code> to trigger transactional emails, Gong newsletter subscriptions, or cold campaign enrollments. Outbound CRM events sign payloads with <code>X-Midas-Signature</code> (HMAC-SHA256 + 5-minute replay protection).
              </div>
            </section>

            <section class="card">
              <h2>1. Track a Product Event</h2>
              <pre>curl -X POST "${esc(baseUrl)}/api/events/track" \\
  -H "Authorization: Bearer midas_live_YOUR_SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "email": "founder@acme.com",
    "eventName": "trial.expiring",
    "idempotencyKey": "trial_expiring_acme_2026",
    "properties": { "name": "Alex", "daysLeft": 3, "plan": "Chief" }
  }'</pre>
            </section>

            <section class="card">
              <h2>2. Verify Outbound Webhook Signatures</h2>
              <pre>import { MidasClient } from '@midas-aem/client';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get('x-midas-signature') || '';
  if (!MidasClient.verifyWebhookSignature(rawBody, sig, process.env.MIDAS_WEBHOOK_SECRET!)) {
    return Response.json({ error: 'Invalid signature' }, { status: 401 });
  }
  return Response.json({ received: true, event: JSON.parse(rawBody) });
}</pre>
            </section>
          </div>
        </div>
      `,
    });
  }

  public buildRobotsTxt(baseUrl: string): string {
    return [
      'User-agent: *',
      'Allow: /',
      'Allow: /pricing',
      'Allow: /deliverability-benchmarks',
      'Allow: /docs',
      'Allow: /g/',
      'Allow: /vs/',
      'Allow: /llms.txt',
      'Allow: /llms-full.txt',
      'Allow: /docs.md',
      'Allow: /openapi.json',
      'Allow: /.well-known/mcp.json',
      'Disallow: /api/admin',
      'Disallow: /api/cron',
      'Disallow: /api/webhooks',
      'Disallow: /api/user',
      'Disallow: /p/',
      'Disallow: /dashboard/campaigns',
      'Disallow: /dashboard/inbox',
      'Disallow: /dashboard/leads',
      'Disallow: /dashboard/domains',
      'Disallow: /dashboard/profile',
      'Disallow: /dashboard/admin',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n');
  }

  public buildSitemapXml(baseUrl: string, dynamicPaths: string[] = []): string {
    const today = new Date().toISOString().split('T')[0];
    const staticUrls = [
      { path: '/', priority: '1.0', freq: 'weekly' },
      { path: '/playground', priority: '0.9', freq: 'weekly' },
      { path: '/deliverability', priority: '0.9', freq: 'monthly' },
      { path: '/deliverability-benchmarks', priority: '0.9', freq: 'monthly' },
      { path: '/pricing', priority: '0.9', freq: 'weekly' },
      { path: '/town-crier', priority: '0.9', freq: 'monthly' },
      { path: '/docs', priority: '0.95', freq: 'weekly' },
      { path: '/docs/mcp-server', priority: '0.95', freq: 'weekly' },
      { path: '/docs/shadow-dom-embeds', priority: '0.95', freq: 'weekly' },
      { path: '/docs/outbound-api', priority: '0.9', freq: 'weekly' },
      { path: '/docs/events-and-webhooks', priority: '0.9', freq: 'weekly' },
      { path: '/vs/instantly', priority: '0.85', freq: 'monthly' },
      { path: '/vs/smartlead', priority: '0.85', freq: 'monthly' },
      { path: '/vs/lemlist', priority: '0.85', freq: 'monthly' },
      { path: '/vs/woodpecker', priority: '0.85', freq: 'monthly' },
      { path: '/vs/beehiiv', priority: '0.85', freq: 'monthly' },
      { path: '/vs/mailchimp', priority: '0.85', freq: 'monthly' },
      { path: '/vs/convertkit', priority: '0.85', freq: 'monthly' },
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
    return `# MIDAS — Cold Email Outreach & Shadow DOM Newsletter Infrastructure with MCP

> Dual-engine email infrastructure combining multi-mailbox cold B2B outbound sequences (automated warmup, Spintax, Knowledge Base AI reply & OOO triage) with Town Crier Shadow-DOM newsletter channels, Cart Recovery, Hosted Web Archives + RSS 2.0, Behavioral Events API, and Remote MCP.

## Core Developer & Agent Documentation
- [Documentation Hub](${baseUrl}/docs): Quickstart, environment variables, and Zero-Setup Sandbox guide.
- [MCP Server Guide](${baseUrl}/docs/mcp-server): Remote Streamable HTTP (POST ${baseUrl}/api/mcp), stdio bridge (npx @midas-aem/client mcp), and all 7 tool schemas.
- [Shadow DOM Newsletter Embeds & Next.js Proxy](${baseUrl}/docs/shadow-dom-embeds): Encapsulated widget.js, midas_pk_ keys, match-host theming, Cart Recovery, and @midas-aem/client/next.
- [Cold Outbound API](${baseUrl}/docs/outbound-api): Multi-sender rotation, 5-send sweep pacing, circuit breakers, and AI lead enrichment.
- [Behavioral Events & Webhooks](${baseUrl}/docs/events-and-webhooks): SaaS triggers (POST /api/events/track) and HMAC-SHA256 webhook verification.
- [Interactive Zero-Signup Playground](${baseUrl}/playground): Test Shadow DOM embeds and Spintax permutations live.

## Machine-Readable Specifications
- [Full Markdown Manual](${baseUrl}/docs.md): Token-efficient technical documentation twin.
- [OpenAPI 3.1 Specification](${baseUrl}/openapi.json): Complete REST API schema with request/response payloads.
- [Full Combined LLM Context](${baseUrl}/llms-full.txt): Single-file technical reference for coding agents.
- [MCP Discovery Manifest](${baseUrl}/.well-known/mcp.json): Machine-readable MCP server endpoint metadata.

## Public Product, Benchmarks & Comparisons
- [Pricing & Quotas](${baseUrl}/pricing): Scout ($0 Forever), Chief ($35/mo), Syndicate ($99/mo).
- [Deliverability Architecture](${baseUrl}/deliverability): Multi-mailbox domain protection overview.
- [Deliverability Benchmarks](${baseUrl}/deliverability-benchmarks): Bounded 5-send sweeps, 20s cooldowns, Apple MPP filtering, and circuit breakers.
- [Comparisons](${baseUrl}/vs/instantly): Also at /vs/smartlead, /vs/lemlist, /vs/woodpecker, /vs/beehiiv, /vs/mailchimp, /vs/convertkit.

## Official Packages & Repositories
- TypeScript / React / Next.js SDK + MCP Bridge: \`npm install @midas-aem/client\` (https://github.com/PyrexxAI/midas-mcp)
- Python SDK (Sync & Async): \`pip install midas-aem\` (https://github.com/PyrexxAI/midas-python)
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

## 1. Remote MCP Server & Stdio Bridge (Claude Code / Cursor / Codex)
- Remote Streamable HTTP: \`POST ${baseUrl}/api/mcp\` (\`initialize\` and \`tools/list\` are publicly readable; \`tools/call\` requires \`Bearer midas_live_...\`)
- Stdio Bridge: \`MIDAS_API_KEY=midas_live_... npx -y @midas-aem/client mcp\`
- Tools: \`midas_create_gong_channel\`, \`midas_get_embed_snippet\`, \`midas_subscribe_contact\`, \`midas_track_event\`, \`midas_send_sandbox_test\`, \`midas_get_campaign_health\`, \`midas_create_artifact\`.

## 2. Shadow DOM Newsletter Embeds & Zero-CLI Next.js Proxy
\`\`\`typescript
// app/api/midas/subscribe/route.ts
export { POST } from '@midas-aem/client/next';
\`\`\`

\`\`\`html
<script src="${baseUrl}/api/public/town-crier/widget.js" async></script>
<button data-town-crier-modal data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-theme-mode="match-host">Subscribe</button>
\`\`\`

## 3. TypeScript & Python SDK Quickstart
\`\`\`typescript
import { MidasClient } from '@midas-aem/client';
const midas = new MidasClient();
await midas.subscribe({ email: 'alex@acme.com', gongId: 'weekly-alpha', cadence: 'weekly' });
await midas.trackEvent({ email: 'alex@acme.com', eventName: 'trial.started', properties: { plan: 'chief' } });
\`\`\`

## 4. Town Crier Public Endpoints & Hosted Pages
- \`GET /api/public/town-crier/gongs/:key/config\` & \`/count\`: Live Gong palette/config & zero-PII subscriber count.
- \`POST /api/public/town-crier/subscribe\` (\`midas_pk_\` or \`midas_live_\`): Subscribe contact + trigger welcome autoresponder + cross-engine cold pause.
- \`POST /api/public/town-crier/capture-partial\` (\`midas_pk_\` or \`midas_live_\`): Partial progressive capture for Cart Recovery.
- \`GET /api/public/town-crier/recover/:resumeToken?complete=1\`: 1-click Cart Recovery completion.
- \`GET /api/public/town-crier/subscribers/status\` & \`PATCH /subscribers/preferences\` (\`midas_live_\`).
- \`GET /g/:handle/:gongSlug\`, \`/issues/:broadcastId\`, \`/rss.xml\`, \`GET|POST /p/:token\`.

## 5. Open Scoped APIs (\`midas_live_\` OR Session JWT)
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
        title: 'MIDAS Cold Email Outbound, Shadow-DOM Newsletter & MCP API',
        version: '3.4.0',
        description:
          'Deliverability-first cold B2B outbound sequences, Town Crier Shadow DOM newsletter channels, Cart Recovery, Behavioral Events API, Hosted Archives, and Remote MCP.',
      },
      servers: [{ url: baseUrl }],
      components: {
        securitySchemes: {
          SecretBearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Server-side secret API key (midas_live_...)',
          },
          PublishableBearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Browser-safe write-only Gong key (midas_pk_...)',
          },
        },
        schemas: {
          SubscribeRequest: {
            type: 'object',
            required: ['email'],
            properties: {
              email: { type: 'string', format: 'email' },
              name: { type: 'string' },
              gongId: { type: 'string', description: 'Gong slug or CUID (optional when using midas_pk_)' },
              cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'] },
              tags: { type: 'array', items: { type: 'string' } },
              metadata: { type: 'object', additionalProperties: true },
            },
          },
          CapturePartialRequest: {
            type: 'object',
            required: ['email'],
            properties: {
              email: { type: 'string', format: 'email' },
              gongId: { type: 'string' },
              clientToken: { type: 'string' },
              partialData: { type: 'object', additionalProperties: true },
            },
          },
          TrackEventRequest: {
            type: 'object',
            required: ['email', 'eventName'],
            properties: {
              email: { type: 'string', format: 'email' },
              eventName: { type: 'string' },
              idempotencyKey: { type: 'string' },
              properties: { type: 'object', additionalProperties: true },
            },
          },
          CreateCampaignRequest: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              description: { type: 'string' },
              objective: { type: 'string' },
              context: { type: 'string' },
              senderName: { type: 'string' },
            },
          },
          McpJsonRpcRequest: {
            type: 'object',
            required: ['jsonrpc', 'method'],
            properties: {
              jsonrpc: { type: 'string', enum: ['2.0'] },
              id: { type: ['string', 'number', 'null'] },
              method: { type: 'string', enum: ['initialize', 'ping', 'tools/list', 'tools/call'] },
              params: { type: 'object', additionalProperties: true },
            },
          },
        },
      },
      security: [{ SecretBearerAuth: [] }],
      paths: {
        '/api/public/town-crier/subscribe': {
          post: {
            summary: 'Subscribe contact to a Gong channel (midas_pk_ or midas_live_)',
            security: [{ PublishableBearerAuth: [] }, { SecretBearerAuth: [] }],
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { $ref: '#/components/schemas/SubscribeRequest' } } },
            },
            responses: { '201': { description: 'Subscriber ingested and welcome autoresponder queued' } },
          },
        },
        '/api/public/town-crier/capture-partial': {
          post: {
            summary: 'Checkpoint step-1 partial progressive capture for Cart Recovery',
            security: [{ PublishableBearerAuth: [] }, { SecretBearerAuth: [] }],
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CapturePartialRequest' } } },
            },
            responses: { '200': { description: 'Partial capture saved' } },
          },
        },
        '/api/public/town-crier/subscribers/status': {
          get: {
            summary: 'Check subscriber status, cadence & active Gongs',
            parameters: [
              { name: 'email', in: 'query', required: true, schema: { type: 'string', format: 'email' } },
              { name: 'gong', in: 'query', required: false, schema: { type: 'string' } },
            ],
            responses: { '200': { description: 'Subscriber status payload' } },
          },
        },
        '/api/public/town-crier/subscribers/preferences': {
          patch: {
            summary: 'Update subscriber cadence, tags & Gong subscriptions',
            responses: { '200': { description: 'Updated preferences' } },
          },
        },
        '/api/events/track': {
          post: {
            summary: 'Track behavioral event and trigger transactional or sequence rules',
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { $ref: '#/components/schemas/TrackEventRequest' } } },
            },
            responses: { '201': { description: 'Event processed' } },
          },
        },
        '/api/events/rules': {
          get: { summary: 'List behavioral trigger rules', responses: { '200': { description: 'Trigger rules' } } },
          post: { summary: 'Create behavioral trigger rule', responses: { '201': { description: 'Created' } } },
        },
        '/api/campaigns': {
          get: { summary: 'List cold outbound campaigns', responses: { '200': { description: 'Campaign list' } } },
          post: {
            summary: 'Create cold outbound campaign',
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateCampaignRequest' } } },
            },
            responses: { '201': { description: 'Campaign created' } },
          },
        },
        '/api/campaigns/{id}/dispatch-now': {
          post: {
            summary: 'Trigger a bounded sweep (max 5 sends) for a campaign',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: { '200': { description: 'Sweep summary' } },
          },
        },
        '/api/sandbox/test-send': {
          post: {
            summary: 'Send Zero-Setup Sandbox test email to authenticated workspace owner',
            responses: { '200': { description: 'Sandbox test dispatched' } },
          },
        },
        '/api/domains': { get: { summary: 'List domains (domains:read)', responses: { '200': { description: 'Domains' } } } },
        '/api/knowledge': { get: { summary: 'List Knowledge Bases (knowledge:read)', responses: { '200': { description: 'Knowledge Bases' } } } },
        '/api/inbox': { get: { summary: 'List inbox threads (inbox:read)', responses: { '200': { description: 'Threads' } } } },
        '/api/mcp': {
          post: {
            summary: 'Stateless Streamable HTTP MCP JSON-RPC 2.0 (discovery open; tools/call authenticated)',
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { $ref: '#/components/schemas/McpJsonRpcRequest' } } },
            },
            responses: { '200': { description: 'JSON-RPC 2.0 response' } },
          },
        },
      },
    };
  }
}

export const seoRendererService = new SeoRendererService();