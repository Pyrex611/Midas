import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';
import { MIDAS_REGISTRY } from '../generated/registry';
import { WEBHOOK_EVENTS, buildWebhookExampleEnvelope } from '../generated/events';
import { StatusPill } from '../components/ui/primitives';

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
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:Georgia,serif;"><div style="max-width:540px;margin:0 auto;background:#fff;border:1px solid rgba(212,175,55,0.45);border-radius:8px;overflow:hidden;"><div style="padding:24px 28px 14px;text-align:center;border-bottom:2px solid #D4AF37;"><div style="font-family:-apple-system,sans-serif;font-size:18px;font-weight:900;color:#1F1124;letter-spacing:-0.02em;text-transform:uppercase;">Pyrexx AI</div><div style="font-family:-apple-system,sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:#9E6E9E;margin-top:4px;">Official Publication Edition</div></div><div style="padding:28px;color:#27272a;font-size:15px;line-height:1.7;">${sampleBody}</div></div></body></html>`;
  }
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:-apple-system,sans-serif;"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid rgba(212,175,55,0.45);box-shadow:0 4px 12px rgba(31,17,36,0.06);overflow:hidden;"><div style="padding:20px 24px 16px;border-bottom:1px solid rgba(212,175,55,0.35);display:flex;align-items:center;gap:10px;"><div style="width:28px;height:28px;border-radius:8px;background:#4A2559;color:#F3D98B;font-weight:800;font-size:11px;line-height:28px;text-align:center;">PX</div><span style="font-size:14px;font-weight:700;color:#1F1124;">Pyrexx AI</span></div><div style="padding:24px;color:#1F1124;font-size:14px;line-height:1.65;">${sampleBody}</div></div></body></html>`;
}

const NAV_GROUPS = [
  {
    group: 'Getting Started',
    items: [
      { id: 'overview', label: 'Architecture Overview' },
      { id: 'env-vars', label: 'Environment Variable Matrix' },
      { id: 'auth-model', label: 'Auth Planes, Scopes & Limits' },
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
    group: 'REST API & AI Agents',
    items: [
      { id: 'api-events', label: 'Behavioral & Transactional Events' },
      { id: 'api-campaigns', label: 'Campaigns & Sequences' },
      { id: 'api-leads', label: 'Leads, Jobs & Enrichment' },
      { id: 'api-artifacts', label: 'Artifacts & Attachments' },
      { id: 'api-workspace', label: 'Domains, Knowledge Base & Inbox' },
      { id: 'api-transactional', label: 'Transactional Email API' },
      { id: 'mcp-server', label: 'Remote MCP Server & llms.txt' },
    ],
  },
  {
    group: 'Webhooks, Automation & CLI',
    items: [
      { id: 'webhooks', label: 'Webhooks, Payloads & HMAC' },
      { id: 'ecosystems', label: 'Astro, Webflow, Zapier & n8n' },
      { id: 'cli', label: 'CLI Scaffolder & Ops CLI' },
      { id: 'errors', label: 'Status Codes & Diagnostics' },
    ],
  },
];

const EndpointTable: React.FC<{ rows: Array<[string, string]> }> = ({ rows }) => (
  <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden text-xs">
    <table className="min-w-full divide-y divide-royal-700/10 text-left">
      <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
        <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
      </thead>
      <tbody className="divide-y divide-royal-700/10">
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
  const [selectedWebhookEvent, setSelectedWebhookEvent] = useState<string>(WEBHOOK_EVENTS[0]?.name || '');
  const selectedWebhookEventDef = WEBHOOK_EVENTS.find((event) => event.name === selectedWebhookEvent) || WEBHOOK_EVENTS[0];

  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';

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
    <div className="rounded-2xl border border-royal-700/10 bg-royal-950 overflow-hidden shadow-md">
      <div className="flex justify-between items-center px-4 py-2 bg-royal-800/70 border-b border-royal-700/10 text-[11px] font-mono text-thistle-300">
        <span className="flex items-center gap-2">
          <Icons.Terminal className="text-gold-400" />
          <span>{filename}</span>
        </span>
        <button
          type="button"
          onClick={() => copyCode(code, id)}
          className="px-2.5 py-1 rounded-lg bg-royal-950/70 hover:bg-royal-700 text-xs text-thistle-100 font-bold flex items-center gap-1.5 border border-royal-700/10 no-print transition-colors"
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
      <header className="h-16 sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-royal-700/10 px-4 sm:px-8 flex items-center justify-between no-print">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => setMobileNavOpen(!mobileNavOpen)} className="lg:hidden p-2 rounded-lg text-royal-700 hover:bg-thistle-100" aria-label="Toggle Docs Navigation">
            <Icons.Menu />
          </button>
          <Link to="/docs" className="flex items-center gap-2.5">
            <span className="text-xl font-black bg-gradient-to-r from-royal-700 via-royal-600 to-gold-500 bg-clip-text text-transparent tracking-wider">MIDAS</span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-thistle-100 text-royal-800 border border-royal-700/10">Developers</span>
            <span className="hidden sm:inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-gold-200/70 text-royal-950 border border-royal-700/12">v{MIDAS_REGISTRY.version}</span>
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
              className="w-full pl-9 pr-3 py-1.5 bg-thistle-canvas border border-royal-700/10 rounded-xl text-xs text-royal-950 placeholder-thistle-500 focus:outline-none focus:border-gold-500"
            />
          </div>
          <a href="/docs.md" target="_blank" rel="noreferrer" className="hidden sm:flex px-3 py-1.5 rounded-xl border border-royal-700/10 bg-white hover:bg-thistle-50 text-xs font-mono font-bold text-royal-800 glow-gold-hover">
            docs.md
          </a>
          <button type="button" onClick={() => window.print()} className="px-3 py-1.5 rounded-xl border border-royal-700/10 bg-white hover:bg-thistle-50 text-xs font-bold text-royal-800 glow-gold-hover flex items-center gap-1.5">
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
        <aside className={`${mobileNavOpen ? 'fixed inset-y-16 left-0 z-30 block shadow-2xl' : 'hidden'} lg:block w-68 shrink-0 border-r border-royal-700/10 bg-white/85 backdrop-blur-sm p-5 overflow-y-auto h-[calc(100vh-4rem)] sticky top-16 no-print`}>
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
          {/* 1. ARCHITECTURE OVERVIEW */}
          <section id="overview" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white border border-royal-700/10 text-[11px] font-bold text-royal-800">
              <Icons.Book className="text-gold-600" />
              <span>MIDAS Infrastructure Reference (v{MIDAS_REGISTRY.version})</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-royal-950 tracking-tight">
              Dual-Engine Outbound, Audience &amp; Behavioral Email Platform
            </h1>
            <p className="text-sm text-royal-950/80 leading-relaxed">
              MIDAS is a deliverability-first orchestration layer sitting across <strong>Mailgun</strong>, <strong>Resend</strong> (newsletters &amp; behavioral events only), and <strong>Custom SMTP</strong>. It strictly isolates cold outreach sequences (rotated across burner mailboxes with bounded <code>&le;5</code>-send sweeps and 20s per-sender cooldowns) from permission-based newsletters via <strong>Town Crier Gong</strong> channels.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.Campaigns className="text-gold-600" />
                  <span>Cold Sequence Engine</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Multi-sender rotation, recipient local timezone inference, recursive Spintax, link-health grading, Knowledge Base grounding, and OOO-aware AI State-Graph replies.
                </p>
              </div>
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.TownCrier className="text-gold-600" />
                  <span>Town Crier &amp; Gongs</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Write-only publishable keys (<code>midas_pk_</code>), Shadow-DOM modals, match-host palette syncing, Cart Recovery, Hosted Web Archives + RSS 2.0, and Preference Centers.
                </p>
              </div>
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.Bolt className="text-gold-600" />
                  <span>Events, SDKs &amp; MCP</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Real-time behavioral triggers (<code>/api/events/track</code>), stateless remote MCP (<code>/api/mcp</code>), Zero-CLI Next.js proxy, TypeScript/React &amp; Python SDKs.
                </p>
              </div>
            </div>
          </section>

          {/* 2. ENVIRONMENT VARIABLE MATRIX */}
          <section id="env-vars" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Client Application Environment Variable Matrix</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Configure these variables in the software integrating MIDAS (Next.js, Vite, Node.js, or Python). Never expose <code className="font-mono">MIDAS_API_KEY</code> or <code className="font-mono">MIDAS_WEBHOOK_SECRET</code> to client browsers.
            </p>
            <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-royal-700/10 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Variable</th><th className="py-2.5 px-4">Exposure</th><th className="py-2.5 px-4">Purpose</th></tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_API_KEY</td><td className="py-2.5 px-4 font-bold text-rose-700">Server-Only Secret</td><td className="py-2.5 px-4">Scoped secret key (<code className="font-mono">midas_live_...</code>) used by <code className="font-mono">@midas-aem/client/next</code>, Node/Python SDKs, Events API, MCP, and CLI.</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_PUBLISHABLE_KEY</td><td className="py-2.5 px-4 font-bold text-emerald-700">Public Browser Safe</td><td className="py-2.5 px-4">Per-Gong write-only key (<code className="font-mono">midas_pk_...</code>) for static HTML, Webflow, or Vite (<code className="font-mono">VITE_MIDAS_PUBLISHABLE_KEY</code>).</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_BASE_URL</td><td className="py-2.5 px-4">Server / Client</td><td className="py-2.5 px-4">Target MIDAS host URL (defaults to <code className="font-mono">https://midas.pyrexxai.com</code>).</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_WEBHOOK_SECRET</td><td className="py-2.5 px-4 font-bold text-rose-700">Server-Only Secret</td><td className="py-2.5 px-4">Signing secret (<code className="font-mono">whsec_...</code>) from your webhook subscription used to verify <code className="font-mono">X-Midas-Signature</code>.</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. AUTH PLANES, SCOPES & RATE LIMITS */}
          <section id="auth-model" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Auth Planes, Permission Scopes &amp; Rate Limits</h2>
            <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden">
              <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-3 px-4">Plane</th><th className="py-3 px-4">Credential Format</th><th className="py-3 px-4">Authorized Surfaces</th></tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10 text-royal-950/80">
                  <tr>
                    <td className="py-3 px-4 font-bold text-emerald-700">Publishable Gong Key</td>
                    <td className="py-3 px-4 font-mono">Bearer midas_pk_...</td>
                    <td className="py-3 px-4 font-mono text-[11px]">Write-only single-contact POST /subscribe &amp; /capture-partial, plus GET /gongs/:key/config &amp; /count. Rejects bulk arrays, campaignId enrollment, and all private routes.</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Secret API Key</td>
                    <td className="py-3 px-4 font-mono">Bearer midas_live_...</td>
                    <td className="py-3 px-4 font-mono text-[11px]">/api/public/town-crier/*, /api/town-crier/* (scope-guarded), /api/campaigns/*, /api/leads/*, /api/artifacts/*, /api/sandbox/*, /api/domains/*, /api/knowledge/*, /api/inbox/*, /api/events/*, /api/github/* planning & jobs only (integrations:*), /api/mcp</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Dashboard Session</td>
                    <td className="py-3 px-4 font-mono">Supabase / Clerk Bearer JWT</td>
                    <td className="py-3 px-4 font-mono text-[11px]">All API routes including /api/ai, /api/billing, /api/api-keys, /api/user/*, and /api/admin/*</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Cron Scheduler</td>
                    <td className="py-3 px-4 font-mono">Bearer CRON_SECRET / QStash</td>
                    <td className="py-3 px-4 font-mono text-[11px]">/api/cron/queue, /leads, /followups, /newsletter, /snapshots</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-white border border-royal-700/10 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">Permission Scopes Matrix (<code className="font-mono">midas_live_</code>)</p>
                <ul className="space-y-1 font-mono text-[11px] text-royal-950/80">
                  <li><strong>*</strong> — Full workspace API access (default)</li>
                  <li><strong>campaigns:read | write | *</strong> — Outreach, Artifacts &amp; Sandbox</li>
                  <li><strong>integrations:read | write | *</strong> — GitHub connection status, repository planning &amp; approval-gated PRs via MCP</li>
                  <li><strong>leads:read | write | *</strong> — Leads, CSV jobs, enrichment &amp; blocklist</li>
                  <li><strong>town_crier:read | write | send | *</strong> — Gongs, broadcasts &amp; preferences</li>
                  <li><strong>events:read | write | *</strong> — Behavioral event tracking &amp; rules</li>
                  <li><strong>domains:read | write | *</strong> — Domains, DNS, BIMI &amp; Senders</li>
                  <li><strong>knowledge:read | write | *</strong> — Knowledge Bases &amp; resources</li>
                  <li><strong>inbox:read | write | *</strong> — Unified Inbox threads &amp; replies</li>
                  <li><strong>analytics:read</strong> — Telemetry stats probe</li>
                </ul>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-royal-700/10 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">Idempotency, Headers &amp; Rate Limits</p>
                <ul className="space-y-1 text-[11px] text-royal-950/80 leading-relaxed">
                  <li><code className="font-mono font-bold">Idempotency-Key</code>: Supported on <code className="font-mono">POST /api/campaigns</code> and <code className="font-mono">POST /api/domains</code> (5m TTL; replays return <code className="font-mono">X-Idempotent-Replay: true</code>). Events support <code className="font-mono">idempotencyKey</code> in body.</li>
                  <li><strong>Rate Limit Headers:</strong> Responses include <code className="font-mono">X-RateLimit-Limit</code>, <code className="font-mono">X-RateLimit-Remaining</code>, <code className="font-mono">X-RateLimit-Reset</code>, and <code className="font-mono">Retry-After</code> on <code className="font-mono">429</code>. Auth and OAuth routes fail closed with <code className="font-mono">503</code> + <code className="font-mono">Retry-After</code> if shared rate limiting is unavailable.</li>
                  <li><strong>Request Tracing:</strong> Every response carries <code className="font-mono">X-Request-Id</code>; error bodies include the same <code className="font-mono">requestId</code> for support and log lookup.</li>
                  <li><strong>Public Ingestion Limits:</strong> <code className="font-mono">/subscribe</code> 60 req/min/IP, <code className="font-mono">/capture-partial</code> 30 req/min/IP, <code className="font-mono">/track/*</code> 300 req/min/IP.</li>
                  <li><strong>Payload Caps:</strong> Subscriber <code className="font-mono">metadata</code> max 16 KB (<code className="font-mono">413</code> if exceeded). File uploads max 10 MB (leads) / 4 MB inline or 10–100 MB direct by plan (artifacts); MIME email attachments ≤ 5 MB on newsletters and Gongs only.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* 4. NODE / TS SDK */}
          <section id="quickstart" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Node.js / TypeScript SDK (<code className="font-mono">@midas-aem/client</code> v1.3)</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Zero-dependency, browser-safe TypeScript client (ESM + CJS + React + Next.js + CLI). Automatically resolves <code className="font-mono">MIDAS_API_KEY</code> (or <code className="font-mono">MIDAS_PUBLISHABLE_KEY</code>) and <code className="font-mono">MIDAS_BASE_URL</code>.
            </p>
            <CodeBlock id="install" filename="Terminal" code={`npm install @midas-aem/client\nnpx @midas-aem/client init`} />
            <CodeBlock
              id="sdk-init"
              filename="lib/midas.ts (Server / Node.js)"
              code={`import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient({
  apiKey: process.env.MIDAS_API_KEY,
  baseUrl: process.env.MIDAS_BASE_URL || '${origin}',
});

