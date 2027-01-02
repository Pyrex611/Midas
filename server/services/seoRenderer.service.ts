import { PLAN_TIERS } from './billing/plans';
import { emailTemplateService } from './emailTemplate.service';
import { APP_VERSION, MCP_PROTOCOL_VERSIONS, MCP_TOOLS, WEBHOOK_EVENTS, WEBHOOK_SIGNATURE_HEADER, buildWebhookExampleEnvelope } from '../registry';
import routeManifest from '../registry/routes.json';

function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ComparisonSpec {
  slug: 'ozigi' | 'instantly' | 'smartlead' | 'beehiiv' | 'lemlist' | 'woodpecker' | 'mailchimp' | 'convertkit';
  competitorName: string;
  headline: string;
  answerBlock: string;
  rows: Array<{ capability: string; midas: string; competitor: string }>;
}

const COMPARISONS: Record<ComparisonSpec['slug'], ComparisonSpec> = {
  ozigi: {
    slug: 'ozigi',
    competitorName: 'Ozigi (ozigi.app)',
    headline: 'MIDAS vs Ozigi (ozigi.app): Agent-Native MCP, Deliverability & Shadow DOM Comparison',
    answerBlock:
      'Ozigi is a browser-based human-in-the-loop GTM dashboard with social posting and Chrome-extension scraping, whereas MIDAS is agent-native outbound and newsletter infrastructure featuring a remote OAuth MCP server, Shadow-DOM newsletter Web Components, BYO Mailgun/Resend/SMTP mailbox rotation, Anti-Slop Skills, and automated bounce circuit breakers starting free with 2,000 emails/month on Scout.',
    rows: [
      { capability: 'Core Architecture', midas: 'Agent-Native OAuth MCP + Shadow DOM SDK + Dual-Engine Queues', competitor: 'Human-in-the-loop UI dashboard + Chrome extension' },
      { capability: 'AI Agent Orchestration (MCP)', midas: 'Streamable HTTP (/mcp OAuth 2.1 + /api/mcp) + stdio bridge', competitor: 'No public MCP server (in-app Copilot only)' },
      { capability: 'Newsletter & Lead Capture Embeds', midas: 'Encapsulated Shadow-DOM modals + match-host theming + Cart Recovery', competitor: 'Standard dashboard newsletter sender' },
      { capability: 'Outbound Deliverability Guardrails', midas: 'Multi-mailbox rotation, <=5-send sweeps, 20s cooldown, 5% bounce breaker', competitor: 'Browser-assisted outreach & lead scraping' },
      { capability: 'ESP Flexibility', midas: 'BYO Mailgun (per-domain webhook keys), Resend, Custom SMTP + Sandbox', competitor: 'Managed / connected account workflow' },
      { capability: 'Free & Entry Pricing', midas: 'Scout $0 Forever (2,000 emails/mo) · Chief $35/mo (15,000/mo)', competitor: 'Free (30 sends/mo) · Starter $19 · Growth $29 · Pro $49/mo' },
    ],
  },
  instantly: {
    slug: 'instantly',
    competitorName: 'Instantly.ai',
    headline: 'MIDAS vs Instantly.ai: Unified Outbound & Newsletter Infrastructure',
    answerBlock:
      'MIDAS combines multi-mailbox cold outbound rotation with permission-based Town Crier newsletter channels, Shadow-DOM embed modals, and a native OAuth MCP server in one codebase. Unlike Instantly.ai, MIDAS supports bring-your-own Mailgun, Resend, and custom SMTP domains with bounded 5-send sweep pacing and Knowledge Base grounded AI State-Graph replies starting free on Scout.',
    rows: [
      { capability: 'Cold Mailbox Rotation & Warmup Quotas', midas: 'Sender-level warmup + atomic daily slot claims', competitor: 'Multi-inbox rotation' },
      { capability: 'Permission-Based Newsletters & Lead Magnets', midas: 'Built-in Town Crier Gongs + Shadow-DOM embeds', competitor: 'Cold outreach only' },
      { capability: 'Bring-Your-Own ESP (Mailgun / Resend / SMTP)', midas: 'Native AES-256-GCM encrypted EspRouter', competitor: 'SMTP / IMAP mailbox connections' },
      { capability: 'AI Agent Integration (MCP & SDKs)', midas: 'Remote OAuth /mcp + TS/React & Python SDKs', competitor: 'REST API / MCP on paid Growth+' },
      { capability: 'Entry Pricing', midas: 'Scout Free Forever (2,000 emails/mo) · Chief $35/mo (10K leads)', competitor: '$47/mo (1K contacts) + credits extra' },
    ],
  },
  smartlead: {
    slug: 'smartlead',
    competitorName: 'Smartlead.ai',
    headline: 'MIDAS vs Smartlead: Deliverability Guardrails & Developer Ergonomics',
    answerBlock:
      'MIDAS provides Smartlead-grade multi-sender rotation alongside automated 5%-bounce circuit breakers, Apple Mail Privacy Protection open filtering, and Knowledge Base grounded AI objection handling. Beyond cold sales, MIDAS adds Town Crier Gong channels, tracked smart Artifacts, and an OAuth MCP server so developers and founders automate both outbound and newsletters.',
    rows: [
      { capability: 'Anti-Burst Sweep Pacing', midas: 'Bounded <=5 sends/tick + 20s sender cooldown + CronLock', competitor: 'Queue scheduling' },
      { capability: 'Bot & Apple MPP Open Filtering', midas: 'Automatic AS714 (17.0.0.0/8) + <4s scanner filtering', competitor: 'Open tracking toggles' },
      { capability: 'Out-of-Office Sequence Freezing', midas: 'AI State-Graph extracts return date (OOO_FROZEN)', competitor: 'OOO reply detection' },
      { capability: 'Embedded Capture Modals & Autoresponders', midas: '1-line widget.js + progressive profiling + Cart Recovery', competitor: 'Not included' },
      { capability: 'Entry Pricing', midas: 'Scout Free Forever ($0) · Chief $35/mo', competitor: 'No free plan ($39/mo base)' },
    ],
  },
  beehiiv: {
    slug: 'beehiiv',
    competitorName: 'Beehiiv',
    headline: 'MIDAS vs Beehiiv: Headless Newsletter Gongs + Hosted Web Archives',
    answerBlock:
      'MIDAS Town Crier combines headless, Shadow-DOM embeddable newsletter forms (with match-host color palettes and Cart Recovery) with SEO-indexed hosted Gong web archives and RSS 2.0 feeds. Each Gong isolates sending onto a dedicated brand mailbox, triggers sub-60s welcome autoresponders, and runs globally via Dodo Payments.',
    rows: [
      { capability: 'Website Integration Model', midas: 'Shadow-DOM modal/inline embed + match-host palette + Next.js proxy', competitor: 'Hosted portal / iframe embeds' },
      { capability: 'Hosted Archives & RSS 2.0', midas: 'Built-in /g/:handle/:slug pages + RSS 2.0 + JSON-LD', competitor: 'Hosted publication site' },
      { capability: 'Cold B2B Outbound & Behavioral Events', midas: 'Full multi-step Spintax + POST /api/events/track', competitor: 'Not designed for cold outbound' },
      { capability: 'Welcome Autoresponder & Cart Recovery', midas: 'Sub-60s welcome + partial capture recovery engine', competitor: 'Automation workflows (paid tiers)' },
      { capability: 'Pricing up to 10,000 Subscribers', midas: 'Scout $0 (1K subs) · Chief $35/mo (10K subs)', competitor: 'Lite $59/mo ($49 annual) · Pro $109/mo' },
    ],
  },
  lemlist: {
    slug: 'lemlist',
    competitorName: 'lemlist',
    headline: 'MIDAS vs lemlist: Developer-Native Outbound & Audience Infrastructure',
    answerBlock:
      'MIDAS offers lemlist-style personalized outbound sequencing with Spintax and multi-sender rotation while adding developer-first infrastructure: an OAuth 2.1 MCP server for Claude, ChatGPT, Gemini, and Cursor, official TypeScript/React and Python SDKs, Knowledge Base grounded reply handling, and built-in Town Crier newsletter channels starting free on Scout.',
    rows: [
      { capability: 'AI Agent Control (MCP & SDKs)', midas: 'Native Streamable HTTP MCP + @midas-aem/client + PyPI SDK', competitor: 'REST API + MCP' },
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
      { capability: 'Remote OAuth MCP + Hosted Archives', midas: 'Included on all plans (Scout Free onward)', competitor: 'Not available' },
      { capability: 'Agency Domain Scaling', midas: 'Syndicate supports up to 100 domains & 250 senders ($99/mo)', competitor: 'Per-slot / per-addon pricing' },
    ],
  },
  mailchimp: {
    slug: 'mailchimp',
    competitorName: 'Mailchimp',
    headline: 'MIDAS vs Mailchimp: Free 1,000-Subscriber Haven, Cart Recovery & Outbound',
    answerBlock:
      'After Mailchimp cut its free tier to 250 contacts and 500 sends/month, MIDAS gives creators, startups, and SMBs 1,000 subscribers and 2,000 emails/month free forever on Scout—with 1-line Shadow-DOM modals, match-host palettes, signup Cart Recovery, and bring-your-own Mailgun/Resend/SMTP economics.',
    rows: [
      { capability: 'Free Tier Allowance', midas: 'Scout $0 Forever: 1,000 subscribers + 2,000 emails/mo', competitor: '250 contacts + 500 sends/mo' },
      { capability: 'Developer Integration DX', midas: 'export { POST } from "@midas-aem/client/next" + OAuth MCP', competitor: 'Legacy REST SDK / heavyweight embeds' },
      { capability: 'Progressive Capture Cart Recovery', midas: 'Built-in email-first Step 1 partial capture + 1-click resume', competitor: 'E-commerce store plugin required' },
      { capability: 'Host-Matching Design', midas: 'Auto-samples host CSS variables & colors in Shadow DOM', competitor: 'Iframe / hardcoded CSS forms' },
      { capability: 'Cold B2B Sales Outreach', midas: 'Native multi-sender rotation & AI State-Graph replies', competitor: 'Strictly prohibited' },
    ],
  },
  convertkit: {
    slug: 'convertkit',
    competitorName: 'Kit (ConvertKit)',
    headline: 'MIDAS vs Kit (ConvertKit): Headless Gongs, Artifacts & SaaS Events',
    answerBlock:
      'MIDAS gives technical founders and creators Kit-style subscriber tagging, hosted archives with RSS 2.0 feeds, and sub-60s welcome lead-magnet delivery (via smart Artifact links or MIME attachments), saving up to $104/mo at 10,000 subscribers while adding behavioral triggers and OAuth MCP control.',
    rows: [
      { capability: 'Pricing at 10,000 Subscribers', midas: 'Chief $35/mo (10K subs + 10K cold leads)', competitor: 'Creator $139/mo (10K subs)' },
      { capability: 'Lead-Magnet Delivery', midas: 'Tracked {{artifact:slug}} smart links & MIME attachments', competitor: 'Single incentive email file' },
      { capability: 'Product & SaaS Event Emails', midas: 'Native POST /api/events/track + idempotency keys', competitor: 'Basic tag/purchase webhooks' },
      { capability: 'Progressive Form Recovery', midas: 'Captures email on Step 1 & nudges incomplete signups', competitor: 'Submit-only forms' },
      { capability: 'AI Agent & MCP Support', midas: 'Built-in OAuth 2.1 MCP + @midas-aem/client + Python SDK', competitor: 'Hosted OAuth MCP' },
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
    ogImage?: string | null;
  }): string {
    const canonical = `${options.baseUrl}${options.path}`;
    const resolvedOg =
      options.ogImage || `${options.baseUrl}/og.png?title=${encodeURIComponent(options.title)}`;
    const ldJsonScripts = options.schemas
      .map((s) => `<script type="application/ld+json">${JSON.stringify(s).replace(/</g, '\\u003c')}</script>`)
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
  <meta property="og:image" content="${esc(resolvedOg)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  <meta name="twitter:image" content="${esc(resolvedOg)}" />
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
    main { max-width: 1140px; margin: 0 auto; padding: 40px 24px; }
    .docs-subnav { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 20px; }
    .docs-subnav a { font-size: 12px; font-weight: 700; padding: 6px 12px; border-radius: 10px; background: #fff; color: var(--royal); border: 1px solid rgba(212,175,55,0.45); text-decoration: none; }
    .docs-subnav a.active { background: var(--royal); color: #fff; }
    .card { background: var(--card); border: 1px solid rgba(212,175,55,0.4); border-radius: 20px; padding: 28px; margin-bottom: 24px; box-shadow: 0 4px 20px -2px rgba(31,17,36,0.05); }
    h1 { font-size: 32px; line-height: 1.15; margin: 0 0 12px; color: var(--royal-dark); }
    h2 { font-size: 20px; margin: 0 0 10px; color: var(--royal); }
    h3 { font-size: 16px; margin: 0 0 6px; }
    .answer { background: #FCFAFD; border-left: 4px solid var(--gold); padding: 14px 18px; border-radius: 0 12px 12px 0; font-size: 15px; margin-bottom: 18px; line-height: 1.6; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 12px; border-bottom: 1px solid rgba(212,175,55,0.3); }
    th { background: #F7F1F7; color: var(--royal); font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
    pre { background: #1F1124; color: #F7F1F7; padding: 16px; border-radius: 12px; overflow-x: auto; font-size: 13px; }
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
        <a href="${esc(options.baseUrl)}/">Home</a>
        <a href="${esc(options.baseUrl)}/architecture">Architecture</a>
        <a href="${esc(options.baseUrl)}/deliverability">Deliverability</a>
        <a href="${esc(options.baseUrl)}/pricing">Pricing</a>
        <a href="${esc(options.baseUrl)}/playground">Playground</a>
        <a href="${esc(options.baseUrl)}/docs">Docs</a>
        <a class="cta" href="${esc(options.baseUrl)}/dashboard/signup">Start Free</a>
      </nav>
    </div>
  </header>
  <main>${options.bodyHtml}</main>
  <footer>
    <span>&copy; 2026 MIDAS Autonomous Email Infrastructure · Pyrexx</span>
    <span>
      <a href="${esc(options.baseUrl)}/vs/ozigi">vs Ozigi</a> &middot;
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

  private docsSubnav(baseUrl: string, activePath: string): string {
    const links: Array<[string, string]> = [
      ['/docs', 'Overview & Auth'],
      ['/docs/mcp-server', 'MCP Server'],
      ['/docs/shadow-dom-embeds', 'Shadow DOM Embeds'],
      ['/docs/outbound-api', 'Cold Outbound API'],
      ['/docs/events-and-webhooks', 'Events & Webhooks'],
    ];
    return `<div class="docs-subnav">${links
      .map(
        ([href, label]) =>
          `<a href="${esc(baseUrl + href)}" class="${activePath === href ? 'active' : ''}">${esc(label)}</a>`
      )
      .join('')}</div>`;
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
        'Multi-Agent OAuth 2.1 MCP Server',
        'Shadow DOM Newsletter Embeds',
        'Automated Multi-Mailbox Warmup & Rotation',
        'AI State-Graph Reply & OOO Handling',
        'Behavioral Transactional Events API',
        'Signup Cart Recovery',
      ],
      offers: Object.values(PLAN_TIERS).map((tier) => ({
        '@type': 'Offer',
        name: tier.displayName,
        price: String(tier.priceUsdMonthly),
        priceCurrency: 'USD',
      })),
    };
  }

  private techArticleSchema(baseUrl: string, path: string, headline: string, description: string) {
    return {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline,
      description,
      url: `${baseUrl}${path}`,
      datePublished: '2026-11-28',
      dateModified: '2026-12-09',
      author: { '@type': 'Organization', name: 'MIDAS Engineering' },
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

  public renderArchitectureHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/architecture',
      title: 'MIDAS System Architecture — OAuth 2.1 MCP Server, Shadow DOM & Deliverability Engine',
      description:
        'Engineering deep-dive into MIDAS: Domain vs Sender separation, PostgreSQL FOR UPDATE SKIP LOCKED pacing, Shadow DOM newsletter isolation, and OAuth 2.1 MCP.',
      schemas: [
        this.techArticleSchema(
          baseUrl,
          '/architecture',
          'MIDAS System Architecture: Dual-Engine Outbound, Shadow DOM & MCP',
          'Engineering deep-dive into Domain/Sender decoupling, SKIP LOCKED pacing, Shadow DOM embeds, and OAuth 2.1 MCP.'
        ),
        this.breadcrumbSchema(baseUrl, [
          { name: 'Home', path: '/' },
          { name: 'Architecture', path: '/architecture' },
        ]),
      ],
      bodyHtml: `
        <section class="card">
          <span class="pill">SYSTEM ARCHITECTURE · v${esc(APP_VERSION)}</span>
          <h1 style="margin-top:10px;">How MIDAS Is Engineered: Dual-Engine Isolation, Shadow DOM &amp; Agent-Native MCP</h1>
          <div class="answer">
            MIDAS separates outbound cold prospecting from permission-based newsletters at both the database and DNS layers. Every dispatch passes through PostgreSQL row-level <code>SKIP LOCKED</code> claims, atomic sender slot updates, 20-second cooldowns, and automated 5%-bounce circuit breakers—while developers and creators control everything via an OAuth 2.1 MCP server and Shadow-DOM Web Components.
          </div>
        </section>

        <section class="card">
          <h2>1. Why We Decoupled <code>Domain</code> From <code>Sender</code></h2>
          <p>Legacy sales tools mix DNS authentication with daily sending quotas. MIDAS splits <strong>Domain</strong> (root/subdomain DNS, SPF/DKIM/DMARC/BIMI, encrypted Mailgun/Resend/SMTP credentials, and health circuit breakers) from <strong>Sender</strong> (individual mailboxes like <code>alex@</code> or <code>community@</code>, warmup ramp day, and atomic intraday counters).</p>
          <pre>UPDATE "Sender"
SET "sent_count_today" = "sent_count_today" + 1, "last_dispatched_at" = NOW()
WHERE id = $1 AND "sent_count_today" &lt; "daily_limit"
RETURNING id;</pre>
        </section>

        <section class="card">
          <h2>2. Bounded Sweep Pacing &amp; Multi-Scheduler Safety</h2>
          <p>Serverless crons (Vercel Cron + GitHub Actions + Upstash QStash) can overlap. MIDAS enforces mutual exclusion via a database-backed <code>CronLock</code> table and claims at most <strong>5 emails per tick</strong> with <code>FOR UPDATE SKIP LOCKED</code>, guaranteeing zero burst spikes and zero double-sends.</p>
        </section>

        <section class="card">
          <h2>3. Why We Chose Shadow DOM Web Components Over Iframes</h2>
          <p>Iframes break mobile height reflow and feel disconnected from host websites; raw injected HTML collides with Tailwind/Bootstrap stylesheets. Town Crier embeds attach a <code>ShadowRoot</code> (<code>mode: 'open'</code>), automatically sample host CSS variables (<code>match-host</code>), validate email typos inline, and authenticate with write-only <code>midas_pk_</code> keys.</p>
        </section>

        <section class="card">
          <h2>4. Agent-Native OAuth 2.1 + CIMD MCP Transport (Zero Browser Scraping)</h2>
          <p>Rather than relying on fragile Chrome extensions that hijack user browser sessions, MIDAS exposes a stateless Streamable HTTP MCP server at <code>POST ${esc(baseUrl)}/mcp</code> (OAuth 2.1 + CIMD + DCR) and <code>/api/mcp</code>, plus a stdio bridge (<code>npx @midas-aem/client mcp</code>).</p>
          <div style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap;">
            <a class="btn" href="${esc(baseUrl)}/docs/mcp-server">Explore MCP Specification &rarr;</a>
            <a class="btn-ghost" href="${esc(baseUrl)}/playground">Try Interactive Playground</a>
          </div>
        </section>
      `,
    });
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
                  .map((b) => {
                    const issueSlugOrId = b.slug || b.id;
                    const summaryText = b.excerpt || String(b.body || '').slice(0, 180).replace(/\s+/g, ' ');
                    return `<article style="padding:16px 0;border-bottom:1px solid rgba(212,175,55,0.28);">
                      <p style="font-size:11px;color:#7A4E7A;font-weight:700;margin:0;">${new Date(b.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}${b.deliveryMode === 'WEB_ONLY' ? ' · WEB ESSAY' : ''}</p>
                      <h3 style="margin:4px 0;"><a href="${esc(baseUrl + canonicalPath)}/issues/${esc(issueSlugOrId)}" style="color:#1F1124;text-decoration:none;">${esc(b.subject)}</a></h3>
                      <p style="font-size:13px;opacity:0.8;margin:4px 0 8px;">${esc(summaryText)}...</p>
                      <a href="${esc(baseUrl + canonicalPath)}/issues/${esc(issueSlugOrId)}" style="font-size:12px;font-weight:700;color:#4A2559;">Read Full Issue &rarr;</a>
                    </article>`;
                  })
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
    const seoDesc = broadcast.seoDescription || broadcast.excerpt || cleanBody.slice(0, 155).replace(/\s+/g, ' ');

    return this.wrapPage({
      baseUrl,
      path: issuePath,
      brandTitle: brandName,
      rssUrl: `${baseUrl}${archivePath}/rss.xml`,
      ogImage: broadcast.coverImageUrl || null,
      title: `${broadcast.subject} — ${gong.name}`,
      description: seoDesc,
      schemas: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: broadcast.subject,
          description: seoDesc,
          ...(broadcast.coverImageUrl ? { image: broadcast.coverImageUrl } : {}),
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
          ${broadcast.coverImageUrl ? `<img src="${esc(broadcast.coverImageUrl)}" alt="${esc(broadcast.subject)}" style="width:100%;max-height:380px;object-fit:cover;border-radius:14px;margin-bottom:18px;" />` : ''}
          <iframe title="Newsletter Issue" srcdoc="${esc(wrappedPreview)}" style="width:100%;min-height:540px;border:1px solid rgba(212,175,55,0.35);border-radius:14px;background:#fff;" sandbox=""></iframe>
        </article>
        <section class="card">
          <h2>Subscribe to ${esc(gong.name)}</h2>
          <script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async></script>
          <div data-town-crier-embed data-key="${esc(gong.publishableKey || '')}" data-gong="${esc(gong.slug)}" data-layout="horizontal" data-fields="email"></div>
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
    const itemUrl = `${channelLink}/issues/${b.slug || b.id}`;
    return `    <item>
      <title>${esc(b.subject)}</title>
      <link>${esc(itemUrl)}</link>
      <guid isPermaLink="true">${esc(itemUrl)}</guid>
      <pubDate>${new Date(b.createdAt).toUTCString()}</pubDate>
      <description>${esc(b.excerpt || String(b.body || '').slice(0, 600))}</description>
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
      title: 'MIDAS Pricing — Scout Free Forever (1,000 Subs), Chief $35/mo, Syndicate $99/mo',
      description: 'Transparent SaaS infrastructure tiers for cold outbound sequences, OAuth MCP automation, and Town Crier Shadow-DOM newsletters.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Pricing', path: '/pricing' }]),
      ],
      bodyHtml: `
        <section class="card">
          <h1>MIDAS Infrastructure Pricing</h1>
          <div class="answer">
            MIDAS offers three self-serve infrastructure tiers: Scout ($0 forever for 2,000 emails/month, 1,000 newsletter subscribers, 500 cold leads, 1 domain, 2 mailboxes, 2 Gongs, and the newsletter signup GitHub integration), Chief ($35/month founding rate for 15,000 emails/month, 10,000 subs/leads, 10 domains, autonomous AI replies, and GitHub PR integration for newsletter, blog, and custom workflows), and Syndicate ($99/month for 100,000 emails/month across 100 domains).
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
    const publishedDate = '2026-12-09';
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
      title: 'MIDAS Developer Documentation — OAuth MCP Server, Shadow DOM Embeds & Cold Email API',
      description: 'Complete reference for @midas-aem/client and CLI, Zero-CLI Next.js proxy, midas_pk_ Shadow DOM embeds, cold email API, Transactional & Operational Email API (Brevo), Behavioral Events, and OAuth 2.1 MCP.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.techArticleSchema(baseUrl, '/docs', 'MIDAS Developer Platform Overview', 'Authentication planes, SDKs, OAuth MCP server, and API integration overview.'),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Developer Docs', path: '/docs' }]),
      ],
      bodyHtml: `
        ${this.docsSubnav(baseUrl, '/docs')}
        <section class="card">
          <span class="pill">DEVELOPER PLATFORM DOCUMENTATION (v${esc(APP_VERSION)})</span>
          <h1 style="margin-top:10px;">MIDAS Cold Email API, Shadow DOM &amp; OAuth MCP Documentation</h1>
          <div class="answer">
            MIDAS exposes a complete developer platform across write-only Gong Publishable Keys (<code>midas_pk_...</code>), scoped Secret Keys (<code>midas_live_...</code>), and Multi-Agent OAuth 2.1 tokens (<code>midas_oat_...</code>) powering the TypeScript/React/Next.js SDK, Python SDK, cold sequences, Behavioral Events, and Streamable HTTP MCP Server at <code>${esc(baseUrl)}/mcp</code>.
          </div>
          <div class="grid" style="margin-top:18px;">
            <div style="padding:16px;background:#FCFAFD;border:1px solid rgba(212,175,55,0.35);border-radius:14px;">
              <h3><a href="${esc(baseUrl)}/docs/mcp-server" style="color:#4A2559;text-decoration:none;">1. Remote OAuth MCP Server &rarr;</a></h3>
              <p style="font-size:13px;">Connect Claude, ChatGPT, Gemini, or Cursor via OAuth 2.1 + CIMD/DCR or <code>npx @midas-aem/client mcp</code>.</p>
            </div>
            <div style="padding:16px;background:#FCFAFD;border:1px solid rgba(212,175,55,0.35);border-radius:14px;">
              <h3><a href="${esc(baseUrl)}/docs/shadow-dom-embeds" style="color:#4A2559;text-decoration:none;">2. Shadow DOM Embeds &rarr;</a></h3>
              <p style="font-size:13px;">1-line newsletter modals with zero CSS conflicts, Cart Recovery, and Next.js App Router proxy.</p>
            </div>
            <div style="padding:16px;background:#FCFAFD;border:1px solid rgba(212,175,55,0.35);border-radius:14px;">
              <h3><a href="${esc(baseUrl)}/docs/outbound-api" style="color:#4A2559;text-decoration:none;">3. Cold Outbound API &rarr;</a></h3>
              <p style="font-size:13px;">Bounded 5-send sweeps, multi-sender rotation, adaptive Spintax, Artifacts, and pre-flight grading.</p>
            </div>
            <div style="padding:16px;background:#FCFAFD;border:1px solid rgba(212,175,55,0.35);border-radius:14px;">
              <h3><a href="${esc(baseUrl)}/docs/events-and-webhooks" style="color:#4A2559;text-decoration:none;">4. Events &amp; Webhooks &rarr;</a></h3>
              <p style="font-size:13px;">Trigger transactional emails via <code>POST /api/events/track</code> &amp; <code>/api/signals/ingest</code> and verify HMAC-SHA256 webhooks.</p>
            </div>
          </div>
        </section>

        <section class="card">
          <h2>60-Second SDK &amp; Sandbox Quickstart</h2>
          <pre>npm install @midas-aem/client
npx @midas-aem/client init

# Or Python:
pip install midas-aem</pre>
          <table>
            <thead><tr><th>Variable</th><th>Exposure</th><th>Purpose</th></tr></thead>
            <tbody>
              <tr><td><code>MIDAS_API_KEY</code></td><td>Server Secret</td><td>Scoped key (<code>midas_live_...</code>) for SDKs, Next.js proxy, Events &amp; CLI MCP</td></tr>
              <tr><td><code>MIDAS_PUBLISHABLE_KEY</code></td><td>Public Browser</td><td>Write-only Gong key (<code>midas_pk_...</code>) for HTML/Webflow embeds</td></tr>
              <tr><td><code>MIDAS_BASE_URL</code></td><td>Server / Client</td><td>Target host (<code>${esc(baseUrl)}</code>)</td></tr>
              <tr><td><code>MIDAS_WEBHOOK_SECRET</code></td><td>Server Secret</td><td>Signing secret (<code>whsec_...</code>) for HMAC webhook verification</td></tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h2>Machine-Readable Specs for AI Agents</h2>
          <ul style="font-size:13px;line-height:2;">
            <li><a href="${esc(baseUrl)}/docs.md" target="_blank" rel="noreferrer"><strong>Markdown Twin (/docs.md)</strong></a></li>
            <li><a href="${esc(baseUrl)}/llms.txt" target="_blank" rel="noreferrer"><strong>llms.txt Index (/llms.txt)</strong></a></li>
            <li><a href="${esc(baseUrl)}/llms-full.txt" target="_blank" rel="noreferrer"><strong>Bundled LLM Context (/llms-full.txt)</strong></a></li>
            <li><a href="${esc(baseUrl)}/openapi.json" target="_blank" rel="noreferrer"><strong>OpenAPI 3.1.0 Schema (/openapi.json)</strong></a></li>
            <li><a href="${esc(baseUrl)}/.well-known/mcp.json" target="_blank" rel="noreferrer"><strong>MCP Server Card (/.well-known/mcp.json)</strong></a></li>
          </ul>
        </section>
      `,
    });
  }

  public renderDocsMcpHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/mcp-server',
      title: 'MIDAS MCP Server Setup — Cold Email & Newsletter Automation for Claude, ChatGPT & Gemini',
      description: 'Connect Claude, ChatGPT, Gemini, Cursor, and Windsurf to MIDAS via OAuth 2.1 Streamable HTTP (/mcp) or npx @midas-aem/client mcp.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.techArticleSchema(baseUrl, '/docs/mcp-server', 'MIDAS Model Context Protocol (MCP) Server', 'Remote OAuth 2.1 Streamable HTTP and stdio bridge guide.'),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Docs', path: '/docs' }, { name: 'MCP Server', path: '/docs/mcp-server' }]),
      ],
      bodyHtml: `
        ${this.docsSubnav(baseUrl, '/docs/mcp-server')}
        <section class="card">
          <span class="pill">MODEL CONTEXT PROTOCOL (${MCP_PROTOCOL_VERSIONS.map((v) => esc(v)).join(' &amp; ')})</span>
          <h1 style="margin-top:10px;">MIDAS Multi-Agent OAuth 2.1 MCP Server</h1>
          <div class="answer">
            Connect Claude, ChatGPT, Gemini, or Cursor in one click via <code>${esc(baseUrl)}/mcp</code> using native OAuth 2.1 + PKCE + CIMD/DCR (no manual API key copying required), or connect locally using <code>npx @midas-aem/client mcp</code> and a <code>midas_live_</code> Bearer key.
          </div>
          <h2>1. Remote OAuth 2.1 Connector URL (Claude / ChatGPT / Gemini)</h2>
          <pre>${esc(baseUrl)}/mcp</pre>
          <h2>2. Local Stdio Bridge (.mcp.json)</h2>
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
        </section>
      `,
    });
  }

  public renderDocsShadowDomHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/shadow-dom-embeds',
      title: 'MIDAS Shadow DOM Newsletter Embeds — Zero CSS Conflicts & Next.js Proxy',
      description: 'Embed isolated newsletter signup modals and inline forms using Shadow DOM Web Components, write-only midas_pk_ keys, match-host theming, and @midas-aem/client/next.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.techArticleSchema(baseUrl, '/docs/shadow-dom-embeds', 'Shadow DOM Newsletter Embeds vs Iframes', 'Encapsulated Web Component architecture, match-host palette sampling, and Cart Recovery.'),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Docs', path: '/docs' }, { name: 'Shadow DOM Embeds', path: '/docs/shadow-dom-embeds' }]),
      ],
      bodyHtml: `
        ${this.docsSubnav(baseUrl, '/docs/shadow-dom-embeds')}
        <section class="card">
          <span class="pill">SHADOW DOM WEB COMPONENTS · ZERO-CSS BLEED</span>
          <h1 style="margin-top:10px;">Shadow DOM Newsletter Embeds vs. Legacy Iframes</h1>
          <div class="answer">
            Unlike Substack or Beehiiv iframes that break responsive layouts and clash with site styling, MIDAS renders modals and inline signup forms inside an encapsulated Shadow DOM root via <code>@midas-aem/client</code> and <code>widget.js</code>. Forms automatically sample your host site colors (<code>match-host</code>), catch email typos inline, capture abandoned signups for Cart Recovery, and protect secret keys with write-only <code>midas_pk_</code> tokens or a 1-line Next.js proxy.
          </div>
          <h2>1. Universal 1-Line HTML Drop-In (Static Sites / Webflow / Astro)</h2>
          <pre>&lt;script src="${esc(baseUrl)}/api/public/town-crier/widget.js" async&gt;&lt;/script&gt;

&lt;button
  data-town-crier-modal
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="weekly-alpha"
  data-theme-mode="match-host"
  data-progressive-steps="true"
  data-fields="email,name,cadence"&gt;
  Subscribe
&lt;/button&gt;</pre>
          <h2>2. Zero-CLI Next.js App Router Proxy &amp; React SDK</h2>
          <pre>// app/api/midas/subscribe/route.ts (reads server-only MIDAS_API_KEY)
export { POST } from '@midas-aem/client/next';

// components/SubscribeCTA.tsx
'use client';
import { MidasModal, MidasEmbed } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    &lt;MidasModal endpoint="/api/midas/subscribe" gongId="weekly-alpha" themeMode="match-host" progressiveSteps&gt;
      Subscribe to Newsletter
    &lt;/MidasModal&gt;
  );
}</pre>
          <p style="margin-top:16px;"><a class="btn" href="${esc(baseUrl)}/playground">Try Interactive Shadow DOM Builder &rarr;</a></p>
        </section>
      `,
    });
  }

  public renderDocsOutboundHtml(baseUrl: string): string {
    return this.wrapPage({
      baseUrl,
      path: '/docs/outbound-api',
      title: 'MIDAS Cold Email Outbound API — Rotation, Spintax & Pre-Flight Grader',
      description: 'Automate B2B cold outreach campaigns with atomic sender rotation, bounded 5-send sweeps, adaptive Spintax, Knowledge Base grounding, and OOO freezing.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.techArticleSchema(baseUrl, '/docs/outbound-api', 'MIDAS Cold Email Outbound API', 'Campaign endpoints, bounded queue sweeps, deliverability grading, and lead enrichment.'),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Docs', path: '/docs' }, { name: 'Outbound API', path: '/docs/outbound-api' }]),
      ],
      bodyHtml: `
        ${this.docsSubnav(baseUrl, '/docs/outbound-api')}
        <section class="card">
          <span class="pill">COLD SEQUENCE ENGINE · DELIVERABILITY-FIRST</span>
          <h1 style="margin-top:10px;">Programmatic Cold Outbound &amp; Domain Protection API</h1>
          <div class="answer">
            The MIDAS Outbound API decouples root DNS identity (<code>Domain</code>) from individual rotating mailboxes (<code>Sender</code>). All outbound campaigns dispatch through bounded 5-send sweeps with 20-second sender cooldowns, recipient local-timezone scheduling, adaptive ultra-personalization, Knowledge Base AI reply triage, and automatic 5%-bounce circuit breakers.
          </div>
          <table>
            <thead><tr><th>Endpoint</th><th>Scope</th><th>Purpose</th></tr></thead>
            <tbody>
              <tr><td><code>POST /api/campaigns</code></td><td><code>campaigns:write</code></td><td>Create sequence (supports <code>Idempotency-Key</code>)</td></tr>
              <tr><td><code>POST /api/campaigns/:id/leads</code></td><td><code>campaigns:write</code></td><td>Attach owned leads and reconcile queue</td></tr>
              <tr><td><code>POST /api/campaigns/:id/dispatch-now</code></td><td><code>campaigns:write</code></td><td>Trigger bounded send sweep (&le; 5 emails)</td></tr>
              <tr><td><code>POST /api/campaigns/:id/drafts/grade</code></td><td><code>campaigns:read</code></td><td>Audit spam lexicon, Spintax entropy, CAN-SPAM &amp; live link health</td></tr>
              <tr><td><code>POST /api/leads/:id/enrich</code></td><td><code>leads:write</code></td><td>Synthesize B2B company summary &amp; personalization opener</td></tr>
              <tr><td><code>POST /api/sandbox/test-send</code></td><td><code>campaigns:write</code></td><td>Send Zero-Setup Sandbox test email to workspace owner inbox</td></tr>
            </tbody>
          </table>
        </section>
      `,
    });
  }

  public renderDocsEventsHtml(baseUrl: string): string {
    const webhookEventHtml = WEBHOOK_EVENTS.map((event) => {
      const envelope = buildWebhookExampleEnvelope(event.name);
      return `<details style="margin:10px 0;"><summary><code>${esc(event.name)}</code> — ${esc(event.label)}</summary><p>${esc(event.description)}</p><pre>${esc(JSON.stringify(envelope, null, 2))}</pre></details>`;
    }).join('\n');
    return this.wrapPage({
      baseUrl,
      path: '/docs/events-and-webhooks',
      title: 'MIDAS Behavioral Events, Signals API & HMAC-Signed Webhooks',
      description: 'Emit product events via POST /api/events/track and 3rd-party Clay/Stripe/GitHub signals via POST /api/signals/ingest.',
      schemas: [
        this.softwareSchema(baseUrl),
        this.techArticleSchema(baseUrl, '/docs/events-and-webhooks', 'Behavioral Events, Signals & Outbound Webhooks', 'SaaS event-driven email triggers, 3rd-party signals, idempotency keys, and constant-time HMAC verification.'),
        this.breadcrumbSchema(baseUrl, [{ name: 'Home', path: '/' }, { name: 'Docs', path: '/docs' }, { name: 'Events & Webhooks', path: '/docs/events-and-webhooks' }]),
      ],
      bodyHtml: `
        ${this.docsSubnav(baseUrl, '/docs/events-and-webhooks')}
        <section class="card">
          <span class="pill">SAAS TELEMETRY · SIGNAL PERSONALIZATION</span>
          <h1 style="margin-top:10px;">Behavioral Events, 3rd-Party Signals &amp; Signed CRM Webhooks</h1>
          <div class="answer">
            Send product lifecycle events (e.g. <code>trial.expiring</code>) to <code>POST ${esc(baseUrl)}/api/events/track</code> or push enriched buying signals from Clay, Stripe, Apollo, or GitHub to <code>POST ${esc(baseUrl)}/api/signals/ingest</code> for instant <code>{{signals.summary}}</code> sequence personalization.
          </div>
          <h2>1. Ingest a 3rd-Party Signal (Clay / n8n / Stripe)</h2>
          <pre>curl -X POST "${esc(baseUrl)}/api/signals/ingest" \\
  -H "Authorization: Bearer midas_live_YOUR_SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "email": "founder@acme.com",
    "source": "clay",
    "eventName": "hiring_gtm",
    "summary": "hiring a Founding GTM Engineer in Austin",
    "properties": { "hiring_role": "Founding GTM Engineer", "tech_stack": "Next.js" }
  }'</pre>
          <h2>2. Verify Outbound Webhooks (Node.js / Edge)</h2>
          <pre>import { MidasClient } from '@midas-aem/client';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get('x-midas-signature') || '';
  if (!MidasClient.verifyWebhookSignature(rawBody, sig, process.env.MIDAS_WEBHOOK_SECRET!)) {
    return Response.json({ error: 'Invalid signature' }, { status: 401 });
  }
  return Response.json({ received: true, payload: JSON.parse(rawBody) });
}</pre>
          <h2>3. Outbound Webhook Event Catalogue (${WEBHOOK_EVENTS.length} events)</h2>
          <p>Every delivery includes <code>${esc(WEBHOOK_SIGNATURE_HEADER)}</code>, <code>X-Midas-Event</code>, and <code>X-Midas-Attempt</code>. Endpoints may subscribe to <code>*</code> or any event below; unknown event names are rejected when an endpoint is created. Delivery is SSRF-protected with redirects blocked and up to 3 attempts.</p>
          ${webhookEventHtml}
        </section>
      `,
    });
  }

  public buildRobotsTxt(baseUrl: string): string {
    return [
      'User-agent: *',
      'Allow: /',
      'Allow: /og.png',
      'Allow: /dashboard-og.png',
      'Allow: /api/og',
      'Allow: /architecture',
      'Allow: /pricing',
      'Allow: /deliverability-benchmarks',
      'Allow: /docs',
      'Allow: /docs/',
      'Allow: /playground',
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
      'Disallow: /api/oauth',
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
      { path: '/architecture', priority: '0.95', freq: 'monthly' },
      { path: '/deliverability', priority: '0.9', freq: 'monthly' },
      { path: '/deliverability-benchmarks', priority: '0.9', freq: 'monthly' },
      { path: '/pricing', priority: '0.9', freq: 'weekly' },
      { path: '/town-crier', priority: '0.9', freq: 'monthly' },
      { path: '/playground', priority: '0.9', freq: 'weekly' },
      { path: '/docs', priority: '0.95', freq: 'weekly' },
      { path: '/docs/mcp-server', priority: '0.95', freq: 'weekly' },
      { path: '/docs/shadow-dom-embeds', priority: '0.95', freq: 'weekly' },
      { path: '/docs/outbound-api', priority: '0.9', freq: 'weekly' },
      { path: '/docs/events-and-webhooks', priority: '0.9', freq: 'weekly' },
      { path: '/vs/ozigi', priority: '0.85', freq: 'monthly' },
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
    return `# MIDAS — Cold Email Infrastructure, Shadow DOM Newsletters & OAuth MCP Server

> Dual-engine email infrastructure combining deliverability-protected cold B2B outreach (multi-mailbox rotation, bounded 5-send sweeps, Knowledge Base & Signal AI reply triage) with Town Crier newsletters (Shadow DOM embeds, write-only midas_pk_ keys, Cart Recovery, Hosted Archives) and a native OAuth 2.1 Model Context Protocol (MCP) server.

## Developer Documentation & Machine Specs
- [Documentation Hub](${baseUrl}/docs): Quickstart, Auth Planes, and Environment Variables.
- [MCP Server Guide](${baseUrl}/docs/mcp-server): Remote OAuth 2.1 Streamable HTTP (${baseUrl}/mcp) and stdio bridge.
- [Shadow DOM Embeds Guide](${baseUrl}/docs/shadow-dom-embeds): Encapsulated Web Components, match-host palette, Cart Recovery, and @midas-aem/client/next proxy.
- [Cold Outbound API](${baseUrl}/docs/outbound-api): Multi-sender rotation, adaptive Spintax, Pre-Flight Grader, Lead Enrichment, and Sandbox.
- [Events & Signals](${baseUrl}/docs/events-and-webhooks): Behavioral triggers (POST /api/events/track), 3rd-party signals (/api/signals/ingest), and HMAC webhooks.
- [Transactional & Operational Email API](${baseUrl}/docs#api-transactional): MIDAS managed sender (no provider setup) or BYO Brevo API/SMTP relay, templates, safe rendering, dry-run/simulate, idempotency, delivery logs, recipient groups, workspace roles and audit trail.
- [Full Markdown Docs](${baseUrl}/docs.md) | [Full LLM Context](${baseUrl}/llms-full.txt) | [OpenAPI 3.1](${baseUrl}/openapi.json) | [MCP Card](${baseUrl}/.well-known/mcp.json)

## MCP Capabilities (v${APP_VERSION})
- ${MCP_TOOLS.length} scope-guarded tools (${MCP_TOOLS.filter((t) => t.annotations.readOnlyHint).length} read-only, ${MCP_TOOLS.filter((t) => !t.annotations.readOnlyHint).length} write) for campaigns, leads, Town Crier newsletters, smart artifacts, transactional/template email, knowledge bases, inbox and workspace discovery.
- Protocol versions: ${MCP_PROTOCOL_VERSIONS.map((v) => `\`${v}\``).join(', ')}.
- Server identity and tool registry are generated from one source; clients can inspect live capabilities via \`server/discover\` or \`tools/list\` at any time.

## Product, Pricing & Comparisons
- [System Architecture](${baseUrl}/architecture): Dual-engine Domain/Sender isolation, SKIP LOCKED pacing, Shadow DOM & OAuth 2.1 MCP.
- [Pricing](${baseUrl}/pricing): Scout ($0 Free Forever, 2,000 emails/mo, 1,000 subs), Chief ($35/mo), Syndicate ($99/mo).
- [Comparisons](${baseUrl}/vs/ozigi): Also /vs/instantly, /vs/smartlead, /vs/lemlist, /vs/woodpecker, /vs/beehiiv, /vs/mailchimp, /vs/convertkit.

## Official Packages & Open Source Mirrors (Pyrexx-AI)
- TypeScript / React / Next.js SDK: \`npm install @midas-aem/client\` (https://github.com/Pyrexx-AI/midas-client)
- Python SDK: \`pip install midas-aem\` (https://github.com/Pyrexx-AI/midas-python)
- MCP Server & Registry Manifest: \`npx @midas-aem/client mcp\` (https://github.com/Pyrexx-AI/midas-mcp)
- Operations CLI: \`npx @midas-aem/client login\` (email OTP creates a \`midas_live_\` API key), then \`whoami\`, \`campaigns list|create\`, \`newsletter list|analytics\`, \`content draft\`, \`api <METHOD> /api/path\`.
`;
  }

  public buildDocsMarkdown(baseUrl: string): string {
    const toolLines = MCP_TOOLS.map((t) => `- \`${t.name}\` (\`${t.requiredScope}\`, ${t.annotations.readOnlyHint ? 'read-only' : 'write'}) — ${t.description}`).join('\n');
    const webhookEventLines = WEBHOOK_EVENTS.map((event) => {
      const envelope = buildWebhookExampleEnvelope(event.name);
      return [
        `### \`${event.name}\` — ${event.label} (${event.category})`,
        event.description,
        '',
        '\`\`\`json',
        JSON.stringify(envelope, null, 2),
        '\`\`\`',
      ].join('\n');
    }).join('\n\n');
    return `# MIDAS Developer Manual (v${APP_VERSION})

Base URL: \`${baseUrl}\`
- OAuth 2.1 Remote MCP URL: \`${baseUrl}/mcp\` (Claude, ChatGPT, Gemini, Cursor, Codex — supports CIMD, DCR, PKCE S256)
- MCP protocol versions supported: ${MCP_PROTOCOL_VERSIONS.map((v) => `\`${v}\``).join(', ')} (negotiated per request; supported versions are echoed, newer requests clamp to newest, older to oldest)
- MCP discovery card: \`${baseUrl}/.well-known/mcp.json\` (server version \`${APP_VERSION}\`, ${MCP_TOOLS.length} tools)
- Secret Server Key: \`Authorization: Bearer midas_live_YOUR_SECRET_KEY\`
- Publishable Browser Key: \`Authorization: Bearer midas_pk_YOUR_GONG_KEY\` (write-only single-contact ingestion pinned to 1 Gong)

## Environment Variables
- \`MIDAS_API_KEY\`: Server-only secret key (\`midas_live_...\`)
- \`MIDAS_PUBLISHABLE_KEY\`: Public browser key (\`midas_pk_...\`)
- \`MIDAS_BASE_URL\`: Target MIDAS host (\`${baseUrl}\`)
- \`MIDAS_WEBHOOK_SECRET\`: Webhook signing secret (\`whsec_...\`)

## 1. Shadow DOM Newsletter Embeds & Zero-CLI Next.js Proxy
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

## 2. Open Scoped APIs (\`midas_live_\` OR \`midas_oat_\` OAuth OR Session JWT)
- \`/api/campaigns/*\` (\`campaigns:read|write\`)
- \`/api/leads/*\` (\`leads:read|write\`)
- \`/api/signals/ingest\` (\`events:write\` or \`leads:write\`)
- \`/api/events/track\` & \`/api/events/rules\` (\`events:read|write\`)
- \`/api/artifacts\` (list), \`GET /api/artifacts/usage\` (plan usage meter: used, limit, remaining, maxFileSizeMb, attachment cap), \`POST /api/artifacts/link\` (SSRF-validated \`{{artifact:slug}}\` smart link), \`POST /api/artifacts/upload-url\` + \`POST /api/artifacts/finalize\` (signed direct uploads up to plan max: Scout 10MB, Chief 50MB, Syndicate 100MB; magic-byte inspection, filename cleaning, JPEG/PNG metadata strip, scanStatus), \`POST /api/artifacts/upload\` (legacy inline tracked LINK or MIME attachment; PDF/Office/image/MP4; max 4MB per request, MIME attachments up to 5MB on newsletters and Gongs only), \`GET /api/artifacts/:id/events\` (view/click/download log)
- \`GET /r/:token\` (public signed smart-link reader page; no personal data in the URL; records VIEW, or 410 with a friendly unavailable page when deleted/expired), \`GET /r/:token/click\` and \`GET /r/:token/download\` (record CLICK/DOWNLOAD and redirect; events also appear in lead activity)
- \`GET /api/leads/:id/activity\` (lead activity timeline including ARTIFACT_VIEW, ARTIFACT_CLICK and ARTIFACT_DOWNLOAD)
- \`POST /api/images/generate\` (\`campaigns:write\`; context-aware AI image generation from title, summary, section, audience, keywords, brand colours — returns hosted URL + alt text; 5 AI credits)
- \`/api/town-crier/*\` (dual auth: dashboard session or secret API key; reads require \`town_crier:read\`, edits/sequences require \`town_crier:write\`, test/queue/sweep sends require \`town_crier:send\`)
- \`POST /api/town-crier/recipients/import\` (CSV bulk import; requires a dashboard session or API key with \`town_crier:write\`; response: \`importedCount\`, \`totalRows\`, \`processedRows\`, \`insertedCount\`)
- \`GET /api/github/status\`, \`GET /api/github/repos\`, \`POST /api/github/plan-pr\`, \`GET /api/github/jobs/:id\` (dual auth; \`integrations:read\` for status/repos/job polling, \`integrations:write\` for planning). Connecting GitHub accounts and opening pull requests via REST stay dashboard-session only; MCP PR opening is approval-gated.
- \`/api/transactional/*\` (scopes \`transactional:read|send|admin\`, \`templates:read|write\`; server-only \`midas_live_\` keys, \`midas_pk_\` rejected) — see section 3.
- \`POST /api/integrations/pyro/import\` (\`leads:write\`; contact-level Pyro export import with \`roleAddressMode\`, dedupe, campaign attachment and \`customAttributes.pyro\` pass-through); \`POST /api/leads/blocklist/bulk\` (\`leads:write\`)
- \`/api/user/webhooks\` (API keys allowed with \`events:read\` for GET list/deliveries and \`events:write\` for create/delete/test/replay; dashboard sessions keep full access)
- \`/api/registrar/*\` (\`domains:read\` for search/contact-schema/orders/DNS list, \`domains:write\` for DNS mutations; buy/renew are dashboard-session only): Vercel Domains Registrar search/buy/order tracking and Vercel DNS record CRUD for managed domains (MIDAS-DOM-001). Pricing is USD: Vercel at-cost base + one platform fee per order (15%, $2 min, $50 max; configurable) returned as \`platformFee\`/\`totalPrice\`; Vercel \`expectedPrice\` is the base price. Buying a domain does not make it mail-ready — connect an ESP, verify DNS (SPF/DKIM/DMARC/MX), create a mailbox and pass a test send; the dashboard purchase flow shows this checklist.
- \`/api/catalog/*\` (\`town_crier:read|write\`): workspace catalog sources, JSON menu sync into normalized catalog items, and catalog media assets (MIDAS-NEWS-001 phase 0).
- \`/api/sandbox/*\`, \`/api/domains/*\`, \`/api/knowledge/*\`, \`/api/inbox/*\`

## 3. Transactional & Operational Email API (MIDAS-TXN-001)
Workspace/project-scoped transaction email through **MIDAS managed delivery** (platform Mailgun sender — no provider connection needed) or optionally a workspace's own Brevo HTTP API / SMTP relay, with templates, delivery logs and webhooks. When a workspace has no connected Brevo domain, sends fall back to the MIDAS managed sender: the platform address is used as From, the requested \`from\` becomes Reply-To, \`provider\` logs as \`midas\`, and the response includes a warning. Managed sending is configured by the server (\`AUTH_EMAIL_DOMAIN\`/\`AUTH_EMAIL_MAILGUN_KEY\`, \`MAILGUN_API_KEY\`, or \`TRANSACTIONAL_EMAIL_DOMAIN\`/\`TRANSACTIONAL_MAILGUN_KEY\` + optional \`TRANSACTIONAL_FROM_EMAIL\`/\`TRANSACTIONAL_FROM_NAME\`). Categories are \`transactional\` and \`operational\`; \`category: "marketing"\` is rejected (use Campaigns or Town Crier). Tracking is off by default and suppression is class-aware (marketing unsubscribes never block transactional/operational; hard bounces/complaints/all-scope blocks always do).

- \`POST /api/transactional/send\` (\`transactional:send\`): \`to\` (1–20 recipients, \`@group\` references or \`groups: []\`), \`cc\`/\`bcc\`, \`template\` slug OR inline \`subject\`/\`html\`/\`text\`, \`variables\`, \`from\`, \`replyTo\`, \`category\`, \`correlationId\`, \`metadata\`, \`idempotencyKey\` (or \`Idempotency-Key\` header), \`dryRun\`, \`simulate\`, \`projectSlug\`, optional \`attachments\` (only when the project has \`attachmentsEnabled\`; max 5 URL attachments, 5 MB each, SSRF-guarded). Returns per-recipient results; duplicates replay with \`status: "duplicate"\`; monthly quota errors are \`402 monthly_email_limit\`.
- \`POST /api/transactional/send-test\` (\`transactional:send\`): send to the caller's own account email.
- \`GET/POST/PATCH/DELETE /api/transactional/templates\` (+ \`/templates/seed\`, \`POST /templates/:slug/preview\`, \`POST /templates/:slug/send-test\`; scopes \`templates:read\` / \`templates:write\`): slug-unique-per-project templates with variables schema, version snapshots, safe renderer (HTML-escaped variables, URL validation, nested \`{{#if}}\`/\`{{#else}}\` inside \`{{#each}}\`, \`../\` parent paths), layouts and starters (\`shopping-request\`, \`order-alert\`, \`feedback-notice\`, \`fine-notice\`, \`internal-alert\`, \`account-notice\`).
- \`GET /api/transactional/logs\` (filters \`status\`, \`to\`, \`template\`, \`correlationId\`, \`from\`, \`to_date\`, \`limit\`, \`cursor\`; returns messages + status summary) and \`GET /api/transactional/logs/:id\`; \`POST /api/transactional/logs/:id/retry\` (\`transactional:send\`, failed/bounced only, suppression re-checked; bounded 3-attempt retries for transient errors).
- \`GET/POST/PATCH/DELETE /api/transactional/groups\` (\`slug\`, \`name\`, \`emails[]\`, \`active\`; \`transactional:read\` to read, \`transactional:admin\` to mutate).
- \`GET /api/transactional/usage\` (monthly quota + \`byCategory.transactional|operational\`).
- \`GET/POST /api/transactional/projects\`, \`PATCH /api/transactional/projects/:slug\` (\`attachmentsEnabled\` toggle; default off).
- \`GET/POST/PATCH/DELETE /api/transactional/members\` + \`GET /api/transactional/audit-logs\` (\`transactional:admin\`): workspace roles \`OWNER|ADMIN|DEVELOPER|VIEWER\` (owners/admins manage templates, projects, groups, Brevo and members; developers send/read; viewers read-only) and audit entries for template/group/project/Brevo/member/API-key changes.
- \`POST /api/transactional/esp/brevo/connect\`, \`GET /api/transactional/esp/brevo\`, \`POST /api/transactional/esp/brevo/verify\` (\`transactional:admin\`): encrypted Brevo API key and/or SMTP relay credentials (\`smtpLogin\`/\`smtpKey\`, \`smtp-relay.brevo.com:587\` STARTTLS), sender verification, webhook URL/token. Public webhook: \`POST /api/transactional/webhooks/brevo?token=...\` (delivered, hard/soft bounce, blocked, invalid_email, complaint; dedupe + all-scope suppression upsert).
- API key project binding: \`POST /api/api-keys\` accepts \`projectId\` or \`projectSlug\`; a bound key only reads/sends/logs within that project.
- Lead connection: \`POST /api/integrations/pyro/import\` (thin Pyro export adapter) and \`POST /api/leads/blocklist/bulk\` (suppression sync).
- Provider delivery webhooks: \`POST /api/webhooks/mailgun\` and \`POST /api/webhooks/resend\` also update transactional logs (matched by \`outbound_email_id\` or provider message id): delivered → \`DELIVERED\`; bounce/complaint → \`BOUNCED\`/\`COMPLAINED\` with all-scope blocklist upsert and bounce counters; permanent failures → \`FAILED\`; temporary Mailgun failures are ignored. Events emitted: \`transactional.delivered|bounced|complained|failed\`.
- Webhook events: \`transactional.sent|delivered|bounced|complained|failed|suppressed\`.
- Delivery states: \`QUEUED|SENDING|SENT|DELIVERED|BOUNCED|COMPLAINED|FAILED|SUPPRESSED|DRY_RUN|SIMULATED\`.

## 4. Durable Background Jobs
Long-running GitHub integration plans (\`github_plan_pr\`) are checkpointed in \`AgentJob\` and advanced in resumable ticks beyond the 300s serverless ceiling: each tick persists progress/manifest/completed files and requeues (\`QUEUED\`) until \`DONE\`. Tick budget is 210s with a 300s lease/heartbeat; the first tick starts immediately via \`waitUntil\`, job polling (\`GET /api/ai/agent-jobs/:id\` or \`/api/github/jobs/:id\`, every ~1.5–4s) kicks the next tick while the UI is open, and \`POST /api/cron/jobs\` (cron secret; called by the \`midas-frequent-scheduler\` GitHub Actions workflow every 5 minutes) resumes when the UI is closed. GitHub Actions is viable as the durable scheduler (existing workflow/secrets); QStash can call the same endpoint if \`QSTASH_*\` is configured; Vercel Hobby crons are daily-only. Polling returns lightweight \`result.progress\` (\`stage\`, \`completed\`, \`total\`) while running and the final result when \`DONE\`.

## 5. Operations CLI (@midas-aem/client)
- \`npx @midas-aem/client login --email you@example.com --url ${baseUrl}\` — email OTP (Supabase) → creates a \`midas_live_\` API key → stores it in \`~/.midas/config.json\` (mode 0600).
- \`npx @midas-aem/client login --key midas_live_...\` — save an existing key; \`logout\` removes it; \`whoami [--json]\` shows account/host/scopes.
- \`campaigns list|create\`, \`newsletter list|analytics\`, \`content draft --topic "...\"\`, \`api <METHOD> /api/path [--data '<json>']\` (works for every route, including \`/api/transactional/*\`), \`init\` (SDK/Next.js/React scaffolder), \`mcp\` (stdio-to-HTTP bridge).
- Flags: \`--json\`, \`--key <key>\`, \`--url <url>\`; env \`MIDAS_API_KEY\` and \`MIDAS_BASE_URL\` also work.

## 6. Errors & Tracing
- Error responses are JSON: \`{ "error": "message", "requestId": "..." }\` and carry an \`X-Request-Id\` header. Include that ID when contacting support.

## 7. Remote MCP Server & Tools (${MCP_TOOLS.length} tools)
- Transport: Streamable HTTP JSON-RPC 2.0 at \`POST ${baseUrl}/mcp\` (OAuth 2.1 or Bearer) and \`POST ${baseUrl}/api/mcp\`.
- Methods: \`initialize\`, \`server/discover\`, \`ping\`, \`tools/list\`, \`tools/call\`.
- Protocol negotiation: echo requested version when supported; newer requests clamp to \`${MCP_PROTOCOL_VERSIONS[0]}\`, older to \`${MCP_PROTOCOL_VERSIONS[MCP_PROTOCOL_VERSIONS.length - 1]}\`.

${toolLines}

## 8. Outbound Webhook Event Catalogue (${WEBHOOK_EVENTS.length} events)
- Signature header: \`${WEBHOOK_SIGNATURE_HEADER}: t=<unix_sec>,v1=<hex HMAC-SHA256 of "<timestamp>.<raw_body>">\`
- Additional headers: \`X-Midas-Event\`, \`X-Midas-Attempt\`, \`User-Agent: Midas-Webhook-Dispatcher/1.0\`
- Subscriptions accept wildcard \`*\` or any event name below; unknown names are rejected when creating an endpoint.
- Delivery is SSRF-protected with redirects blocked and up to 3 attempts. Reject timestamps older than 5 minutes.

${webhookEventLines}
`;
  }

  public buildLlmsFullTxt(baseUrl: string): string {
    return `${this.buildLlmsTxt(baseUrl)}\n\n---\n\n${this.buildDocsMarkdown(baseUrl)}`;
  }

  private buildManifestOpenApiPaths(): Record<string, any> {
    const securityFor = (auth: string): any[] => {
      switch (auth) {
        case 'user_or_api_key':
        case 'oauth_or_bearer':
        case 'admin':
          return [{ OAuth2: [] }, { SecretBearerAuth: [] }];
        case 'user':
          return [{ OAuth2: [] }];
        case 'api_key':
          return [{ SecretBearerAuth: [] }];
        case 'publishable_or_api_key':
          return [{ PublishableBearerAuth: [] }, { SecretBearerAuth: [] }];
        case 'publishable_key_optional':
          return [{ PublishableBearerAuth: [] }];
        default:
          return [];
      }
    };
    const paths: Record<string, any> = {};
    for (const route of routeManifest.routes) {
      const oaPath = route.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      const method = route.method.toLowerCase();
      const security = securityFor(route.auth);
      const operation: Record<string, any> = {
        summary: route.description,
        ...(security.length ? { security } : {}),
        ...(['post', 'put', 'patch'].includes(method)
          ? { requestBody: { required: false, content: { 'application/json': { schema: route.requestSchema } } } }
          : {}),
        responses: {
          '200': { description: 'Successful response', content: { 'application/json': { schema: route.responseSchema } } },
        },
        'x-midas-auth': route.auth,
        ...(route.scopes.length ? { 'x-midas-scopes': route.scopes } : {}),
      };
      paths[oaPath] = { ...(paths[oaPath] || {}), [method]: operation };
    }
    return paths;
  }

  public buildOpenApiSpec(baseUrl: string): object {
    return {
      openapi: '3.1.0',
      info: {
        title: 'MIDAS Autonomous Email, Shadow-DOM Newsletter & OAuth MCP API',
        version: APP_VERSION,
        description:
          'Deliverability-first cold outbound sequences, Town Crier Gong newsletters, Shadow-DOM embeds, Cart Recovery, Behavioral Events & Signals API, Transactional & Operational Email API (Brevo/Templates/Logs/Workspaces), Hosted Archives, and OAuth 2.1 MCP.',
      },
      servers: [{ url: baseUrl, description: 'MIDAS Production API Gateway' }],
      components: {
        securitySchemes: {
          OAuth2: {
            type: 'oauth2',
            flows: {
              authorizationCode: {
                authorizationUrl: `${baseUrl}/api/oauth/authorize`,
                tokenUrl: `${baseUrl}/api/oauth/token`,
                scopes: {
                  '*': 'Full workspace access',
                  'campaigns:write': 'Manage cold outbound campaigns',
                  'town_crier:write': 'Manage Gongs & subscribers',
                  'events:write': 'Track behavioral events & signals',
                  'transactional:read': 'Read transactional email logs, usage, templates and groups',
                  'transactional:send': 'Send transactional and operational email (including test sends and retries)',
                  'transactional:admin': 'Manage transactional projects, groups, members, audit logs and Brevo connection',
                  'templates:read': 'Read transactional email templates',
                  'templates:write': 'Create, update and delete transactional email templates',
                },
              },
            },
          },
          SecretBearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Workspace secret API key (midas_live_...).',
          },
          PublishableBearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Write-only Gong Publishable Key (midas_pk_...).',
          },
          CronSecretAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'Authorization',
            description: 'Cron secret as a Bearer token.',
          },
        },
        schemas: {
          SubscribeRequest: {
            type: 'object',
            required: ['email'],
            properties: {
              email: { type: 'string', format: 'email' },
              name: { type: 'string' },
              gongId: { type: 'string' },
              cadence: { type: 'string', enum: ['daily', 'weekly', 'biweekly', 'monthly'] },
              tags: { type: 'array', items: { type: 'string' } },
              metadata: { type: 'object', additionalProperties: true },
            },
          },
          SignalIngestRequest: {
            type: 'object',
            required: ['email', 'eventName'],
            properties: {
              email: { type: 'string', format: 'email' },
              source: { type: 'string', example: 'clay' },
              eventName: { type: 'string', example: 'hiring_gtm' },
              summary: { type: 'string', example: 'hiring a Founding GTM Engineer' },
              properties: { type: 'object', additionalProperties: true },
              idempotencyKey: { type: 'string' },
            },
          },
        },
      },
      security: [{ OAuth2: [] }, { SecretBearerAuth: [] }],
      paths: {
        ...this.buildManifestOpenApiPaths(),
        '/api/public/town-crier/subscribe': {
          post: {
            summary: 'Subscribe contact to a Town Crier Gong channel',
            security: [{ PublishableBearerAuth: [] }, { SecretBearerAuth: [] }],
            requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SubscribeRequest' } } } },
            responses: { '201': { description: 'Subscribed' } },
          },
        },
        '/api/signals/ingest': {
          post: {
            summary: 'Ingest 3rd-party buying signal (Clay, Stripe, GitHub, PostHog, n8n) onto Lead + evaluate trigger rules',
            requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SignalIngestRequest' } } } },
            responses: { '201': { description: 'Signal ingested' } },
          },
        },
        '/api/events/track': {
          post: { summary: 'Track behavioral product event', responses: { '201': { description: 'Processed' } } },
        },
        '/api/campaigns': {
          get: { summary: 'List cold outbound campaigns', responses: { '200': { description: 'Campaign list' } } },
          post: { summary: 'Create cold outbound campaign', responses: { '201': { description: 'Created' } } },
        },
        '/api/artifacts': {
          get: { summary: 'List tracked artifacts filtered by campaignId, gongId, or broadcastId (includes kind, mode, scanStatus, attachmentMode)', responses: { '200': { description: 'Artifact list' } } },
        },
        '/api/artifacts/usage': {
          get: { summary: 'Get artifact usage for a scope: used, limit, remaining, maxFileSizeMb, maxAttachmentSizeMb and plan', responses: { '200': { description: 'Usage meter' } } },
        },
        '/api/artifacts/link': {
          post: { summary: 'Create SSRF-validated {{artifact:slug}} smart link', responses: { '201': { description: 'Created' } } },
        },
        '/api/artifacts/upload-url': {
          post: { summary: 'Start signed direct upload: validates plan size/type, returns storage uploadUrl, headers and uploadToken', responses: { '201': { description: 'Upload session' }, '400': { description: 'Invalid file, scope or plan limit reached' } } },
        },
        '/api/artifacts/finalize': {
          post: { summary: 'Finalize signed upload: verifies bytes/type, strips metadata, scans and stores the artifact (scanStatus CLEAN required for sending)', responses: { '201': { description: 'Created' }, '400': { description: 'Invalid upload or scan rejection' }, '409': { description: 'Slug already exists' } } },
        },
        '/api/artifacts/upload/complete': {
          post: { summary: 'Alias for /api/artifacts/finalize', responses: { '201': { description: 'Created' } } },
        },
        '/api/artifacts/upload': {
          post: { summary: 'Upload artifact inline as tracked LINK or MIME_ATTACHMENT (multipart/form-data; PDF/Office/image/MP4, max 4MB per request; use upload-url for larger files)', responses: { '201': { description: 'Created' }, '413': { description: 'File exceeds the 4MB inline upload limit' } } },
        },
        '/api/artifacts/{id}/events': {
          get: { summary: 'List VIEW/CLICK/DOWNLOAD events recorded for an artifact', responses: { '200': { description: 'Event list' }, '404': { description: 'Artifact not found' } } },
        },
        '/r/{token}': {
          get: { summary: 'Public signed smart-link reader page (no PII in URL); records VIEW, or 410 with a friendly unavailable page when deleted/expired', responses: { '200': { description: 'Artifact reader page' }, '410': { description: 'Link unavailable' } } },
        },
        '/r/{token}/click': {
          get: { summary: 'Record CLICK for the signed link and redirect to the artifact destination; 410 when unavailable', responses: { '302': { description: 'Redirect to artifact' }, '410': { description: 'Link unavailable' } } },
        },
        '/r/{token}/download': {
          get: { summary: 'Record DOWNLOAD for the signed link and redirect to the artifact file; 410 when unavailable', responses: { '302': { description: 'Redirect to artifact' }, '410': { description: 'Link unavailable' } } },
        },
        '/api/leads/{id}/activity': {
          get: { summary: 'List lead activity timeline including artifact views, clicks and downloads', responses: { '200': { description: 'Activity list' }, '404': { description: 'Lead not found' } } },
        },
        '/api/images/generate': {
          post: { summary: 'Generate a context-aware AI editorial image (campaigns:write); returns url, alt, prompt, provider, creditsUsed', responses: { '201': { description: 'Image generated' }, '402': { description: 'Insufficient AI credits' }, '503': { description: 'No image provider configured' } } },
        },
        '/api/town-crier/recipients/import': {
          post: {
            summary: 'Bulk import Town Crier recipients from CSV (secret API key with town_crier:write or dashboard session)',
            responses: { '201': { description: 'Imported' }, '403': { description: 'Missing town_crier:write scope' } },
          },
        },
        '/mcp': {
          get: { summary: 'MCP capability discovery entrypoint; POST carries JSON-RPC 2.0 requests', responses: { '405': { description: 'Use POST for MCP requests' }, '401': { description: 'OAuth discovery challenge' } } },
          post: { summary: 'OAuth 2.1 Streamable HTTP MCP endpoint', responses: { '200': { description: 'JSON-RPC 2.0 response' } } },
        },
        '/api/mcp': {
          get: { summary: 'MCP capability discovery entrypoint (alternate mount); POST carries JSON-RPC 2.0 requests', responses: { '405': { description: 'Use POST for MCP requests' } } },
          post: { summary: 'Streamable HTTP MCP endpoint (alternate mount)', responses: { '200': { description: 'JSON-RPC 2.0 response' } } },
        },
        '/.well-known/mcp.json': {
          get: { summary: `MCP server card: version ${APP_VERSION}, protocol version ${MCP_PROTOCOL_VERSIONS[0]}, and ${MCP_TOOLS.length} tools`, responses: { '200': { description: 'MCP discovery manifest' } } },
        },
      },
    };
  }
}

export const seoRendererService = new SeoRendererService();