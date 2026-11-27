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
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:Georgia,serif;"><div style="max-width:540px;margin:0 auto;background:#fff;border:1px solid rgba(212,175,55,0.45);border-radius:8px;overflow:hidden;"><div style="padding:24px 28px 14px;text-align:center;border-bottom:2px solid #D4AF37;"><div style="font-family:-apple-system,sans-serif;font-size:18px;font-weight:900;color:#1F1124;letter-spacing:-0.02em;text-transform:uppercase;">Pyrexx AI</div><div style="font-family:-apple-system,sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:0.08em;color:#9E6E9E;margin-top:4px;">Official Publication Edition</div></div><div style="padding:28px;color:#27272a;font-size:15px;line-height:1.7;">${sampleBody}</div></div></body></html>`;
  }
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#F3EBF6;font-family:-apple-system,sans-serif;"><div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid rgba(212,175,55,0.45);box-shadow:0 4px 12px rgba(31,17,36,0.06);overflow:hidden;"><div style="padding:20px 24px 16px;border-bottom:1px solid rgba(212,175,55,0.35);display:flex;align-items:center;gap:10px;"><div style="width:28px;height:28px;border-radius:8px;background:#4A2559;color:#F3D98B;font-weight:800;font-size:11px;line-height:28px;text-align:center;">PX</div><span style="font-size:14px;font-weight:700;color:#1F1124;">Pyrexx AI</span></div><div style="padding:24px;color:#1F1124;font-size:14px;line-height:1.65;">${sampleBody}</div></div></body></html>`;
}