// 1. Zero-Setup Sandbox test email to your own account inbox (no DNS required)
await midas.sendSandboxTest({ subject: 'Hello from Midas SDK' });

// 2. Town Crier subscriptions, Gongs & Preferences
await midas.subscribe({
  email: 'alex@acme.com',
  name: 'Alex Mercer',
  gongId: 'weekly-alpha',
  cadence: 'weekly',
  tags: ['enterprise', 'founder'],
  metadata: { company: 'Acme Corp', isDeveloper: true },
});
await midas.getSubscriberStatus('alex@acme.com', 'weekly-alpha');
await midas.updateSubscriberPreferences({ email: 'alex@acme.com', cadence: 'monthly' });

// 3. Behavioral / Transactional Events
await midas.trackEvent({
  email: 'alex@acme.com',
  eventName: 'trial.expiring',
  idempotencyKey: 'trial_expiring_alex_2026',
  properties: { daysLeft: 3, plan: 'Chief' },
});

// 4. Cold Outbound Campaigns, Leads Enrichment & Artifacts
const campaigns = await midas.getCampaigns();
await midas.addLeadsToCampaign(campaigns[0].id, ['lead_cuid_1']);
await midas.dispatchCampaign(campaigns[0].id); // Bounded <=5 sends
await midas.enrichLead('lead_cuid_1'); // 2 AI credits (bypassed with BYO key)
await midas.createArtifactLink({ title: 'API Guide', url: 'https://acme.com/guide', slug: 'api-guide' });`}
            />

            <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden text-xs">
              <div className="px-4 py-2.5 bg-thistle-100/80 border-b border-royal-700/10 font-bold text-royal-800 text-[11px] uppercase">
                Complete <code className="font-mono">@midas-aem/client</code> Method Reference (27 Methods)
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-[11px] text-royal-950/85">
                <div>• subscribe(payload)</div>
                <div>• bulkSubscribe(subscribers[])</div>
                <div>• getStats()</div>
                <div>• listGongs()</div>
                <div>• createGong(payload)</div>
                <div>• broadcast(gongIdOrSlug, payload)</div>
                <div>• getSubscriberStatus(email, gong?)</div>
                <div>• updateSubscriberPreferences(data)</div>
                <div>• trackEvent(payload)</div>
                <div>• ingestSignal(payload)</div>
                <div>• getCampaigns()</div>
                <div>• dispatchCampaign(campaignId)</div>
                <div>• addLeadsToCampaign(id, leadIds)</div>
                <div>• enrichLead(leadId)</div>
                <div>• listArtifacts(filters?)</div>
                <div>• createArtifactLink(payload)</div>
                <div>• deleteArtifact(artifactId)</div>
                <div>• transactionalSend(payload, opts?)</div>
                <div>• transactionalSendTest(payload)</div>
                <div>• transactionalLogs(filters?)</div>
                <div>• transactionalLog(id)</div>
                <div>• transactionalTemplates(projectSlug?)</div>
                <div>• createTransactionalTemplate(payload, projectSlug?)</div>
                <div>• transactionalPreview(slug, variables?)</div>
                <div>• midas.transactional.{`{send, sendTest, preview, logs, templates}`}</div>
                <div>• getSandboxStatus()</div>
                <div>• sendSandboxTest(payload?)</div>
                <div>• MidasClient.verifyWebhookSignature(...)</div>
              </div>
            </div>
          </section>

          {/* 5. PYTHON SDK */}
          <section id="python-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Python SDK (<code className="font-mono text-royal-700">midas-aem</code>)</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Official synchronous and <code className="font-mono">asyncio</code> client built on <code className="font-mono">httpx</code> for FastAPI, Django, and Python AI agent pipelines. Reads <code className="font-mono">MIDAS_API_KEY</code> and <code className="font-mono">MIDAS_BASE_URL</code> from env.
            </p>
            <CodeBlock
              id="py-install"
              filename="Python (Sync, Async & Webhook Verification)"
              code={`pip install midas-aem

