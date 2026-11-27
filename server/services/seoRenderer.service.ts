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
  slug: 'instantly' | 'smartlead' | 'beehiiv';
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
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  ${ldJsonScripts}
  <style>
    :root { --bg: #F3EBF6; --card: #FFFFFF; --royal: #4A2559; --royal-dark: #1F1124; --gold: #D4AF37; --muted: #7A4E7A; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--royal-dark); line-height: 1.65; }
    header { background: #fff; border-bottom: 1px solid rgba(212,175,55,0.4); padding: 16px 24px; }
    .nav-wrap { max-width: 1080px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .brand { font-weight: 900; font-size: 20px; color: var(--royal); text-decoration: none; letter-spacing: 0.04em; }
    nav a { margin-left: 18px; font-size: 13px; font-weight: 700; color: var(--royal); text-decoration: none; }
    nav a.cta { background: var(--royal); color: #fff; padding: 8px 14px; border-radius: 10px; border: 1px solid rgba(212,175,55,0.5); }
    main { max-width: 1080px; margin: 0 auto; padding: 40px 24px; }
    .card { background: var(--card); border: 1px solid rgba(212,175,55,0.4); border-radius: 20px; padding: 28px; margin-bottom: 24px; }
    h1 { font-size: 32px; line-height: 1.15; margin: 0 0 12px; color: var(--royal-dark); }
    h2 { font-size: 20px; margin: 0 0 10px; color: var(--royal); }
    h3 { font-size: 16px; margin: 0 0 6px; }
    .answer { background: #FCFAFD; border-left: 4px solid var(--gold); padding: 14px 18px; border-radius: 0 12px 12px 0; font-size: 15px; margin-bottom: 18px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 12px; border-bottom: 1px solid rgba(212,175,55,0.3); }
    th { background: #F7F1F7; color: var(--royal); font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
    pre { background: #1F1124; color: #F7F1F7; padding: 16px; border-radius: 12px; overflow-x: auto; font-size: 13px; }
    .btn { display: inline-block; padding: 10px 18px; border-radius: 10px; background: var(--royal); color: #fff; font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); cursor: pointer; text-decoration: none; }
    .btn-ghost { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #fff; color: var(--royal); font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); cursor: pointer; text-decoration: none; }
    .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #F7F1F7; color: var(--royal); border: 1px solid rgba(212,175,55,0.4); }
    footer { max-width: 1080px; margin: 0 auto; padding: 24px; border-top: 1px solid rgba(212,175,55,0.35); font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
  </style>
</head>
<body>
  <header>
    <div class="nav-wrap">
      <a class="brand" href="${esc(options.baseUrl)}/overview">${esc(options.brandTitle || 'MIDAS')}</a>
      <nav>
        <a href="${esc(options.baseUrl)}/overview">Overview</a>
        <a href="${esc(options.baseUrl)}/pricing">Pricing</a>
        <a href="${esc(options.baseUrl)}/deliverability-benchmarks">Deliverability</a>
        <a href="${esc(options.baseUrl)}/docs">Docs</a>
        <a class="cta" href="${esc(options.baseUrl)}/signup">Start Free</a>
      </nav>
    </div>
  </header>
  <main>${options.bodyHtml}</main>
  <footer>
    <span>&copy; 2026 MIDAS Golden Email Infrastructure, By Pyrexx.</span>
    <span>
      <a href="${esc(options.baseUrl)}/vs/instantly">MIDAS vs Instantly</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/smartlead">MIDAS vs Smartlead</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/beehiiv">MIDAS vs Beehiiv</a> &middot;
      <a href="${esc(options.baseUrl)}/openapi.json">OpenAPI 3.1</a>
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
          { name: 'Home', path: '/overview' },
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
          { name: 'Home', path: '/overview' },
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

  public renderOverviewHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/overview',
      title: 'MIDAS — Deliverability-First Outbound & Newsletter Infrastructure',
      description:
        'MIDAS separates multi-mailbox cold outbound sequences from isolated Town Crier newsletter channels with bounded 5-send sweeps, Cart Recovery, Hosted Archives, Behavioral Events, and remote MCP.',
      schemas: [this.organizationSchema(baseUrl), this.softwareSchema(baseUrl)],
      bodyHtml: `
        <section class="card">
          <h1>Deliverability-First Outbound, Newsletter &amp; Event Infrastructure</h1>
          <p>MIDAS unifies cold B2B sales sequencing, Town Crier Gong newsletters with Hosted Web Archives, Cart Recovery, Behavioral Events API, and developer-native SDKs.</p>
        </section>
        <section class="card">
          <h2>What is MIDAS Autonomous Email Infrastructure?</h2>
          <div class="answer">
            MIDAS is a dual-engine email platform that protects domain reputation by separating cold outbound burner mailboxes from dedicated newsletter senders. Dispatches execute in bounded sweeps of at most 5 emails per tick with 20-second per-sender cooldowns, Knowledge Base grounded AI State-Graph replies, and behavioral event triggers.
          </div>
          <div class="grid">
            <div><h3>Cold Sequence Engine</h3><p>Multi-sender rotation, recipient local timezone inference, OOO sequence freezing, link-health grading, and tracked Artifacts.</p></div>
            <div><h3>Town Crier &amp; Gongs</h3><p>Publishable keys (midas_pk_), match-host Shadow-DOM modals, Cart Recovery, Hosted Archives + RSS 2.0, and Self-Serve Preference Centers.</p></div>
            <div><h3>Developer &amp; AI Native</h3><p>Stateless remote MCP (POST /api/mcp), @midas-aem/client/next Zero-CLI proxy, Python SDK, and POST /api/events/track.</p></div>
          </div>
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
      description: 'Transparent SaaS infrastructure tiers for cold outbound and Town Crier newsletters.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/overview' }, { name: 'Pricing', path: '/pricing' }]),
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
        </section>
      `,
    });
  }

  public renderBenchmarksHtml(baseUrl: string): string {
    const publishedDate = '2026-11-27';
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
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/overview' }, { name: 'Deliverability Benchmarks', path: '/deliverability-benchmarks' }]),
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
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/overview' }, { name: `MIDAS vs ${spec.competitorName}`, path: `/vs/${spec.slug}` }]),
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
        </section>
      `,
    });
  }

  public renderDocsHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs',
      title: 'MIDAS Developer Documentation — SDKs, Publishable Keys, MCP & Behavioral Events',
      description: 'Complete reference for @midas-aem/client, Zero-CLI Next.js proxy, midas_pk_ embeds, Cart Recovery, Behavioral Events API, and Remote MCP.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/overview' }, { name: 'Developer Docs', path: '/docs' }]),
      ],
      bodyHtml: `
        <section class="card">
          <h1>MIDAS Developer Documentation</h1>
          <div class="answer">
            Integrate MIDAS via write-only Gong Publishable Keys (midas_pk_), the Zero-CLI @midas-aem/client/next App Router proxy, midas-aem Python SDK, Behavioral Events API (POST /api/events/track), Open API scopes across Domains/Knowledge/Inbox, or the stateless Streamable HTTP MCP server at ${esc(baseUrl)}/api/mcp.
          </div>
          <pre>npm install @midas-aem/client
npx @midas-aem/client init

# Or run the MCP stdio bridge for Claude Code / Cursor:
MIDAS_API_KEY=midas_live_... npx @midas-aem/client mcp</pre>
          <p><a href="${esc(baseUrl)}/docs.md">Markdown Docs (/docs.md)</a> &middot; <a href="${esc(baseUrl)}/llms.txt">llms.txt</a> &middot; <a href="${esc(baseUrl)}/openapi.json">OpenAPI 3.1</a></p>
        </section>
      `,
    });
  }

  public buildRobotsTxt(baseUrl: string): string {
    return [
      'User-agent: *',
      'Allow: /',
      'Allow: /overview',
      'Allow: /pricing',
      'Allow: /deliverability-benchmarks',
      'Allow: /docs',
      'Allow: /g/',
      'Allow: /vs/',
      'Allow: /llms.txt',
      'Allow: /llms-full.txt',
      'Allow: /docs.md',
      'Allow: /openapi.json',
      'Disallow: /api/admin',
      'Disallow: /api/cron',
      'Disallow: /api/webhooks',
      'Disallow: /api/user',
      'Disallow: /p/',
      'Disallow: /admin',
      'Disallow: /inbox',
      'Disallow: /leads',
      'Disallow: /campaigns',
      'Disallow: /domains',
      'Disallow: /profile',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`,
    ].join('\n');
  }

  public buildSitemapXml(baseUrl: string, dynamicPaths: string[] = []): string {
    const today = new Date().toISOString().split('T')[0];
    const staticUrls = [
      { path: '/', priority: '1.0', freq: 'weekly' },
      { path: '/overview', priority: '0.9', freq: 'weekly' },
      { path: '/pricing', priority: '0.9', freq: 'weekly' },
      { path: '/deliverability-benchmarks', priority: '0.8', freq: 'monthly' },
      { path: '/docs', priority: '0.9', freq: 'weekly' },
      { path: '/vs/instantly', priority: '0.8', freq: 'monthly' },
      { path: '/vs/smartlead', priority: '0.8', freq: 'monthly' },
      { path: '/vs/beehiiv', priority: '0.8', freq: 'monthly' },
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

## Public Overview & Benchmarks
- [Platform Overview](${baseUrl}/overview): Dual-engine architecture summary and Q&A.
- [Pricing & Quotas](${baseUrl}/pricing): Scout ($0), Chief ($35/mo), and Syndicate ($99/mo).
- [Deliverability Benchmarks](${baseUrl}/deliverability-benchmarks): Bounded 5-send sweeps, 20s cooldowns, Apple MPP filtering, and circuit breakers.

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