const NAV_GROUPS = [
  {
    group: 'Getting Started',
    items: [
      { id: 'overview', label: 'Architecture Overview' },
      { id: 'quickstart', label: 'Node.js / TS SDK & Sandbox' },
      { id: 'python-sdk', label: 'Python SDK (midas-aem)' },
      { id: 'auth-model', label: 'Auth Planes, Scopes & Limits' },
    ],
  },
  {
    group: 'Town Crier & Website Embeds',
    items: [
      { id: 'dropin-widget', label: 'HTML & Vanilla JS Widget' },
      { id: 'react-sdk', label: 'React & Next.js Integration' },
      { id: 'progressive', label: 'Progressive Profiling Schemas' },
      { id: 'gongs-channels', label: 'Gong Channels & Autoresponders' },
      { id: 'email-envelopes', label: 'Envelopes & Personalization Tokens' },
    ],
  },
  {
    group: 'REST API & AI Agents',
    items: [
      { id: 'api-campaigns', label: 'Campaigns & Sequences' },
      { id: 'api-leads', label: 'Leads, Jobs & Enrichment' },
      { id: 'api-artifacts', label: 'Artifacts & Attachments' },
      { id: 'api-session', label: 'Domains, Inbox & Knowledge Base' },
      { id: 'mcp-server', label: 'Remote MCP Server & llms.txt' },
    ],
  },
  {
    group: 'Webhooks, Automation & CLI',
    items: [
      { id: 'webhooks', label: 'Webhooks & HMAC Verification' },
      { id: 'ecosystems', label: 'Zapier, Make & n8n' },
      { id: 'cli', label: 'CLI Scaffolder & Ops CLI' },
      { id: 'errors', label: 'Status Codes & Diagnostics' },
    ],
  },
];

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
      <pre className="p-4 text-thistle-100 font-mono text-xs overflow-x-auto leading-relaxed select-all">
        {code}
      </pre>
    </div>
  );

  return (
    <div className="min-h-screen bg-thistle-canvas text-royal-950 flex flex-col">
      <header className="h-16 sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-gold-500/40 px-4 sm:px-8 flex items-center justify-between no-print">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="lg:hidden p-2 rounded-lg text-royal-700 hover:bg-thistle-100"
            aria-label="Toggle Docs Navigation"
          >
            <Icons.Menu />
          </button>

          <Link to="/docs" className="flex items-center gap-2.5">
            <span className="text-xl font-black bg-gradient-to-r from-royal-700 via-royal-600 to-gold-500 bg-clip-text text-transparent tracking-wider">
              MIDAS
            </span>
            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-thistle-100 text-royal-800 border border-gold-500/35">
              Developers
            </span>
            <span className="hidden sm:inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-gold-200/70 text-royal-950 border border-gold-400/50">
              v3.3
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative hidden md:block w-64">
            <span className="absolute left-3 top-2.5 text-thistle-500">
              <Icons.Search className="text-sm" />
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter documentation..."
              className="w-full pl-9 pr-3 py-1.5 bg-thistle-canvas border border-gold-500/35 rounded-xl text-xs text-royal-950 placeholder-thistle-500 focus:outline-none focus:border-gold-500"
            />
          </div>

          <a
            href="/docs.md"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:flex px-3 py-1.5 rounded-xl border border-gold-500/40 bg-white hover:bg-thistle-50 text-xs font-mono font-bold text-royal-800 glow-gold-hover items-center gap-1.5"
          >
            <span>docs.md</span>
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 rounded-xl border border-gold-500/40 bg-white hover:bg-thistle-50 text-xs font-bold text-royal-800 glow-gold-hover flex items-center gap-1.5"
          >
            <Icons.Download className="text-gold-600" />
            <span className="hidden sm:inline">PDF</span>
          </button>

          <Link
            to="/"
            className="px-3.5 py-1.5 rounded-xl btn-royal text-xs font-bold flex items-center gap-1.5"
          >
            <span>Workspace</span>
            <Icons.ChevronLeft className="rotate-180" />
          </Link>
        </div>
      </header>

      <div className="max-w-[1440px] w-full mx-auto flex-1 flex">
        <aside
          className={`${
            mobileNavOpen ? 'fixed inset-y-16 left-0 z-30 block shadow-2xl' : 'hidden'
          } lg:block w-68 shrink-0 border-r border-gold-500/40 bg-white/85 backdrop-blur-sm p-5 overflow-y-auto h-[calc(100vh-4rem)] sticky top-16 no-print`}
        >
          <div className="space-y-6">
            {filteredGroups.map((group) => (
              <div key={group.group} className="space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-thistle-500 px-2.5">
                  {group.group}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isActive = activeId === item.id;
                    return (
                      <a
                        key={item.id}
                        href={`#${item.id}`}
                        onClick={() => {
                          setActiveId(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`block px-2.5 py-1.5 rounded-lg text-xs transition-all border ${
                          isActive
                            ? 'bg-royal-700 text-white font-bold border-gold-400/60 shadow-xs'
                            : 'border-transparent text-royal-950/75 hover:text-royal-800 hover:bg-thistle-100/70'
                        }`}
                      >
                        {item.label}
                      </a>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <main className="flex-1 min-w-0 px-5 sm:px-10 lg:px-14 py-10 space-y-14 max-w-4xl">
          {/* OVERVIEW */}
          <section id="overview" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white border border-gold-500/40 text-[11px] font-bold text-royal-800">
              <Icons.Book className="text-gold-600" />
              <span>MIDAS Infrastructure Reference (v3.3)</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-royal-950 tracking-tight">
              Dual-Engine Outbound, Audience &amp; MCP Platform
            </h1>
            <p className="text-sm text-royal-950/80 leading-relaxed">
              MIDAS is a deliverability-first orchestration layer sitting across <strong>Mailgun</strong>, <strong>Resend</strong> (newsletters only), and <strong>Custom SMTP</strong>. It strictly isolates cold outreach sequences (rotated across burner mailboxes with bounded <code>&le;5</code>-send sweeps and 20s per-sender cooldowns) from permission-based newsletters via <strong>Town Crier Gong</strong> channels.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.Campaigns className="text-gold-600" />
                  <span>Cold Sequence Engine</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Multi-sender rotation, recursive Spintax, Knowledge Base grounding, tracked Artifacts, and OOO-aware AI State-Graph replies.
                </p>
              </div>
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.TownCrier className="text-gold-600" />
                  <span>Town Crier &amp; Gongs</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Slug-addressed newsletter channels, Shadow-DOM modals, progressive profiling schemas, and sub-60s welcome autoresponders.
                </p>
              </div>
              <div className="p-4 rounded-2xl card-midas space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-royal-800">
                  <Icons.Bolt className="text-gold-600" />
                  <span>Remote MCP &amp; SDKs</span>
                </div>
                <p className="text-xs text-royal-950/75 leading-relaxed">
                  Stateless Streamable HTTP MCP endpoint (<code>/api/mcp</code>), OpenAPI 3.1, <code>llms.txt</code>, TS/React &amp; Python SDKs.
                </p>
              </div>
            </div>
          </section>

          {/* NODE / TS QUICKSTART */}
          <section id="quickstart" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Node.js / TypeScript SDK &amp; Zero-Setup Sandbox</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Install <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-gold-500/30">@midas-aem/client</code> (ESM + CJS + React + CLI). By default it reads <code className="font-mono">process.env.MIDAS_API_KEY</code> and <code className="font-mono">process.env.MIDAS_BASE_URL</code>.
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

// 1. Fire a Zero-Setup Sandbox test email to your own account inbox (no DNS needed)
await midas.sendSandboxTest({ subject: 'Hello from Midas SDK' });

// 2. Subscribe single or bulk contacts to a Gong channel by slug or ID
await midas.subscribe({
  email: 'alex@acme.com',
  name: 'Alex Mercer',
  gongId: 'weekly-alpha',
  cadence: 'weekly',
  tags: ['enterprise', 'founder'],
  metadata: { company: 'Acme Corp', isDeveloper: true },
});

// 3. Programmatic cold outreach & artifacts
const campaigns = await midas.getCampaigns();
await midas.addLeadsToCampaign(campaigns[0].id, ['lead_cuid_1']);
await midas.dispatchCampaign(campaigns[0].id); // Bounded <=5 sends
await midas.enrichLead('lead_cuid_1'); // 2 AI credits (bypassed with BYO AI key)`}
            />

            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <div className="px-4 py-2.5 bg-thistle-100/80 border-b border-gold-500/35 font-bold text-royal-800 text-[11px] uppercase">
                Complete <code className="font-mono">@midas-aem/client</code> Method Surface
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-royal-950/85">
                <div>• subscribe(payload)</div>
                <div>• bulkSubscribe(subscribers[])</div>
                <div>• getStats()</div>
                <div>• listGongs()</div>
                <div>• createGong(payload)</div>
                <div>• broadcast(gongIdOrSlug, payload)</div>
                <div>• getCampaigns()</div>
                <div>• dispatchCampaign(campaignId)</div>
                <div>• addLeadsToCampaign(campaignId, leadIds)</div>
                <div>• enrichLead(leadId)</div>
                <div>• listArtifacts(filters?)</div>
                <div>• createArtifactLink(payload)</div>
                <div>• deleteArtifact(artifactId)</div>
                <div>• getSandboxStatus()</div>
                <div>• sendSandboxTest(payload?)</div>
                <div>• MidasClient.verifyWebhookSignature(...)</div>
              </div>
            </div>
          </section>

          {/* PYTHON SDK */}
          <section id="python-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Python SDK (<code className="font-mono text-royal-700">midas-aem</code>)</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Official synchronous and <code className="font-mono">asyncio</code> client built on <code className="font-mono">httpx</code> for FastAPI backends, Django, and Python AI agent pipelines. Reads <code className="font-mono">MIDAS_API_KEY</code> and <code className="font-mono">MIDAS_BASE_URL</code> automatically.
            </p>
            <CodeBlock
              id="py-install"
              filename="Python (Sync, Async & Webhook Verification)"
              code={`pip install midas-aem

# app.py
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
client.send_sandbox_test()

# Async FastAPI / LangGraph usage
async with AsyncMidasClient(api_key="midas_live_YOUR_KEY", base_url="${origin}") as async_client:
    stats = await async_client.get_stats()
    await async_client.dispatch_campaign("campaign_cuid_123")

# Verify webhook signature (X-Midas-Signature)
is_valid = verify_webhook_signature(raw_body, signature_header, webhook_secret)`}
            />
          </section>

          {/* AUTH PLANES, SCOPES & RATE LIMITS */}
          <section id="auth-model" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Authentication Planes, Scopes &amp; Limits</h2>
            <div className="p-4 rounded-2xl bg-amber-50 border border-gold-500/50 text-xs text-amber-950 space-y-1.5">
              <p className="font-bold flex items-center gap-1.5">
                <Icons.Warning className="text-amber-700" />
                <span>Important Auth Boundary &amp; Key Security Guidance</span>
              </p>
              <p className="leading-relaxed">
                Workspace API keys (<code className="font-mono">midas_live_...</code>) authenticate Town Crier public routes, Campaigns, Leads, Artifacts, Sandbox, and Remote MCP. Infrastructure setup endpoints (<code className="font-mono">/api/domains</code>, <code className="font-mono">/api/inbox</code>, <code className="font-mono">/api/knowledge</code>) currently require a Dashboard Session JWT. For production React/Next.js apps, keep <code className="font-mono">MIDAS_API_KEY</code> on your backend proxy rather than embedding high-privilege keys in client HTML.
              </p>
            </div>

            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden">
              <table className="min-w-full divide-y divide-gold-500/25 text-left text-xs">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr>
                    <th className="py-3 px-4">Plane</th>
                    <th className="py-3 px-4">Credential Format</th>
                    <th className="py-3 px-4">Supported Surfaces</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20 text-royal-950/80">
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Scoped API Key</td>
                    <td className="py-3 px-4 font-mono">Authorization: Bearer midas_live_...</td>
                    <td className="py-3 px-4 font-mono text-[11px]">/api/public/town-crier/*, /api/campaigns/*, /api/leads/*, /api/artifacts/*, /api/sandbox/*, /api/mcp</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Dashboard Session</td>
                    <td className="py-3 px-4 font-mono">Supabase or Clerk Bearer JWT</td>
                    <td className="py-3 px-4 font-mono text-[11px]">All routes including /api/domains, /api/inbox, /api/knowledge, /api/ai, /api/billing, /api/api-keys</td>
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-bold text-royal-800">Cron Scheduler</td>
                    <td className="py-3 px-4 font-mono">Bearer CRON_SECRET / QStash Sig</td>
                    <td className="py-3 px-4 font-mono text-[11px]">/api/cron/queue, /leads, /followups, /newsletter, /snapshots</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-white border border-gold-500/35 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">Permission Scopes Matrix</p>
                <ul className="space-y-1 font-mono text-[11px] text-royal-950/80">
                  <li><strong>*</strong> — Full workspace API access (default)</li>
                  <li><strong>campaigns:read | write | *</strong> — Outreach &amp; Artifacts</li>
                  <li><strong>leads:read | write | *</strong> — Leads, CSV jobs &amp; blocklist</li>
                  <li><strong>town_crier:read | write | send | *</strong> — Gongs &amp; broadcasts</li>
                  <li><strong>analytics:read</strong> — Telemetry stats probe</li>
                </ul>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-gold-500/35 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">Headers, Idempotency &amp; Rate Limits</p>
                <ul className="space-y-1 text-[11px] text-royal-950/80">
                  <li><code className="font-mono font-bold">Idempotency-Key</code>: Supported on <code className="font-mono">POST /api/campaigns</code> and <code className="font-mono">POST /api/domains</code> (5m TTL; replays return <code className="font-mono">X-Idempotent-Replay: true</code>).</li>
                  <li><strong>Subscribe Rate Limit:</strong> 60 req/min/IP (<code className="font-mono">X-RateLimit-Limit</code>, <code className="font-mono">X-RateLimit-Remaining</code>, <code className="font-mono">Retry-After</code>).</li>
                  <li><strong>Metadata Cap:</strong> Maximum 16 KB JSON per subscriber (<code className="font-mono">413</code> if exceeded).</li>
                </ul>
              </div>
            </div>
          </section>

          {/* HTML & VANILLA JS WIDGET */}
          <section id="dropin-widget" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Universal Drop-In HTML &amp; Vanilla JS Widget</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Load <code className="font-mono">widget.js</code> once anywhere on your site. It isolates all CSS inside native <strong>Shadow DOM</strong>, binds click triggers globally via event delegation, and auto-hydrates dynamically mounted SPA inline embeds via <code className="font-mono">MutationObserver</code>.
            </p>
            <CodeBlock
              id="html-modal"
              filename="modal-and-inline.html"
              code={`<!-- 1. Universal Script (include once in <head> or <body>) -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- 2A. Modal Trigger Button -->
<button
  data-town-crier-modal
  data-key="midas_live_YOUR_KEY"
  data-gong="weekly-alpha"
  data-fields="name,email,cadence"
  data-headline="Join 15,000+ Founders"
  data-subheadline="Weekly deliverability engineering notes."
  data-accent="#4A2559"
  data-bg="#FFFFFF"
  data-text="#1F1124"
  data-radius="20px"
  data-button="Get Instant Access">
  Subscribe via Modal
</button>

<!-- 2B. Inline Embedded Card -->
<div
  data-town-crier-embed
  data-key="midas_live_YOUR_KEY"
  data-gong="weekly-alpha"
  data-layout="card"
  data-fields="name,email,cadence"
  data-headline="Subscribe to Weekly Alpha"
  data-accent="#4A2559">
</div>

<!-- 2C. Imperative JavaScript API -->
<script>
  // Open modal programmatically
  window.TownCrier?.openModal({
    apiKey: 'midas_live_YOUR_KEY',
    gongId: 'weekly-alpha',
    fields: ['name', 'email', 'cadence', 'developer'],
    headline: 'Join Developer Preview',
    accent: '#4A2559',
  });

  // Or submit directly from your own custom HTML form
  async function submitCustomForm(email, name) {
    await window.TownCrier.subscribe({
      apiKey: 'midas_live_YOUR_KEY',
      gongId: 'weekly-alpha',
      email,
      name,
      cadence: 'weekly',
      tags: ['custom_html_form'],
      metadata: { planInterest: 'chief' },
    });
  }
</script>`}
            />

            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Attribute</th><th className="py-2.5 px-4">Default</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-gong</td><td className="py-2 px-4 font-mono">optional</td><td className="py-2 px-4">Target Gong slug or CUID (also accepts <code className="font-mono">data-gong-id</code> / <code className="font-mono">data-gong-slug</code>)</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-fields / data-schema</td><td className="py-2 px-4 font-mono">name,email,cadence</td><td className="py-2 px-4">Comma-separated preset fields or declarative JSON schema array</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-layout</td><td className="py-2 px-4 font-mono">card</td><td className="py-2 px-4">Inline embeds only: <code className="font-mono">card</code> or <code className="font-mono">horizontal</code></td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-endpoint</td><td className="py-2 px-4 font-mono">/api/public/...</td><td className="py-2 px-4">Override submission URL (e.g., your same-origin <code className="font-mono">/api/midas/subscribe</code> proxy)</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-royal-700">data-accent / data-bg / data-text / data-radius</td><td className="py-2 px-4 font-mono">#4A2559</td><td className="py-2 px-4">Color contrast is automatically computed for pill &amp; submit button text</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* REACT & NEXT.JS INTEGRATION */}
          <section id="react-sdk" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">React &amp; Next.js Integration</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Use <code className="font-mono">@midas-aem/client/react</code> for zero-boilerplate triggers and inline cards, paired with a Next.js App Router API route handler so your secret <code className="font-mono">MIDAS_API_KEY</code> never leaves the server.
            </p>
            <CodeBlock
              id="nextjs-proxy"
              filename="app/api/midas/subscribe/route.ts (Recommended Server Proxy)"
              code={`import { NextResponse } from 'next/server';
import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient({
  apiKey: process.env.MIDAS_API_KEY!, // Server-only secret!
  baseUrl: process.env.MIDAS_BASE_URL || '${origin}',
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const data = await midas.subscribe({
      email: body.email,
      name: body.name,
      gongId: body.gongId || 'weekly-alpha',
      cadence: body.cadence || 'weekly',
      metadata: body.metadata,
    });
    return NextResponse.json(data, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Subscription failed' }, { status: 400 });
  }
}`}
            />
            <CodeBlock
              id="react-comp"
              filename="components/NewsletterCTA.tsx (useMidasModal, MidasModal & MidasEmbed)"
              code={`'use client';
import { MidasModal, MidasEmbed, useMidasModal } from '@midas-aem/client/react';

export function NewsletterCTA() {
  const { open } = useMidasModal({
    gongId: 'weekly-alpha',
    headline: 'Join the Alpha',
    accent: '#4A2559',
    developerToggle: true,
  });

  return (
    <div className="space-y-4">
      {/* Declarative Modal Trigger */}
      <MidasModal
        gongId="weekly-alpha"
        headline="Join 15,000+ Engineers"
        accent="#4A2559"
        developerToggle
        className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
      >
        Subscribe
      </MidasModal>

      {/* Imperative Hook Trigger */}
      <button onClick={() => open({ fields: ['name', 'email', 'company'] })}>
        Open Custom Modal
      </button>

      {/* Inline Embed Card */}
      <MidasEmbed gongId="weekly-alpha" layout="card" headline="Weekly Digest" />
    </div>
  );
}`}
            />
          </section>

          {/* PROGRESSIVE PROFILING */}
          <section id="progressive" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Progressive Profiling Schemas</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Pass a declarative JSON array in <code className="font-mono">data-schema</code>. Supported field types: <code className="font-mono">email</code>, <code className="font-mono">text</code>, <code className="font-mono">url</code>, <code className="font-mono">number</code>, <code className="font-mono">tel</code>, <code className="font-mono">select</code> (with <code className="font-mono">options: string[]</code>), <code className="font-mono">cadence</code>, and <code className="font-mono">boolean</code> (with conditional <code className="font-mono">followUp</code> expansion). Extra values persist automatically inside <code className="font-mono">NewsletterRecipient.metadata</code>.
            </p>
            <CodeBlock
              id="schema-demo"
              filename="progressive-schema.html"
              code={`<button
  data-town-crier-modal
  data-key="midas_live_YOUR_KEY"
  data-gong="dev-preview"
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

          {/* GONGS & AUTORESPONDERS */}
          <section id="gongs-channels" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Gong Channels, Autoresponders &amp; Unsubscribe</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              When a subscriber is upserted onto a Gong with <code className="font-mono">welcomeEmailEnabled: true</code>, MIDAS dispatches the welcome email asynchronously in under 60 seconds using the Gong&apos;s isolated dedicated sender (or workspace newsletter sender) with any <code className="font-mono">MIME_ATTACHMENT</code> or <code className="font-mono">{'{{artifact:slug}}'}</code> assets attached. Passing <code className="font-mono">campaignId</code> simultaneously enrolls the subscriber into an outbound sequence.
            </p>
            <CodeBlock
              id="gong-curl"
              filename="Town Crier Public API (cURL)"
              code={`# 1. Create a Gong channel headlessly
curl -X POST "${origin}/api/public/town-crier/gongs" \\
  -H "Authorization: Bearer midas_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Weekly Alpha",
    "slug": "weekly-alpha",
    "cadence": "weekly",
    "templateStyle": "editorial",
    "welcomeEmailEnabled": true,
    "welcomeSubject": "Welcome {{firstName|there}} — Your Architecture Guide",
    "welcomeBody": "Hi {{name}},\\n\\nAccess your guide: {{artifact:welcome-guide}}"
  }'

# 2. Subscribe a contact by Gong slug
curl -X POST "${origin}/api/public/town-crier/subscribe" \\
  -H "Authorization: Bearer midas_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"lead@company.com","name":"Alex Mercer","gong":"weekly-alpha","cadence":"weekly"}'

# 3. Publish a bounded broadcast issue to the Gong
curl -X POST "${origin}/api/public/town-crier/gongs/weekly-alpha/broadcast" \\
  -H "Authorization: Bearer midas_live_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"subject":"Issue #42: Deliverability Invariants","body":"Hi {{firstName}},\\n\\n...","templateStyle":"card"}'`}
            />
          </section>

          {/* EMAIL ENVELOPES & TOKENS */}
          <section id="email-envelopes" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Email Envelopes &amp; Personalization Tokens</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              MIDAS resolves variables first (<code className="font-mono">{'{{name|there}}'}</code>, <code className="font-mono">{'{{firstName}}'}</code>, <code className="font-mono">{'{{lastName}}'}</code>, <code className="font-mono">{'{{company|your company}}'}</code>, <code className="font-mono">{'{{position|your role}}'}</code>, <code className="font-mono">{'{{senderName}}'}</code>, <code className="font-mono">{'{{reference_company}}'}</code>), tracked artifacts second (<code className="font-mono">{'{{artifact:slug}}'}</code>), and pipe-delimited Spintax third (<code className="font-mono">{'{Hi|Hey|Hello}'}</code>), before appending CAN-SPAM postal address &amp; RFC-8058 one-click unsubscribe headers.
            </p>
            <div className="rounded-2xl border border-gold-500/45 bg-white overflow-hidden shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-thistle-50 border-b border-gold-500/35">
                <div className="flex gap-1.5">
                  {(['card', 'editorial', 'minimal', 'plain'] as EnvelopeStyle[]).map((style) => (
                    <button
                      key={style}
                      type="button"
                      onClick={() => setPreviewEnvelope(style)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold capitalize transition-all ${
                        previewEnvelope === style
                          ? 'bg-royal-700 text-white border border-gold-400/50 shadow-xs'
                          : 'bg-white text-royal-800 border border-gold-500/30 hover:bg-thistle-100'
                      }`}
                    >
                      {style}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-thistle-500">Live HTML Render Preview</span>
              </div>
              <iframe
                title="Email Envelope Live Preview"
                srcDoc={buildEnvelopePreviewHtml(previewEnvelope)}
                className="w-full h-72 bg-white border-0"
                sandbox=""
              />
            </div>
          </section>

          {/* REST API: CAMPAIGNS */}
          <section id="api-campaigns" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Campaigns, Sequences &amp; Sandbox</h2>
            <p className="text-xs text-royal-950/80">Supports both Dashboard Session JWTs and scoped API Keys (<code className="font-mono">campaigns:read | campaigns:write</code>).</p>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET / POST /api/campaigns</td><td className="py-2.5 px-4">List sequences or create one (supports <code className="font-mono">Idempotency-Key</code>)</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/campaigns/:id/health</td><td className="py-2.5 px-4">Retrieve queue count, active senders count, and diagnostic alerts</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/campaigns/:id/leads</td><td className="py-2.5 px-4">Attach owned <code className="font-mono">leadIds</code> and reconcile queue</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/campaigns/:id/pause | /resume</td><td className="py-2.5 px-4">Halt or resume outreach and reconcile queued steps</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/campaigns/:id/dispatch-now</td><td className="py-2.5 px-4">Trigger a bounded send sweep (&le; 5 emails)</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/campaigns/:id/drafts/grade</td><td className="py-2.5 px-4">Pre-flight spam trigger, Spintax &amp; CAN-SPAM deliverability audit</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/sandbox/status · POST /api/sandbox/test-send</td><td className="py-2.5 px-4">Check quota and send zero-setup sandbox test strictly to your account email</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* REST API: LEADS */}
          <section id="api-leads" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Leads, Ingestion Jobs &amp; Enrichment</h2>
            <p className="text-xs text-royal-950/80">Supports both Session JWTs and scoped API Keys (<code className="font-mono">leads:read | leads:write</code>).</p>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/leads/upload</td><td className="py-2.5 px-4">Multipart CSV/XLSX upload with optional <code className="font-mono">columnMapping</code>, <code className="font-mono">verifyEmails</code>, and <code className="font-mono">campaignId</code></td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/leads/jobs</td><td className="py-2.5 px-4">Poll status and counts of the latest 5 ingestion jobs</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/leads · GET / PUT / DELETE /api/leads/:id</td><td className="py-2.5 px-4">Paginated lead CRUD with <code className="font-mono">status</code> and <code className="font-mono">campaignId</code> filters</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/leads/:id/enrich</td><td className="py-2.5 px-4">Run B2B corporate snapshot &amp; hook enrichment (2 AI credits; bypassed with BYO key)</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET / POST / DELETE /api/leads/blocklist</td><td className="py-2.5 px-4">Manage domain and email suppression rules</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* REST API: ARTIFACTS */}
          <section id="api-artifacts" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">REST API: Tracked Artifacts &amp; MIME Attachments</h2>
            <p className="text-xs text-royal-950/80">Supports both Session JWTs and scoped API Keys (<code className="font-mono">campaigns:read | campaigns:write</code>).</p>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/artifacts</td><td className="py-2.5 px-4">List artifacts filtered by <code className="font-mono">campaignId</code>, <code className="font-mono">gongId</code>, or <code className="font-mono">broadcastId</code></td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/artifacts/link</td><td className="py-2.5 px-4">Create SSRF-validated <code className="font-mono">{'{{artifact:slug}}'}</code> smart link with AI <code className="font-mono">usagePrompt</code></td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/artifacts/upload</td><td className="py-2.5 px-4">Upload file as tracked <code className="font-mono">LINK</code> or <code className="font-mono">MIME_ATTACHMENT</code> (multipart <code className="font-mono">file</code>)</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">DELETE /api/artifacts/:id</td><td className="py-2.5 px-4">Delete artifact by ID</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* SESSION-ONLY ENDPOINTS: DOMAINS, INBOX, KNOWLEDGE BASE */}
          <section id="api-session" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Session-Authenticated APIs: Domains, Inbox &amp; Knowledge Base</h2>
            <p className="text-xs text-royal-950/80">
              These workspace management routes require a logged-in <strong>Supabase or Clerk Session JWT</strong> (<code className="font-mono">requireAuth</code>).
            </p>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">Method &amp; Endpoint</th><th className="py-2.5 px-4">Description</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/domains · /api/domains/esp</td><td className="py-2.5 px-4">Connect Mailgun (US/EU), Resend (Town Crier), or Custom SMTP domain</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/domains/:id/senders · GET /api/domains/senders/all</td><td className="py-2.5 px-4">Create or list individual mailbox identities with warmup curves</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/domains/:id/dns-inspect · POST /api/domains/:id/bimi</td><td className="py-2.5 px-4">Live SPF/DKIM/MX/DMARC/CNAME verification and BIMI avatar config</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/domains/:id/tracking-domain · GET /snapshots</td><td className="py-2.5 px-4">Configure Cloudflare SaaS tracking CNAME &amp; fetch 30-day open/bounce series</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/inbox · POST /api/inbox/start · POST /api/inbox/:leadId/reply</td><td className="py-2.5 px-4">Filter inbox threads by <code className="font-mono">domainId</code> / <code className="font-mono">senderId</code> and dispatch direct replies</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">GET /api/knowledge · POST /api/knowledge/bases</td><td className="py-2.5 px-4">List or create Knowledge Bases for AI grounding</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/knowledge/bases/:id/resources/url | /text | /file</td><td className="py-2.5 px-4">Ingest SSRF-safe URL scrapes, playbooks, or PDF/DOCX/MD files into a KB</td></tr>
                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">POST /api/knowledge/attach</td><td className="py-2.5 px-4">Bind a Knowledge Base to a <code className="font-mono">campaign</code>, <code className="font-mono">gong</code>, or <code className="font-mono">broadcast</code></td></tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* REMOTE MCP SERVER & LLMS.TXT */}
          <section id="mcp-server" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Stateless Remote MCP Server &amp; LLM Discovery</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Connect Claude Code, Cursor, or Codex directly to MIDAS via our stateless Streamable HTTP JSON-RPC 2.0 server at <code className="font-mono">POST {origin}/api/mcp</code> (authenticated via scoped <code className="font-mono">midas_live_</code> Bearer keys) or using the zero-config stdio bridge.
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-white border border-gold-500/35 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">6 Scope-Guarded MCP Tools</p>
                <ul className="space-y-1 font-mono text-[11px] text-royal-950/85">
                  <li>• midas_create_gong_channel (town_crier:write)</li>
                  <li>• midas_get_embed_snippet (town_crier:read)</li>
                  <li>• midas_subscribe_contact (town_crier:write)</li>
                  <li>• midas_send_sandbox_test (campaigns:write)</li>
                  <li>• midas_get_campaign_health (campaigns:read)</li>
                  <li>• midas_create_artifact (campaigns:write)</li>
                </ul>
              </div>
              <div className="p-4 rounded-2xl bg-white border border-gold-500/35 space-y-1.5">
                <p className="font-bold text-royal-800 uppercase text-[10px]">Machine-Readable Discovery Endpoints</p>
                <ul className="space-y-1 font-mono text-[11px] text-royal-800">
                  <li><a className="hover:underline" href="/llms.txt" target="_blank" rel="noreferrer">GET /llms.txt</a> — llmstxt.org v2 index</li>
                  <li><a className="hover:underline" href="/llms-full.txt" target="_blank" rel="noreferrer">GET /llms-full.txt</a> — Full bundled context</li>
                  <li><a className="hover:underline" href="/docs.md" target="_blank" rel="noreferrer">GET /docs.md</a> — Markdown technical manual</li>
                  <li><a className="hover:underline" href="/openapi.json" target="_blank" rel="noreferrer">GET /openapi.json</a> — OpenAPI 3.1.0 schema</li>
                </ul>
              </div>
            </div>
          </section>

          {/* WEBHOOKS & HMAC */}
          <section id="webhooks" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Outbound CRM Webhooks &amp; HMAC-SHA256 Verification</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Every outbound webhook delivery signs the body with your subscription&apos;s <code className="font-mono">whsec_...</code> secret using <code className="font-mono">X-Midas-Signature: t=&lt;unix_sec&gt;,v1=&lt;hmac_sha256_hex&gt;</code>, enforcing SSRF DNS checks, blocking HTTP redirects, and retrying up to 3 attempts on 5xx/network failures.
            </p>
            <CodeBlock
              id="wh-verify"
              filename="Webhook Event Catalog & Next.js HMAC Verification"
              code={`// Active Events: "*" | "lead.replied" | "gong.subscribed" | "deliverability.circuit_tripped" | "deal.booked"

import { NextResponse } from 'next/server';
import { MidasClient } from '@midas-aem/client';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-midas-signature') || '';
  const secret = process.env.MIDAS_WEBHOOK_SECRET!;

  if (!MidasClient.verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  const event = JSON.parse(rawBody);
  // event.type: event.event, event.data: {...}
  return NextResponse.json({ received: true });
}`}
            />
          </section>

          {/* ZAPIER / MAKE / N8N */}
          <section id="ecosystems" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Zapier, Make &amp; n8n Ecosystem Connectors</h2>
            <p className="text-xs text-royal-950/80 leading-relaxed">
              Pair MIDAS Webhooks (Trigger) with standard HTTP Request Nodes (Action) to keep HubSpot, Pipedrive, Attio, Slack, or Notion synchronized automatically:
            </p>
            <CodeBlock
              id="n8n-recipe"
              filename="n8n / Make HTTP Request Node Configuration"
              code={`Method: POST
URL: ${origin}/api/public/town-crier/subscribe
Authentication: Generic Header Auth
  Header Name:  Authorization
  Header Value: Bearer midas_live_YOUR_API_KEY
JSON Body:
{
  "email": "{{ $json.email }}",
  "name": "{{ $json.full_name }}",
  "gong": "weekly-alpha",
  "tags": ["n8n_crm_sync"]
}`}
            />
          </section>

          {/* CLI */}
          <section id="cli" className="space-y-4 scroll-mt-24 pb-8 border-b border-gold-500/35">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">CLI Scaffolder, MCP Bridge &amp; Operations CLI</h2>
            <CodeBlock
              id="cli-ref"
              filename="Terminal"
              code={`# 1. Interactive project scaffolder (Next.js App Router, Vite React, Node.js)
npx @midas-aem/client init

# 2. Stdio MCP bridge for Claude Code / Cursor / Codex
MIDAS_API_KEY=midas_live_YOUR_KEY npx @midas-aem/client mcp

# 3. Direct operational CLI (from repository root)
node cli/midas.js login --key midas_live_YOUR_KEY --url ${origin}
node cli/midas.js stats
node cli/midas.js gongs list
node cli/midas.js subscribers add --email "lead@acme.com" --name "Alex" --gong weekly-alpha
node cli/midas.js broadcast --gong weekly-alpha --subject "Issue #42" --body "Weekly updates..."`}
            />
          </section>

          {/* ERRORS & DIAGNOSTICS */}
          <section id="errors" className="space-y-4 scroll-mt-24 pb-16">
            <h2 className="text-2xl font-black text-royal-950 tracking-tight">Status Codes, Plan Limits &amp; Diagnostics</h2>
            <div className="rounded-2xl border border-gold-500/40 bg-white overflow-hidden text-xs">
              <table className="min-w-full divide-y divide-gold-500/25 text-left">
                <thead className="bg-thistle-100/80 text-royal-800 font-bold text-[10px] uppercase">
                  <tr><th className="py-2.5 px-4">HTTP</th><th className="py-2.5 px-4">Meaning &amp; Resolution</th></tr>
                </thead>
                <tbody className="divide-y divide-gold-500/20">
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">400</td><td className="py-2 px-4">Validation error, blocklist suppression match, Resend cold-outreach AUP guard, or Mailgun rejection.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">401</td><td className="py-2 px-4">Missing, invalid, or revoked <code className="font-mono">midas_live_</code> key or expired session JWT.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">403</td><td className="py-2 px-4">Missing API key scope (<code className="font-mono">requiredScope</code>), <code className="font-mono">VIEWER</code> role mutation attempt, or PlanGuard tier quota cap.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">409</td><td className="py-2 px-4">Duplicate slug or concurrent in-flight <code className="font-mono">Idempotency-Key</code> collision.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">413</td><td className="py-2 px-4">Subscriber <code className="font-mono">metadata</code> JSON exceeds 16 KB or uploaded file exceeds 10 MB / plan attachment limit.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">429</td><td className="py-2 px-4">Public subscription rate limit (60 req/min), sandbox daily limit (15/day), or sender daily quota exhausted.</td></tr>
                  <tr><td className="py-2 px-4 font-mono font-bold text-rose-600">503</td><td className="py-2 px-4">15s timeout guard triggered due to upstream AI or database latency.</td></tr>
                </tbody>
              </table>
            </div>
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
                  className={`block transition-colors ${
                    activeId === item.id ? 'text-royal-700 font-bold' : 'text-royal-950/60 hover:text-royal-800'
                  }`}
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