from midas_aem import MidasClient, AsyncMidasClient, verify_webhook_signature

client = MidasClient(api_key="midas_live_YOUR_KEY", base_url="${origin}")
client.subscribe(
    email="lead@acme.com",
    name="Alex Mercer",
    gong_id="weekly-alpha",
    cadence="weekly",
    metadata={"is_developer": True},
)
client.create_artifact_link(title="Pricing Deck", url="https://acme.com/pricing.pdf", slug="pricing-deck")
client.transactional_send({"to": "alex@example.com", "template": "order-alert", "variables": {"orderCode": "JB-1042"}, "dry_run": True})
client.send_sandbox_test()

# Async FastAPI / LangGraph usage
async with AsyncMidasClient(api_key="midas_live_YOUR_KEY", base_url="${origin}") as async_client:
    stats = await async_client.get_stats()
    await async_client.dispatch_campaign("campaign_cuid_123")

# Verify webhook signature (X-Midas-Signature)
is_valid = verify_webhook_signature(raw_body, signature_header, webhook_secret)`}
            />
          </section>

          {/* 6. HTML WIDGET, LIVE COLOR PALETTE & ATTRIBUTE REFERENCE */}
          <section id="dropin-widget" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">HTML Embeds, Color Palettes, Live Config Sync &amp; Typo Protection</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Load <code className="font-mono">widget.js</code> once. It isolates CSS in Shadow DOM, binds modals globally, auto-hydrates SPA embeds via <code className="font-mono">MutationObserver</code>, catches email domain typos (<code className="font-mono">gmial.com</code> &rarr; <code className="font-mono">gmail.com</code>) &amp; disposable emails inline, and captures <code className="font-mono">utm_*</code> / <code className="font-mono">referrer</code> / Geo country / device type automatically. When called with a Gong&apos;s <code className="font-mono">midas_pk_</code> key, it fetches <code className="font-mono">GET /gongs/:key/config</code> so colors (<code className="font-mono">custom</code> or <code className="font-mono">match-host</code>) and copy updated in the Midas UI sync automatically unless overridden by inline <code className="font-mono">data-*</code> attributes.
            </p>
            <CodeBlock
              id="html-modal"
              filename="modal-inline-counter-and-js.html"
              code={`<!-- 1. Universal Script (include once in <head> or <body>) -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- 2A. Minimal Click-to-Open Modal (Inherits saved Gong palette & copy from Midas UI) -->
