function esc(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapExtendedPage(options: {
  baseUrl: string;
  path: string;
  title: string;
  description: string;
  schemas: object[];
  bodyHtml: string;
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
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="MIDAS" />
  <meta property="og:title" content="${esc(options.title)}" />
  <meta property="og:description" content="${esc(options.description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:image" content="${esc(options.baseUrl)}/og.png?title=${encodeURIComponent(options.title)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(options.title)}" />
  <meta name="twitter:description" content="${esc(options.description)}" />
  <meta name="twitter:image" content="${esc(options.baseUrl)}/og.png?title=${encodeURIComponent(options.title)}" />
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
    .btn { display: inline-block; padding: 10px 18px; border-radius: 10px; background: var(--royal); color: #fff; font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); text-decoration: none; }
    .btn-ghost { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #fff; color: var(--royal); font-weight: 700; font-size: 13px; border: 1px solid rgba(212,175,55,0.5); text-decoration: none; }
    .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #F7F1F7; color: var(--royal); border: 1px solid rgba(212,175,55,0.4); }
    footer { max-width: 1140px; margin: 0 auto; padding: 24px; border-top: 1px solid rgba(212,175,55,0.35); font-size: 12px; color: var(--muted); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
  </style>
</head>
<body>
  <header>
    <div class="nav-wrap">
      <a class="brand" href="${esc(options.baseUrl)}/">MIDAS</a>
      <nav>
        <a href="${esc(options.baseUrl)}/">Home</a>
        <a href="${esc(options.baseUrl)}/architecture">Architecture</a>
        <a href="${esc(options.baseUrl)}/deliverability-benchmarks">Benchmarks</a>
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
      <a href="${esc(options.baseUrl)}/vs/beehiiv">vs Beehiiv</a> &middot;
      <a href="${esc(options.baseUrl)}/vs/mailchimp">vs Mailchimp</a>
    </span>
  </footer>
</body>
</html>`;
}

export function renderArchitectureHtml(baseUrl: string): string {
  return wrapExtendedPage({
    baseUrl,
    path: '/architecture',
    title: 'MIDAS System Architecture — MCP Server, Shadow DOM & Deliverability Engine',
    description:
      'Engineering deep-dive into MIDAS: Domain vs Sender separation, PostgreSQL FOR UPDATE SKIP LOCKED pacing, Shadow DOM newsletter isolation, and stateless MCP 2025-06-18.',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: 'MIDAS System Architecture: Dual-Engine Outbound, Shadow DOM & MCP',
        datePublished: '2026-12-01',
        dateModified: '2026-12-01',
        author: { '@type': 'Organization', name: 'MIDAS Engineering' },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
          { '@type': 'ListItem', position: 2, name: 'Architecture', item: `${baseUrl}/architecture` },
        ],
      },
    ],
    bodyHtml: `
      <section class="card">
        <span class="pill">SYSTEM ARCHITECTURE · v3.4</span>
        <h1 style="margin-top:10px;">How MIDAS Is Engineered: Dual-Engine Isolation, Shadow DOM &amp; Agent-Native MCP</h1>
        <div class="answer">
          MIDAS separates outbound cold prospecting from permission-based newsletters at both the database and DNS layers. Every dispatch passes through PostgreSQL row-level <code>SKIP LOCKED</code> claims, atomic sender slot updates, 20-second cooldowns, and automated 5%-bounce circuit breakers—while developers control everything via a stateless MCP 2025-06-18 server and Shadow-DOM Web Components.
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
        <h2>4. Agent-Native MCP 2025-06-18 Transport (Zero Browser Scraping)</h2>
        <p>Rather than relying on fragile Chrome extensions that hijack user browser sessions, MIDAS exposes a stateless Streamable HTTP MCP endpoint at <code>POST ${esc(baseUrl)}/api/mcp</code> and a stdio bridge (<code>npx @midas-aem/client mcp</code>) with full <code>readOnlyHint</code>/<code>destructiveHint</code> tool annotations and <code>outputSchema</code> contracts.</p>
        <div style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap;">
          <a class="btn" href="${esc(baseUrl)}/docs/mcp-server">Explore MCP Specification &rarr;</a>
          <a class="btn-ghost" href="${esc(baseUrl)}/playground">Try Interactive Playground</a>
        </div>
      </section>
    `,
  });
}

export function renderOzigiComparisonHtml(baseUrl: string): string {
  const answerBlock =
    'Ozigi is a browser-based human-in-the-loop GTM dashboard with Chrome-extension social scraping, whereas MIDAS is agent-native outbound and newsletter infrastructure with a remote MCP server, Shadow-DOM newsletter Web Components, BYO Mailgun/Resend/SMTP mailbox rotation, and automated bounce circuit breakers starting free on Scout.';

  const rows: Array<[string, string, string]> = [
    ['Core Architecture', 'Agent-Native MCP Server + Shadow DOM SDK + Dual-Engine Queues', 'Human-in-the-loop UI dashboard + Chrome extension'],
    ['AI Agent Orchestration (MCP)', 'Stateless Streamable HTTP (/api/mcp) + stdio bridge (7 annotated tools)', 'No public MCP server (in-app Copilot only)'],
    ['Newsletter Embeds', 'Encapsulated Shadow-DOM modals + match-host theming + Cart Recovery', 'Standard dashboard newsletter sender'],
    ['Outbound Deliverability', 'Multi-mailbox rotation, 5-send sweep cap, 20s cooldown, 5% bounce killswitch', 'Browser-assisted outreach & lead scraping'],
    ['ESP Flexibility', 'BYO Mailgun (per-domain webhook keys), Resend, Custom SMTP + Sandbox', 'Managed / connected account workflow'],
    ['Free & Entry Pricing', 'Scout $0 Forever (2,000 emails/mo) · Chief $35/mo', 'Free (30 sends/mo) · Starter $19 · Growth $29 · Pro $49/mo'],
  ];

  return wrapExtendedPage({
    baseUrl,
    path: '/vs/ozigi',
    title: 'MIDAS vs Ozigi (ozigi.app): Agent-Native MCP & Shadow DOM Comparison',
    description: answerBlock,
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'MIDAS Autonomous Email & Town Crier Infrastructure',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web, Node.js, Python',
        url: baseUrl,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${baseUrl}/` },
          { '@type': 'ListItem', position: 2, name: 'MIDAS vs Ozigi', item: `${baseUrl}/vs/ozigi` },
        ],
      },
    ],
    bodyHtml: `
      <section class="card">
        <span class="pill">TECHNICAL COMPARISON</span>
        <h1 style="margin-top:10px;">MIDAS vs Ozigi (ozigi.app): Dashboard Copilot vs. Agent-Native Infrastructure</h1>
        <div class="answer">${esc(answerBlock)}</div>
        <table>
          <thead><tr><th>Capability</th><th>MIDAS</th><th>Ozigi</th></tr></thead>
          <tbody>
            ${rows
              .map(
                ([cap, midas, comp]) =>
                  `<tr><td><strong>${esc(cap)}</strong></td><td>${esc(midas)}</td><td>${esc(comp)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
        <div style="margin-top:24px;display:flex;gap:12px;flex-wrap:wrap;">
          <a class="btn" href="${esc(baseUrl)}/dashboard/signup">Start Free on Scout (2,000 Emails/mo) &rarr;</a>
          <a class="btn-ghost" href="${esc(baseUrl)}/architecture">Read System Architecture</a>
        </div>
      </section>
    `,
  });
}