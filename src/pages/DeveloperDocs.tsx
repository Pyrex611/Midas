import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

type EnvelopeStyle = 'card' | 'editorial' | 'minimal' | 'plain';

function buildEnvelopePreviewHtml(style: EnvelopeStyle): string {
  const sampleBody = `
    <p style="margin:0 0 12px 0;">Hi Alex,</p>
    <p style="margin:0 0 12px 0;">Here is your weekly breakdown on keeping outbound domains above 98% primary inbox placement while automating reply triage.</p>
    <p style="margin:0 0 16px 0;"><strong>Key takeaway:</strong> Decouple newsletter broadcasts (<code>community@</code>) from cold sequence burners.</p>
    <p style="margin:0;">Best,<br/>Pyrexx AI Team</p>
  `;

  if (style === 'plain') {
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;font-family:-apple-system,sans-serif;font-size:14px;line-height:1.6;color:#1f1124;background:#fff;">${sampleBody}</body></html>`;
  }
  if (style === 'minimal') {
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;font-family:-apple-system,sans-serif;background:#fff;"><div style="max-width:520px;margin:0 auto;border-top:3px solid #4A2559;padding-top:16px;"><div style="font-size:13px;font-weight:800;color:#1F1124;margin-bottom:16px;">Pyrexx AI</div><div style="font-size:14px;line-height:1.65;color:#27272a;">${sampleBody}</div></div></body></html>`;
  }
  if (style === 'editorial') {
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:Georgia,serif;"><div style="max-width:540px;margin:0 auto;background:#fff;border:1px solid rgba(212,175,55,0.45);border-radius:8px;overflow:hidden;"><div style="padding:24px 28px 14px;text-align:center;border-bottom:2px solid #D4AF37;"><div style="font-family:-apple-system,sans-serif;font-size:18px;font-weight:900;color:#1F1124;text-transform:uppercase;">Pyrexx AI</div><div style="font-family:-apple-system,sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:#9E6E9E;margin-top:4px;">Official Publication Edition</div></div><div style="padding:28px;color:#27272a;font-size:15px;line-height:1.7;">${sampleBody}</div></div></body></html>`;
  }
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:-apple-system,sans-serif;"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid rgba(212,175,55,0.45);overflow:hidden;"><div style="padding:20px 24px 16px;border-bottom:1px solid rgba(212,175,55,0.35);display:flex;align-items:center;gap:10px;"><div style="width:28px;height:28px;border-radius:8px;background:#4A2559;color:#F3D98B;font-weight:800;font-size:11px;line-height:28px;text-align:center;">PX</div><span style="font-size:14px;font-weight:700;color:#1F1124;">Pyrexx AI</span></div><div style="padding:24px;color:#1F1124;font-size:14px;line-height:1.65;">${sampleBody}</div></div></body></html>`;
}

const NAV_GROUPS = [
  {
    group: 'Getting Started',
    items: [
      { id: 'overview', label: 'Architecture Overview' },
      { id: 'env-vars', label: 'Environment Variable Matrix' },
      { id: 'auth-model', label: 'Publishable vs Secret Keys & Limits' },
      { id: 'quickstart', label: 'Node.js / TS SDK & Sandbox' },
      { id: 'python-sdk', label: 'Python SDK (midas-aem)' },
    ],
  },
  {
    group: 'Town Crier, Palettes & Hosting',
    items: [
      { id: 'dropin-widget', label: 'HTML, Palettes & Live Config Sync' },
      { id: 'react-sdk', label: 'Next.js Proxy & React SDK' },
      { id: 'progressive', label: 'Progressive Profiling & Cart Recovery' },
      { id: 'hosted-pages', label: 'Hosted Gong Pages, RSS & Preferences' },
      { id: 'email-envelopes', label: 'Envelopes & Personalization Tokens' },
    ],
  },
  {
    group: 'REST API, Events & MCP',
    items: [
      { id: 'api-events', label: 'Behavioral & Transactional Events' },
      { id: 'api-campaigns', label: 'Campaigns, Leads & Artifacts' },
      { id: 'api-workspace', label: 'Domains, Knowledge Base & Inbox' },
      { id: 'mcp-server', label: 'Remote MCP Server & llms.txt' },
    ],
  },
  {
    group: 'Webhooks, Recipes & CLI',
    items: [
      { id: 'webhooks', label: 'Webhooks & HMAC Verification' },
      { id: 'ecosystems', label: 'Astro, Webflow, Zapier & n8n' },
      { id: 'cli', label: 'CLI Scaffolder & Ops CLI' },
      { id: 'errors', label: 'Status Codes & Diagnostics' },
    ],
  },
];

const EndpointTable: React.FC<{ rows: Array<[string, string]> }> = ({ rows }) => (
  <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
    <table className="min-w-full divide-y divide-gold-500/25 text-left">
      <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
        <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
      </thead>
      <tbody className="divide-y divide-gold-500/20">
        {rows.map(([ep, desc]) => (
          <tr key={ep}>
            <td className="py-2.5 px-4 font-mono font-bold text-royal-700">{ep}</td>
            <td className="py-2.5 px-4 text-royal-950/85">{desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const DeveloperDocs: React.FC = () => {
  const { toast } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeId, setActiveId] = useState('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [previewEnvelope, setPreviewEnvelope] = useState<EnvelopeStyle>('card');

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://midas-aem.vercel.app';

  const copyCode = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(id);
      toast.success('Copied to clipboard', 'Snippet Ready');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error('Clipboard permission denied', 'Copy Failed');
    }
  };

  const filteredGroups = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return NAV_GROUPS;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((i) => i.label.toLowerCase().includes(q) || g.group.toLowerCase().includes(q)),
    })).filter((g) => g.items.length > 0);
  }, [searchQuery]);

  const CodeBlock = ({ id, filename, code }: { id: string; filename: string; code: string }) => (
    <div className="rounded-2xl border border-gold-500/40 bg-royal-950 overflow-hidden shadow-md">
      <div className="flex justify-between items-center px-4 py-2 bg-royal-800/70 border-b border-gold-500/30 text-[11px] font-mono text-thistle-300">
        <span className="flex items-center gap-2">
          <Icons.Terminal className="text-gold-400" />
          <span>{filename}</span>
        </span>
        <button
          type="button"
          onClick={() => copyCode(code, id)}
          className="px-2.5 py-1 rounded-lg bg-royal-950/70 hover:bg-royal-700 text-xs text-thistle-100 font-bold flex items-center gap-1.5 border border-gold-500/35 no-print transition-colors"
        >
          <Icons.Copy className="text-gold-400" />
          <span>{copiedKey === id ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 text-thistle-100 font-mono text-xs overflow-x-auto leading-relaxed select-all">{code}</pre>
    </div>
  );

  return (
    <div className="min-h-screen bg-thistle-canvas text-royal-950 flex flex-col">
      <header className="h-16 sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-gold-500/40 px-4 sm:px-8 flex items-center justify-between no-print">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => setMobileNavOpen(!mobileNavOpen)} className="lg:hidden p-2 rounded-lg text-royal-700 hover:bg-thistle-100" aria-label="Toggle Docs Navigation">
            <Icons.Menu />
          </button>
          <Link to="/docs" className="flex items-center gap-2.5">
            <span className="text-xl font-black bg-gradient-to-r from-royal-700 via-royal-600 to-gold-500 bg-clip-text text-transparent tracking-wider">MIDAS</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-thistle-100 text-royal-800 border border-gold-500/35">Developers</span>
            <span className="hidden sm:inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-gold-200/70 text-royal-950 border border-gold-400/50">v3.4</span>
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative hidden md:block w-64">
            <span className="absolute left-3 top-2.5 text-thistle-500"><Icons.Search className="text-sm" /></span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter documentation..."
              className="w-full pl-9 pr-3 py-1.5 bg-thistle-canvas border border-gold-500/35 rounded-xl text-xs text-royal-950 placeholder-thistle-500 focus:outline-none focus:border-gold-500"
            />
          </div>
          <a href="/docs.md" target="_blank" rel="noreferrer" className="hidden sm:flex px-3 py-1.5 rounded-xl border border-gold-500/40 bg-white hover:bg-thistle-50 text-xs font-mono font-bold text-royal-800 glow-gold-hover">
            docs.md
          </a>
          <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded-xl border border-gold-500/40 bg-white hover:bg-thistle-50 text-xs font-bold text-royal-800 glow-gold-hover flex items-center gap-1.5">
            <Icons.Download className="text-gold-600" />
            <span className="hidden sm:inline">PDF</span>
          </button>
          <Link to="/" className="px-3.5 py-1.5 rounded-xl btn-royal text-xs font-bold flex items-center gap-1.5">
            <span>Workspace</span>
            <Icons.ChevronLeft className="rotate-180" />
          </Link>
        </div>
      </header>

      <div className="max-w-[1440px] w-full mx-auto flex-1 flex">
        <aside className={`${mobileNavOpen ? 'fixed inset-y-16 left-0 z-30 block shadow-2xl' : 'hidden'} lg:block w-68 shrink-0 border-r border-gold-500/40 bg-white/85 backdrop-blur-sm p-5 overflow-y-auto h-[calc(100vh-4rem)] sticky top-16 no-print`}>
          <div className="space-y-6">
            {filteredGroups.map((group) => (
              <div key={group.group} className="space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-thistle-500 px-2.5">{group.group}</p>
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <a
                      key={item.id}
                      href={`#${item.id}`}
                      onClick={() => { setActiveId(item.id); setMobileNavOpen(false); }}
                      className={`block px-2.5 py-1.5 rounded-lg text-xs transition-all border ${
                        activeId === item.id
                          ? 'bg-royal-700 text-white font-bold border-gold-400/60 shadow-xs'
                          : 'border-transparent text-royal-950/75 hover:text-royal-800 hover:bg-thistle-100/70'
                      }`}
                    >
                      {item.label}
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <main className="flex-1 min-w-0 px-5 sm:px-10 lg:px-14 py-10 space-y-14 max-w-4xl">
          <section id="overview" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white border border-gold-500/40 text-[11px] font-bold text-royal-800">
              <Icons.Book className="text-gold-600" />
              <span>MIDAS Infrastructure Reference (v3.4)</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-royal-950 tracking-tight">
              Dual-Engine Outbound, Newsletter &amp; Event Infrastructure
            </h1>
            <p className="text-sm text-royal-950/80 leading-relaxed">
              MIDAS unifies cold B2B outbound sequences, Town Crier Gong newsletters (with Shadow-DOM embeds, Cart Recovery, Hosted Web Archives, and RSS 2.0), and real-time Behavioral Event triggers across Mailgun, Resend (newsletters/events), and Custom SMTP.
            </p>
          </section>

          <section id="env-vars" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Client Application Environment Variable Matrix</h2>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Variable</th><th className="py-2.5 px-4">Exposure</th><th className="py-2.5 px-4">Purpose</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_API_KEY</td><td className="py-2.5 px-4 font-bold text-rose-700">Server-Only Secret</td><td className="py-2.5 px-4">Scoped secret key (<code className="font-mono">midas_live_...</code>) for Next.js proxies, Node/Python SDKs, Events API, MCP, and CLI.</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_PUBLISHABLE_KEY</td><td className="py-2.5 px-4 font-bold text-emerald-700">Public Browser Safe</td><td className="py-2.5 px-4">Per-Gong write-only key (<code className="font-mono">midas_pk_...</code>) for static HTML, Vite (<code className="font-mono">VITE_MIDAS_PUBLISHABLE_KEY</code>), and client modals.</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_BASE_URL</td><td className="py-2.5 px-4">Server / Client</td><td className="py-2.5 px-4">Target MIDAS host URL (defaults to <code className="font-mono">https://midas-aem.vercel.app</code>).</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_WEBHOOK_SECRET</td><td className="py-2.5 px-4 font-bold text-rose-700">Server-Only Secret</td><td className="py-2.5 px-4">Signing secret (<code className="font-mono">whsec_...</code>) used to verify <code className="font-mono">X-Midas-Signature</code> HMAC payloads.</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="auth-model" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Key Architecture: Publishable (<code className="font-mono">midas_pk_</code>) vs. Secret (<code className="font-mono">midas_live_</code>)</h2>
            <EndpointTable
              rows={[
                ['Bearer midas_pk_... (Gong Key)', 'Write-only, single-contact ingestion on /subscribe, /capture-partial, /gongs/:key/config, and /count. Rejects bulk arrays, campaignId enrollment, and all private routes. Supports allowedOrigins pinning.'],
                ['Bearer midas_live_... (API Key)', 'Full scoped server key supporting *, campaigns:*, leads:*, town_crier:*, events:*, domains:*, knowledge:*, inbox:*, and analytics:read.'],
                ['Idempotency-Key Header', '5-minute replay cache on POST /api/campaigns and POST /api/domains (plus idempotencyKey body field on /api/events/track).'],
              ]}
            />
          </section>

          <section id="quickstart" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Node.js / TypeScript SDK (<code className="font-mono">@midas-aem/client</code>)</h2>
            <CodeBlock id="install" filename="Terminal" code={`npm install @midas-aem/client\nnpx @midas-aem/client init`} />
            <CodeBlock
              id="sdk-init"
              filename="lib/midas.ts"
              code={`import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient({ baseUrl: '${origin}' });

await midas.sendSandboxTest({ subject: 'Sandbox Check' });
await midas.subscribe({ email: 'alex@acme.com', name: 'Alex', gongId: 'weekly-alpha', cadence: 'weekly' });
await midas.trackEvent({ email: 'alex@acme.com', eventName: 'trial.started', properties: { plan: 'chief' } });
await midas.getSubscriberStatus('alex@acme.com', 'weekly-alpha');`}
            />
          </section>

          <section id="python-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Python SDK (<code className="font-mono">midas-aem</code>)</h2>
            <CodeBlock
              id="py-install"
              filename="Python (Sync & Async)"
              code={`pip install midas-aem

from midas_aem import MidasClient, AsyncMidasClient, verify_webhook_signature

client = MidasClient(api_key="midas_live_YOUR_KEY", base_url="${origin}")
client.subscribe(email="lead@acme.com", name="Alex Mercer", gong_id="weekly-alpha")
client.send_sandbox_test()`}
            />
          </section>

          <section id="dropin-widget" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">HTML Embeds, Live Color Palette Sync &amp; Typo Protection</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Every Gong saves your chosen Color Palette (<code className="font-mono">themeMode: custom | match-host</code>, <code className="font-mono">accentColor</code>, <code className="font-mono">bgColor</code>, <code className="font-mono">textColor</code>, <code className="font-mono">buttonTextColor</code>) in the Midas UI. When <code className="font-mono">widget.js</code> loads with a <code className="font-mono">midas_pk_</code> key, it fetches <code className="font-mono">GET /gongs/:key/config</code> automatically—applying your saved UI palette unless explicitly overridden by inline <code className="font-mono">data-*</code> attributes. In <code className="font-mono">match-host</code> mode, <code className="font-mono">widget.js</code> samples your host site&apos;s computed colors, typography, and CSS variables (<code className="font-mono">--primary</code>, <code className="font-mono">--accent</code>). Built-in guards catch email typos (<code className="font-mono">gmial.com</code>) and disposable domains inline.
            </p>
            <CodeBlock
              id="html-modal"
              filename="modal-inline-and-counter.html"
              code={`<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- Minimal Modal Trigger (Inherits live Gong palette from Midas UI) -->
<button data-town-crier-modal data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha">
  Subscribe
</button>

<!-- In-Page Horizontal Bar Matching Host Software Theme -->
<div
  data-town-crier-embed
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="weekly-alpha"
  data-layout="horizontal"
  data-theme-mode="match-host"
  data-show-count="true"
  data-fields="email,name"
  data-tags="homepage,hero">
</div>

<!-- Live Reader Counter Badge -->
<span data-town-crier-count data-key="midas_pk_YOUR_GONG_KEY" data-prefix="Join "></span>`}
            />
          </section>

          <section id="react-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Zero-CLI Next.js Proxy &amp; React SDK</h2>
            <CodeBlock
              id="nextjs-zero"
              filename="app/api/midas/subscribe/route.ts + SubscribeCTA.tsx"
              code={`// 1. Zero-CLI Server Route (reads server-only process.env.MIDAS_API_KEY)
export { POST } from '@midas-aem/client/next';

// 2. React Client Component
'use client';
import { MidasModal, MidasEmbed } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    <>
      <MidasModal
        endpoint="/api/midas/subscribe"
        gongId="weekly-alpha"
        themeMode="match-host"
        progressiveSteps
        onSuccess={(res) => console.log('Subscribed:', res)}
        className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
      >
        Subscribe
      </MidasModal>
      <MidasEmbed endpoint="/api/midas/subscribe" gongId="weekly-alpha" layout="horizontal" showCount />
    </>
  );
}`}
            />
          </section>

          <section id="progressive" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Progressive Profiling, Partial Capture &amp; Cart Recovery</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              MIDAS automatically anchors <code className="font-mono">email</code> first. When <code className="font-mono">cartRecoveryEnabled</code> (or <code className="font-mono">data-progressive-steps=&quot;true&quot;</code>) is active, moving from Step 1 to Step 2 or blurring the email field checkpoints partial metadata to <code className="font-mono">POST /api/public/town-crier/capture-partial</code> (capturing Geo country, device type, UTM params, and referrer). Abandoned sessions trigger a 1-click completion nudge (<code className="font-mono">/api/public/town-crier/recover/:token?complete=1</code>) protected by a 14-day anti-spam cooldown.
            </p>
            <CodeBlock
              id="schema-demo"
              filename="progressive-schema.html"
              code={`<button
  data-town-crier-modal
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="dev-preview"
  data-progressive-steps="true"
  data-redirect-url="/thank-you"
  data-schema='[
    {"name":"email","type":"email","label":"Work Email","required":true},
    {"name":"name","type":"text","label":"Full Name"},
    {"name":"role","type":"select","label":"Team Role","options":["Founder","Engineer","Growth"]},
    {"name":"isDeveloper","type":"boolean","label":"Building with our API?","followUp":{"name":"githubUrl","type":"url","label":"GitHub URL"}}
  ]'>
  Join Developer Preview
</button>`}
            />
          </section>

          <section id="hosted-pages" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Hosted Gong Archives, RSS 2.0 &amp; Preference Center</h2>
            <EndpointTable
              rows={[
                ['GET /g/:handle', 'Public workspace newsletter directory (claim handle in Account -> Settings).'],
                ['GET /g/:handle/:gongSlug | /g/:gongId', 'Hosted SSR landing page + live midas_pk_ signup form + past public broadcast archive.'],
                ['GET /g/:handle/:gongSlug/issues/:broadcastId', 'SEO-indexed issue permalink with Article JSON-LD & OpenGraph social cards.'],
                ['GET /g/:handle/:gongSlug/rss.xml', 'Auto-generated RSS 2.0 XML feed of completed public issues.'],
                ['GET | POST /p/:token', 'Self-Serve Subscriber Preference Center (name, cadence, multi-Gong toggles, or unsubscribe).'],
                ['GET /api/public/town-crier/subscribers/status', 'Check subscriber status & active Gongs (midas_live_ town_crier:read).'],
                ['PATCH /api/public/town-crier/subscribers/preferences', 'Update subscriber cadence & Gongs programmatically (midas_live_ town_crier:write).'],
              ]}
            />
          </section>

          <section id="email-envelopes" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Email Envelopes &amp; Personalization Tokens</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Tokens: <code className="font-mono">{'{{name|there}}'}</code>, <code className="font-mono">{'{{firstName|there}}'}</code>, <code className="font-mono">{'{{company|your company}}'}</code>, <code className="font-mono">{'{{senderName}}'}</code>, <code className="font-mono">{'{{artifact:slug}}'}</code>, <code className="font-mono">{'{{event.property}}'}</code>, <code className="font-mono">{'{Spintax|Variants}'}</code>, and Cart Recovery <code className="font-mono">{'{{complete_url}}'}</code> / <code className="font-mono">{'{{resume_url}}'}</code>.
            </p>
            <div className="rounded-2xl border border-gold-500/45 bg-white overflow-hidden shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-thistle-50 border-b border-gold-500/35">
                <div className="flex gap-1.5">
                  {(['card', 'editorial', 'minimal', 'plain'] as EnvelopeStyle[]).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setPreviewEnvelope(style)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold capitalize ${
                        previewEnvelope === style ? 'bg-royal-700 text-white' : 'bg-white text-royal-800 border border-gold-500/30'
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-thistle-500">Live HTML Envelope Preview</span>
              </div>
              <iframe title="Email Envelope Live Preview" srcDoc={buildEnvelopePreviewHtml(previewEnvelope)} className="w-full h-72 bg-white border-0" sandbox="" />
            </div>
          </section>

          <section id="api-events" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Behavioral &amp; Transactional Events API</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Emit product events via <code className="font-mono">POST /api/events/track</code> (<code className="font-mono">events:write</code> or <code className="font-mono">campaigns:write</code>) to trigger instant or delayed transactional emails (<code className="font-mono">SEND_TRANSACTIONAL</code>), Gong subscriptions (<code className="font-mono">SUBSCRIBE_GONG</code>), or campaign enrollment (<code className="font-mono">ENROLL_CAMPAIGN</code>).
            </p>
            <CodeBlock
              id="events-curl"
              filename="POST /api/events/track"
              code={`curl -X POST "${origin}/api/events/track" \\
  -H "Authorization: Bearer midas_live_YOUR_SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "email": "founder@acme.com",
    "eventName": "trial.expiring",
    "idempotencyKey": "trial_expiring_user_889",
    "properties": { "name": "Alex", "daysLeft": 3, "plan": "Chief" }
  }'`}
            />
          </section>

          <section id="api-campaigns" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Campaigns, Leads &amp; Artifacts</h2>
            <EndpointTable
              rows={[
                ['GET / POST /api/campaigns', 'List or create campaigns (supports Idempotency-Key & recipient local timezone routing)'],
                ['GET /api/campaigns/:id/health · POST /dispatch-now', 'Inspect alerts or trigger bounded <=5 send sweep'],
                ['POST /api/campaigns/:id/drafts/grade', 'Pre-flight spam, Spintax, CAN-SPAM & live HTTP link-health check'],
                ['POST /api/leads/upload · POST /api/leads/:id/enrich', 'CSV/XLSX ingestion job or 2-credit B2B corporate enrichment'],
                ['POST /api/artifacts/link | /upload', 'Create tracked {{artifact:slug}} smart link or MIME attachment'],
                ['POST /api/sandbox/test-send', 'Send Zero-Setup Sandbox test email to your account inbox'],
              ]}
            />
          </section>

          <section id="api-workspace" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Domains, Knowledge Base &amp; Inbox (API Key Enabled)</h2>
            <p className="text-xs text-royal-950/80">Supports both Dashboard Session JWTs and scoped <code className="font-mono">midas_live_</code> keys (<code className="font-mono">domains:*</code>, <code className="font-mono">knowledge:*</code>, <code className="font-mono">inbox:*</code>).</p>
            <EndpointTable
              rows={[
                ['POST /api/domains · /api/domains/esp · /:id/senders', 'Connect Mailgun/Resend/SMTP domains & manage individual mailbox senders'],
                ['GET /api/domains/:id/dns-inspect · POST /bimi', 'Authoritative SPF/DKIM/MX/DMARC/CNAME checks & BIMI avatar config'],
                ['GET /api/knowledge · POST /api/knowledge/bases/:id/resources/{url,text,file}', 'Manage multi-resource Knowledge Bases via API'],
                ['GET /api/inbox · POST /api/inbox/start · POST /api/inbox/:leadId/reply', 'Read threads filtered by domain/sender and dispatch direct replies'],
              ]}
            />
          </section>

          <section id="mcp-server" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Stateless Remote MCP Server &amp; LLM Discovery</h2>
            <CodeBlock
              id="mcp-config"
              filename=".mcp.json (Claude Code / Cursor)"
              code={`{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_API_KEY",
        "MIDAS_BASE_URL": "${origin}"
      }
    }
  }
}`}
            />
          </section>

          <section id="webhooks" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Webhooks &amp; HMAC-SHA256 Verification</h2>
            <CodeBlock
              id="wh-verify"
              filename="Active Events: lead.replied | gong.subscribed | gong.abandoned | event.tracked | deliverability.circuit_tripped | deal.booked"
              code={`import { MidasClient } from '@midas-aem/client';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get('x-midas-signature') || '';
  if (!MidasClient.verifyWebhookSignature(rawBody, sig, process.env.MIDAS_WEBHOOK_SECRET!)) {
    return Response.json({ error: 'Invalid signature' }, { status: 401 });
  }
  const evt = JSON.parse(rawBody);
  return Response.json({ received: true, event: evt.event });
}`}
            />
          </section>

          <section id="ecosystems" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Stack Recipes: Astro, SvelteKit, Webflow, Zapier &amp; n8n</h2>
            <CodeBlock
              id="stack-rec"
              filename="Webflow / Astro / n8n"
              code={`<!-- Astro / Webflow / Framer / WordPress Universal Drop-In -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>
<div data-town-crier-embed data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-theme-mode="match-host" data-layout="horizontal"></div>`}
            />
          </section>

          <section id="cli" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">CLI Scaffolder &amp; Ops CLI</h2>
            <CodeBlock
              id="cli-ref"
              filename="Terminal"
              code={`npx @midas-aem/client init\nMIDAS_API_KEY=midas_live_YOUR_KEY npx @midas-aem/client mcp\nnode cli/midas.js login --key midas_live_YOUR_KEY --url ${origin}`}
            />
          </section>

          <section id="errors" className="space-y-4 scroll-mt-24 pb-16">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">HTTP Status &amp; Diagnostics Matrix</h2>
            <EndpointTable
              rows={[
                ['400', 'Validation error, blocklist suppression match, Resend cold-outreach AUP guard, or Mailgun rejection.'],
                ['401', 'Invalid/revoked midas_live_ or midas_pk_ key or expired session JWT.'],
                ['403', 'Missing scope, midas_pk_ origin mismatch / bulk rejection, VIEWER role, or PlanGuard cap.'],
                ['409', 'Duplicate slug, duplicate public handle, or in-flight Idempotency-Key collision.'],
                ['413 / 429 / 503', 'Metadata >16 KB (413), Rate limit / daily quota (429), 15s request timeout guard (503).'],
              ]}
            />
          </section>
        </main>

        <aside className="hidden xl:block w-56 shrink-0 py-10 pr-6 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto no-print">
          <p className="text-[10px] font-black uppercase tracking-widest text-thistle-500 mb-3">On This Page</p>
          <ul className="space-y-1.5 text-xs border-l border-gold-500/40 pl-3">
            {NAV_GROUPS.flatMap((g) => g.items).map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={() => setActiveId(item.id)}
                  className={`block transition-colors ${activeId === item.id ? 'text-royal-700 font-bold' : 'text-royal-950/60 hover:text-royal-800'}`}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
};