<button data-town-crier-modal data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha">
  Subscribe
</button>

<!-- 2B. Customized In-Page Horizontal Bar Matching Host Software Theme -->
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

<!-- 2C. Embeddable Live Reader Social-Proof Counter -->
<span data-town-crier-count data-key="midas_pk_YOUR_GONG_KEY" data-prefix="Join "></span>

<!-- 2D. Imperative JavaScript API -->
<script>
  window.TownCrier?.openModal({
    apiKey: 'midas_pk_YOUR_GONG_KEY',
    gongId: 'weekly-alpha',
    themeMode: 'custom',
    accent: '#4A2559',
    bg: '#FFFFFF',
    text: '#1F1124',
    progressiveSteps: true,
    onOpen: () => console.log('Modal opened'),
    onStepChange: (step) => console.log('Moved to step', step),
    onSuccess: (res) => console.log('Subscribed:', res),
    onError: (err) => console.error(err),
  });

  async function customFormSubmit(email, name) {
    return window.TownCrier.subscribe({
      apiKey: 'midas_pk_YOUR_GONG_KEY',
      gongId: 'weekly-alpha',
      email,
      name,
      cadence: 'weekly',
      tags: ['custom_html'],
    });
  }
</script>`}
            />

            <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-royal-700/10 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Attribute</th><th className="py-2.5 px-4">Default</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10">
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-key</td><td className="py-2 px-4 font-mono">required</td><td className="py-2 px-4">Gong Publishable Key (<code className="font-mono">midas_pk_...</code>) or omit when using <code className="font-mono">data-endpoint=&quot;/api/midas/subscribe&quot;</code></td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-gong</td><td className="py-2 px-4 font-mono">auto from pk</td><td className="py-2 px-4">Target Gong slug or CUID (also accepts <code className="font-mono">data-gong-id</code> / <code className="font-mono">data-gong-slug</code>)</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-fields / data-schema</td><td className="py-2 px-4 font-mono">email,name,cadence</td><td className="py-2 px-4">Preset list or declarative JSON schema; <code className="font-mono">email</code> is always anchored first</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-layout</td><td className="py-2 px-4 font-mono">card</td><td className="py-2 px-4">Inline embeds only: <code className="font-mono">card</code> (vertical) or <code className="font-mono">horizontal</code> (flex row)</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-theme-mode</td><td className="py-2 px-4 font-mono">Gong UI</td><td className="py-2 px-4"><code className="font-mono">custom</code> (explicit 4-color palette) or <code className="font-mono">match-host</code> (samples host CSS vars &amp; colors)</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-accent / -bg / -text / -btn-text</td><td className="py-2 px-4 font-mono">Gong UI</td><td className="py-2 px-4">Override individual colors inline; button text auto-computes WCAG contrast if omitted</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-progressive-steps</td><td className="py-2 px-4 font-mono">Gong UI</td><td className="py-2 px-4"><code className="font-mono">true</code> splits Email (Step 1) &rarr; Profiling (Step 2) + checkpoints Cart Recovery</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-tags / data-redirect-url</td><td className="py-2 px-4 font-mono">optional</td><td className="py-2 px-4">Comma-separated tags merged on subscribe + optional post-signup redirect URL</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-show-count / data-branding</td><td className="py-2 px-4 font-mono">false / Gong UI</td><td className="py-2 px-4">Displays live reader counter pill and controls &quot;Powered by MIDAS&quot; footer badge</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 7. NEXT.JS PROXY & REACT SDK */}
          <section id="react-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Zero-CLI Next.js Proxy &amp; React SDK</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Use <code className="font-mono">@midas-aem/client/next</code> for a 1-line App Router endpoint keeping <code className="font-mono">MIDAS_API_KEY</code> strictly on your server, or pass a write-only <code className="font-mono">midas_pk_</code> key directly to <code className="font-mono">&lt;MidasModal /&gt;</code> / <code className="font-mono">&lt;MidasEmbed /&gt;</code> / <code className="font-mono">useMidasModal()</code>.
            </p>
            <CodeBlock
              id="nextjs-zero"
              filename="app/api/midas/subscribe/route.ts + SubscribeCTA.tsx"
              code={`// 1. app/api/midas/subscribe/route.ts (reads server-only process.env.MIDAS_API_KEY)
export { POST } from '@midas-aem/client/next';

// 2. components/SubscribeCTA.tsx
'use client';
import { MidasModal, MidasEmbed, useMidasModal } from '@midas-aem/client/react';

export function SubscribeCTA() {
  const { open } = useMidasModal({ endpoint: '/api/midas/subscribe', gongId: 'weekly-alpha', themeMode: 'match-host' });

  return (
    <div className="space-y-4">
      <MidasModal
        endpoint="/api/midas/subscribe"
        gongId="weekly-alpha"
        themeMode="match-host"
        progressiveSteps
        showCount
        tags={['react_hero']}
        onSuccess={(res) => console.log('Subscribed:', res)}
        className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
      >
        Subscribe
      </MidasModal>

      <button onClick={(e) => open({ fields: ['email', 'name', 'company'] }, e.currentTarget)}>
        Open Imperatively
      </button>

      <MidasEmbed endpoint="/api/midas/subscribe" gongId="weekly-alpha" layout="horizontal" themeMode="match-host" />
    </div>
  );
}`}
            />
          </section>

          {/* 8. PROGRESSIVE PROFILING & CART RECOVERY */}
          <section id="progressive" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Progressive Profiling, Partial Capture &amp; Cart Recovery</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Supported JSON schema field types: <code className="font-mono">email</code>, <code className="font-mono">text</code>, <code className="font-mono">url</code>, <code className="font-mono">number</code>, <code className="font-mono">tel</code>, <code className="font-mono">select</code> (<code className="font-mono">options: string[]</code>), <code className="font-mono">cadence</code>, and <code className="font-mono">boolean</code> (with conditional <code className="font-mono">followUp</code> expansion). MIDAS always anchors <code className="font-mono">email</code> first. On Step 1 continuation, input blur, or tab close (<code className="font-mono">pagehide</code> beacon), partial data checkpoints to <code className="font-mono">POST /api/public/town-crier/capture-partial</code>. If enabled on the Gong, abandoned sessions receive a recovery nudge with 1-click completion (<code className="font-mono">/api/public/town-crier/recover/:token?complete=1</code>), guarded by a 14-day per-email cooldown and suppression checks.
            </p>
            <CodeBlock
              id="schema-demo"
              filename="progressive-schema-and-cart-recovery.html"
              code={`<button
  data-town-crier-modal
  data-key="midas_pk_YOUR_GONG_KEY"
  data-gong="dev-preview"
  data-progressive-steps="true"
  data-redirect-url="/thank-you"
  data-schema='[
    {"name":"email","type":"email","label":"Work Email","required":true},
    {"name":"name","type":"text","label":"Full Name"},
    {"name":"role","type":"select","label":"Team Role","options":["Founder","Staff Engineer","Growth"]},
    {"name":"cadence","type":"cadence","label":"Delivery Frequency"},
    {
      "name":"isDeveloper",
      "type":"boolean",
      "label":"Are you building with our API?",
      "followUp":{"name":"githubUrl","type":"url","label":"GitHub URL","placeholder":"https://github.com/you"}
    }
  ]'>
  Join Developer Preview
</button>`}
            />
          </section>

          {/* 9. HOSTED GONG PAGES, RSS & PREFERENCE CENTER */}
          <section id="hosted-pages" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Hosted Gong Archives, RSS 2.0 &amp; Self-Serve Preference Center</h2>
            <EndpointTable
              rows={[
                ['GET /g/:handle', 'Public workspace newsletter directory (claim handle under Account -> Settings).'],
                ['GET /g/:handle/:gongSlug | /g/:gongId', 'Hosted SSR landing page + embedded midas_pk_ signup form + public broadcast archive.'],
                ['GET /g/:handle/:gongSlug/issues/:broadcastId', 'SEO-indexed broadcast issue permalink with Article JSON-LD & OpenGraph unfurls.'],
                ['GET /g/:handle/:gongSlug/rss.xml', 'Auto-generated RSS 2.0 XML feed of completed public issues.'],
                ['GET | POST /p/:token', 'Self-Serve Subscriber Preference Center (edit name, cadence, multi-Gong toggles, or unsubscribe all).'],
                ['GET /api/public/town-crier/subscribers/status', 'Check subscriber status, cadence & active Gongs (midas_live_ town_crier:read).'],
                ['PATCH /api/public/town-crier/subscribers/preferences', 'Update subscriber cadence, tags & Gongs programmatically (midas_live_ town_crier:write).'],
                ['POST /api/public/town-crier/gongs | /:id/broadcast', 'Create Gong channels or queue broadcasts headlessly via midas_live_ key.'],
              ]}
            />
          </section>

          {/* 10. EMAIL ENVELOPES & PERSONALIZATION TOKENS */}
          <section id="email-envelopes" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Email Envelopes &amp; Personalization Tokens</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Interpolation order: (1) Variables &amp; Fallbacks (<code className="font-mono">{'{{name|there}}'}</code>, <code className="font-mono">{'{{firstName|there}}'}</code>, <code className="font-mono">{'{{lastName}}'}</code>, <code className="font-mono">{'{{company|your company}}'}</code>, <code className="font-mono">{'{{position|your role}}'}</code>, <code className="font-mono">{'{{senderName}}'}</code>, <code className="font-mono">{'{{reference_company}}'}</code>, <code className="font-mono">{'{{event.property}}'}</code>, <code className="font-mono">{'{{complete_url}}'}</code>, <code className="font-mono">{'{{resume_url}}'}</code>); (2) Tracked Artifacts (<code className="font-mono">{'{{artifact:slug}}'}</code>); (3) Pipe-delimited Spintax (<code className="font-mono">{'{Hi|Hey|Hello}'}</code>); (4) CAN-SPAM postal address + Manage Preferences + RFC-8058 Unsubscribe footer.
            </p>
            <div className="rounded-2xl border border-royal-700/12 bg-white overflow-hidden shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-thistle-50 border-b border-royal-700/10">
                <div className="flex gap-1.5">
                  {(['card', 'editorial', 'minimal', 'plain'] as EnvelopeStyle[]).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setPreviewEnvelope(style)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold capitalize ${
                        previewEnvelope === style ? 'bg-royal-700 text-white' : 'bg-white text-royal-800 border border-royal-700/10'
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

          {/* 11. BEHAVIORAL & TRANSACTIONAL EVENTS */}
          <section id="api-events" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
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
            <EndpointTable
              rows={[
                ['POST /api/events/track', 'Ingest behavioral event with optional JSON properties and idempotencyKey'],
                ['GET /api/events/logs', 'Retrieve latest 50 processed behavioral events'],
                ['GET / POST / PATCH / DELETE /api/events/rules', 'Manage EventTriggerRule actions (SEND_TRANSACTIONAL, ENROLL_CAMPAIGN, SUBSCRIBE_GONG)'],
              ]}
            />
          </section>

          {/* 12. CAMPAIGNS */}
          <section id="api-campaigns" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Campaigns, Sequences &amp; Sandbox</h2>
            <EndpointTable
              rows={[
                ['GET / POST /api/campaigns', 'List sequences or create one (supports Idempotency-Key)'],
                ['GET /api/campaigns/:id/health', 'Inspect queue count, active senders, and actionable diagnostic alerts'],
                ['POST /api/campaigns/:id/leads', 'Attach owned leadIds and reconcile sequence queue'],
                ['PUT /api/campaigns/:id/active-hours', 'Configure timezone, useRecipientTimezone (local morning window), and pauseOnNewsletterSignup'],
                ['POST /api/campaigns/:id/pause | /resume', 'Halt or resume outreach and reconcile pending steps'],
                ['POST /api/campaigns/:id/dispatch-now', 'Trigger a bounded send sweep (<= 5 emails)'],
                ['POST /api/campaigns/:id/drafts/grade', 'Pre-flight spam lexicon, Spintax, CAN-SPAM, and live HTTP link-health check'],
                ['POST /api/campaigns/:id/drafts/test-preview', 'Dispatch 1-click resolved preview to your own account inbox'],
                ['GET /api/sandbox/status · POST /api/sandbox/test-send', 'Send Zero-Setup Sandbox test email strictly to your account email'],
              ]}
            />
          </section>

          {/* 13. LEADS */}
          <section id="api-leads" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Leads, Ingestion Jobs &amp; Enrichment</h2>
            <EndpointTable
              rows={[
                ['POST /api/leads/upload', 'Multipart CSV/XLSX upload with optional columnMapping, verifyEmails, and campaignId'],
                ['GET /api/leads/jobs', 'Poll latest 5 async ingestion job statuses and valid/blocked/duplicate counts'],
                ['GET /api/leads · GET / PUT / DELETE /api/leads/:id', 'Paginated lead CRUD with status and campaignId filters'],
                ['POST /api/leads/:id/enrich', 'Run B2B corporate snapshot & hook enrichment (2 AI credits; bypassed with BYO key)'],
                ['GET / POST / DELETE /api/leads/blocklist', 'Manage domain and email suppression rules'],
              ]}
            />
          </section>

          {/* 14. ARTIFACTS */}
          <section id="api-artifacts" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Tracked Artifacts &amp; MIME Attachments</h2>
            <EndpointTable
              rows={[
                ['GET /api/artifacts', 'List artifacts filtered by campaignId, gongId, or broadcastId with kind, scanStatus and delivery mode'],
                ['GET /api/artifacts/usage', 'Plan usage meter for a scope: used, limit, remaining and maximum upload size'],
                ['POST /api/artifacts/link', 'Create SSRF-validated {{artifact:slug}} smart link with AI usagePrompt'],
                ['POST /api/artifacts/upload-url · POST /api/artifacts/finalize', 'Signed direct upload up to plan max (10/50/100 MB): PUT bytes to storage, then finalize runs type sniffing, metadata stripping and malware scan'],
                ['POST /api/artifacts/upload', 'Legacy inline upload (≤ 4 MB multipart) as tracked LINK or MIME_ATTACHMENT (newsletters/Gongs, ≤ 5 MB)'],
                ['GET /api/artifacts/:id/events', 'View/click/download event log for an artifact'],
                ['GET /r/:token · /click · /download', 'Public smart-link reader page and tracked actions; no personal data in the URL, friendly 410 when removed'],
                ['DELETE /api/artifacts/:id', 'Delete artifact and stored file; past emails show a friendly unavailable page'],
              ]}
            />
          </section>

          {/* 15. DOMAINS, KB & INBOX */}
          <section id="api-workspace" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Domains, Knowledge Base &amp; Inbox (API Key Enabled)</h2>
            <p className="text-xs text-royal-950/80">Supports both Dashboard Session JWTs and scoped <code className="font-mono">midas_live_</code> API keys (<code className="font-mono">domains:*</code>, <code className="font-mono">knowledge:*</code>, <code className="font-mono">inbox:*</code>).</p>
            <EndpointTable
              rows={[
                ['POST /api/domains · /api/domains/esp · /:id/senders', 'Connect Mailgun/Resend/SMTP domains & manage individual mailbox senders'],
                ['GET /api/domains/:id/dns-inspect · POST /bimi · /tracking-domain', 'Authoritative SPF/DKIM/MX/DMARC/CNAME checks, BIMI config, and Cloudflare SaaS tracking CNAMEs'],
                ['GET /api/domains/:id/snapshots', 'Retrieve 30-day Human Open vs. Bounce time-series snapshots'],
                ['GET /api/knowledge · POST /api/knowledge/bases', 'List or create Knowledge Bases for AI grounding'],
                ['POST /api/knowledge/bases/:id/resources/{url,text,file}', 'Ingest SSRF-guarded URL scrapes, playbooks, or PDF/DOCX/MD files'],
                ['POST /api/knowledge/attach', 'Bind a Knowledge Base to a campaign, gong, or broadcast'],
                ['GET /api/inbox · POST /api/inbox/start · POST /api/inbox/:leadId/reply', 'Read threads filtered by domainId/senderId and dispatch direct replies'],
              ]}
            />
          </section>

          {/* 15B. TRANSACTIONAL EMAIL */}
          <section id="api-transactional" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Transactional &amp; Operational Email API (Brevo)</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Workspace/project-scoped transactional email that works out of the box: with no connected provider, MIDAS sends through its own managed sender (platform address as From, your requested <code className="font-mono">from</code> as Reply-To, <code className="font-mono">provider: "midas"</code>) — no Brevo account required. Optionally connect Brevo (HTTP API or SMTP relay) to send from your own domain/sender. Templates, delivery logs and signed webhooks are included. Use classes <code className="font-mono">transactional</code> / <code className="font-mono">operational</code>; <code className="font-mono">category: "marketing"</code> is rejected (use Campaigns or Town Crier). Tracking is off by default and suppression is class-aware. Server-only <code className="font-mono">midas_live_</code> keys only (<code className="font-mono">midas_pk_</code> rejected).
            </p>
            <EndpointTable
              rows={[
                ['POST /api/transactional/send', 'transactional:send — template or inline subject/html, 1–20 recipients, @group refs, variables, dryRun/simulate, Idempotency-Key, correlationId, optional attachments (project opt-in)'],
                ['POST /api/transactional/send-test', 'transactional:send — send to the caller account email'],
                ['GET / POST / PATCH / DELETE /api/transactional/templates', 'templates:read|write — slug-unique templates, version snapshots, variables schema, layouts'],
                ['POST /api/transactional/templates/:slug/preview · /send-test', 'Render subject/HTML/text with warnings or send a test to your own email'],
                ['GET /api/transactional/logs · GET /logs/:id · POST /logs/:id/retry', 'transactional:read logs with summary counts; retry failed/bounced messages (transactional:send)'],
                ['GET / POST / PATCH / DELETE /api/transactional/groups', 'Recipient groups addressable as @managers (transactional:read / transactional:admin)'],
                ['GET /api/transactional/usage', 'Monthly email quota plus byCategory transactional/operational totals'],
                ['GET / POST /api/transactional/projects · PATCH /projects/:slug', 'Projects with default sender, allowedFromDomains and attachmentsEnabled (default off)'],
                ['GET / POST / PATCH / DELETE /api/transactional/members · GET /audit-logs', 'transactional:admin — workspace roles OWNER|ADMIN|DEVELOPER|VIEWER and admin audit trail'],
                ['POST /api/transactional/esp/brevo/connect · GET /esp/brevo · POST /verify', 'transactional:admin — encrypted Brevo API key and/or SMTP relay (smtp-relay.brevo.com:587 STARTTLS), sender verification, webhook URL'],
                ['POST /api/transactional/webhooks/brevo?token=...', 'Public Brevo webhook (delivered, hard/soft bounce, blocked, invalid_email, complaint) with token check and dedupe'],
              ]}
            />
            <CodeBlock
              id="txn-send"
              filename="Transactional send (dry-run preview)"
              code={`curl -X POST "${origin}/api/transactional/send" \
  -H "Authorization: Bearer midas_live_YOUR_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "alex@example.com",
    "template": "order-alert",
    "variables": { "orderCode": "JB-1042", "customer": "Alex", "total": "$42.50", "items": ["2x Flat white"] },
    "dryRun": true
  }'`}
            />
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Templates are safe-rendered (HTML-escaped variables, http(s) URL validation, nested <code className="font-mono">{'{{#if}}/{{else}}'}</code> inside <code className="font-mono">{'{{#each}}'}</code>, <code className="font-mono">../</code> parent paths). Starter templates include <code className="font-mono">shopping-request</code>, <code className="font-mono">order-alert</code>, <code className="font-mono">feedback-notice</code>, <code className="font-mono">fine-notice</code>, <code className="font-mono">internal-alert</code> and <code className="font-mono">account-notice</code>. API keys can be bound to a project (<code className="font-mono">projectId</code>/<code className="font-mono">projectSlug</code> on <code className="font-mono">POST /api/api-keys</code>). Webhooks emit <code className="font-mono">transactional.sent|delivered|bounced|complained|failed|suppressed</code>.
            </p>
          </section>

          {/* 16. REMOTE MCP & DISCOVERY */}
          <section id="mcp-server" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Stateless Remote MCP Server &amp; LLM Discovery</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Connect Claude Code, Cursor, or Codex directly to MIDAS via our stateless Streamable HTTP JSON-RPC 2.0 endpoint at <code className="font-mono">POST {origin}/api/mcp</code> or using the zero-config stdio bridge.
            </p>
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
            <div className="p-4 rounded-2xl bg-white border border-royal-700/10 space-y-2 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-royal-800 uppercase text-[10px]">
                  {MIDAS_REGISTRY.toolCount} Scope-Guarded MCP Tools · v{MIDAS_REGISTRY.version}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <StatusPill tone="positive">{MIDAS_REGISTRY.readOnlyToolCount} read-only</StatusPill>
                  <StatusPill tone="warning">{MIDAS_REGISTRY.writeToolCount} write</StatusPill>
                </div>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 font-mono text-[11px] text-royal-950/85 max-h-72 overflow-y-auto pr-1">
                {MIDAS_REGISTRY.tools.map((tool) => (
                  <li key={tool.name}>
                    • {tool.name} <span className="text-royal-700/70">({tool.scope})</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-royal-950/65 pt-1">
                Protocol versions advertised: <code className="font-mono">{MIDAS_REGISTRY.protocolVersions.join(', ')}</code>. During <code className="font-mono">initialize</code>, a supported client version is echoed; newer requests clamp to <code className="font-mono">{MIDAS_REGISTRY.defaultProtocolVersion}</code> and older ones to the oldest still supported, so already-connected clients keep working across upgrades.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-royal-700/10 space-y-1.5">
              <p className="font-bold text-royal-800 uppercase text-[10px]">Machine-Readable Discovery Endpoints</p>
              <ul className="space-y-1 font-mono text-[11px] text-royal-800">
                <li><a className="hover:underline" href="/llms.txt" target="_blank" rel="noreferrer">GET /llms.txt</a> — llmstxt.org v2 index</li>
                <li><a className="hover:underline" href="/llms-full.txt" target="_blank" rel="noreferrer">GET /llms-full.txt</a> — Full bundled context</li>
                <li><a className="hover:underline" href="/docs.md" target="_blank" rel="noreferrer">GET /docs.md</a> — Markdown technical manual</li>
                <li><a className="hover:underline" href="/openapi.json" target="_blank" rel="noreferrer">GET /openapi.json</a> — OpenAPI 3.1.0 schema</li>
                <li><a className="hover:underline" href="/.well-known/mcp.json" target="_blank" rel="noreferrer">GET /.well-known/mcp.json</a> — MCP discovery manifest</li>
              </ul>
            </div>
          </section>

          {/* 17. WEBHOOKS & HMAC */}
          <section id="webhooks" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Outbound CRM Webhooks, Payloads &amp; HMAC Verification</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Every delivery signs the JSON body with your <code className="font-mono">whsec_...</code> secret using <code className="font-mono">X-Midas-Signature: t=&lt;unix_sec&gt;,v1=&lt;hmac_sha256_hex&gt;</code>, plus <code className="font-mono">X-Midas-Event</code> and <code className="font-mono">X-Midas-Attempt</code> headers. Receivers should reject timestamps older than 5 minutes and compare signatures in constant time. Each endpoint gets up to 3 delivery attempts (no redirects, SSRF-protected). Subscribe to <code className="font-mono">*</code> or any of the {WEBHOOK_EVENTS.length} catalogue events below.
            </p>
            <CodeBlock
              id="wh-verify"
              filename="Next.js & Python Webhook Signature Verification"
              code={`// Node.js / Next.js
import { MidasClient } from '@midas-aem/client';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get('x-midas-signature') || '';
  if (!MidasClient.verifyWebhookSignature(rawBody, sig, process.env.MIDAS_WEBHOOK_SECRET!)) {
    return Response.json({ error: 'Invalid signature' }, { status: 401 });
  }
  const evt = JSON.parse(rawBody);
  return Response.json({ received: true, event: evt.event });
}

# Python
# verify_webhook_signature(raw_body, request.headers.get("X-Midas-Signature"), secret)`}
            />
            <div className="rounded-2xl border border-royal-700/10 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-thistle-500">Event catalogue ({WEBHOOK_EVENTS.length} events)</p>
                <Link to="/profile?tab=webhooks" className="text-[11px] font-bold text-royal-700 hover:underline">Manage endpoints in Webhooks settings</Link>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WEBHOOK_EVENTS.map((event) => (
                  <button
                    key={event.name}
                    type="button"
                    onClick={() => setSelectedWebhookEvent(event.name)}
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold transition-colors ${
                      selectedWebhookEventDef?.name === event.name
                        ? 'bg-royal-700 text-white border-royal-700'
                        : 'bg-thistle-50 text-royal-800 border-royal-700/10 hover:bg-thistle-100'
                    }`}
                  >
                    {event.name}
                  </button>
                ))}
              </div>
              {selectedWebhookEventDef && (
                <p className="text-xs text-royal-950/80 leading-relaxed">
                  <strong>{selectedWebhookEventDef.label}</strong> <span className="text-thistle-500">({selectedWebhookEventDef.category})</span>: {selectedWebhookEventDef.description}
                </p>
              )}
            </div>
            <CodeBlock
              id="wh-payloads"
              filename={`Webhook Event Example — ${selectedWebhookEventDef?.name || ''}`}
              code={JSON.stringify(buildWebhookExampleEnvelope(selectedWebhookEvent), null, 2)}
            />
          </section>

          {/* 18. ECOSYSTEM STACK RECIPES */}
          <section id="ecosystems" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Stack Recipes: Astro, SvelteKit, Webflow, Zapier &amp; n8n</h2>
            <CodeBlock
              id="stack-rec"
              filename="Webflow / Astro / WordPress + n8n HTTP Request"
              code={`<!-- 1. Astro / SvelteKit / Webflow / Framer / WordPress -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>
<div data-town-crier-embed data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-theme-mode="match-host" data-layout="horizontal"></div>

/* 2. n8n / Make / Zapier HTTP Request Node */
Method: POST
URL: ${origin}/api/public/town-crier/subscribe
Header: Authorization: Bearer midas_live_YOUR_SECRET_KEY
JSON Body:
{
  "email": "{{ $json.email }}",
  "name": "{{ $json.full_name }}",
  "gong": "weekly-alpha",
  "tags": ["n8n_crm_sync"]
}`}
            />
          </section>

          {/* 19. CLI */}
          <section id="cli" className="space-y-4 scroll-mt-24 pb-8 border-b border-royal-700/10">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">CLI Scaffolder, MCP Bridge &amp; Operations CLI</h2>
            <CodeBlock
              id="cli-ref"
              filename="Terminal"
              code={`# 1. Login (email OTP creates a midas_live_ API key and stores it in ~/.midas/config.json)
npx @midas-aem/client login --email you@example.com --url ${origin}
npx @midas-aem/client login --key midas_live_YOUR_KEY
npx @midas-aem/client whoami --json
npx @midas-aem/client logout

# 2. Operations commands
npx @midas-aem/client campaigns list
npx @midas-aem/client campaigns create --name "Q1 Clinics" --context "Pain clinic owners in Texas"
npx @midas-aem/client newsletter list
npx @midas-aem/client newsletter analytics
npx @midas-aem/client content draft --topic "Cold email deliverability" --audience "B2B SaaS founders"
npx @midas-aem/client api GET /api/transactional/projects
npx @midas-aem/client api POST /api/transactional/send --data "{\"to\":\"you@example.com\",\"subject\":\"Test\",\"html\":\"<p>Hi</p>\",\"dryRun\":true}"

# 3. Scaffolder & MCP bridge
npx @midas-aem/client init
MIDAS_API_KEY=midas_live_YOUR_KEY npx @midas-aem/client mcp

# 4. Programmatic TypeScript / Python Quick One-Liners
npx tsx -e "import { MidasClient } from '@midas-aem/client'; const m = new MidasClient(); console.log(await m.getStats());"
python -c "from midas_aem import MidasClient; print(MidasClient().get_stats())"`}
            />
          </section>

          {/* 20. STATUS CODES */}
          <section id="errors" className="space-y-4 scroll-mt-24 pb-16">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">HTTP Status &amp; Diagnostics Matrix</h2>
            <EndpointTable
              rows={[
                ['400', 'Validation error, blocklist suppression match, Resend cold-outreach AUP guard, or Mailgun rejection.'],
                ['401', 'Invalid/revoked midas_live_ or midas_pk_ key or expired session JWT.'],
                ['403', 'Missing API scope, midas_pk_ bulk/campaign/origin rejection, VIEWER role mutation, or PlanGuard tier limit.'],
                ['409', 'Duplicate slug, duplicate public handle, or concurrent in-flight Idempotency-Key collision.'],
                ['413', 'Subscriber metadata exceeds 16 KB or uploaded file exceeds plan attachment limit.'],
                ['429', 'Rate limit (60 req/min subscribe, 30 req/min partial capture), sandbox daily cap (15/day), or sender quota exhausted.'],
                ['503', '15s request timeout guard triggered due to upstream AI or database latency.'],
              ]}
            />
          </section>
        </main>

        <aside className="hidden xl:block w-56 shrink-0 py-10 pr-6 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto no-print">
          <p className="text-[10px] font-black uppercase tracking-widest text-thistle-500 mb-3">On This Page</p>
          <ul className="space-y-1.5 text-xs border-l border-royal-700/10 pl-3">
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