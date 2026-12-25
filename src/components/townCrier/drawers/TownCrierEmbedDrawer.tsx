import React, { useState, useEffect } from 'react';
import { Sheet } from '../../common/Sheet';
import { useToast } from '../../../context/ToastContext';
import { Icons } from '../../../lib/icons';

interface TownCrierEmbedDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  gongs?: any[];
}

export const TownCrierEmbedDrawer: React.FC<TownCrierEmbedDrawerProps> = ({
  isOpen,
  onClose,
  gongs = [],
}) => {
  const { toast } = useToast();
  const [selectedGongId, setSelectedGongId] = useState<string>('');
  const [embedFrameworkTab, setEmbedFrameworkTab] = useState<
    'modal' | 'inline' | 'progressive' | 'nextjs' | 'stacks' | 'node'
  >('modal');
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);

  // Interactive Palette Customizer
  const [themeMode, setThemeMode] = useState<'custom' | 'match-host'>('custom');
  const [accent, setAccent] = useState('#4A2559');
  const [bg, setBg] = useState('#FFFFFF');
  const [text, setText] = useState('#1F1124');
  const [layout, setLayout] = useState<'card' | 'horizontal'>('card');
  const [progressiveSteps, setProgressiveSteps] = useState(true);
  const [showCount, setShowCount] = useState(true);

  useEffect(() => {
    if (isOpen && gongs.length > 0 && !selectedGongId) {
      setSelectedGongId(gongs[0].id);
    }
  }, [isOpen, gongs, selectedGongId]);

  const activeGong = gongs.find((g) => g.id === selectedGongId) || gongs[0] || null;

  useEffect(() => {
    if (activeGong) {
      setThemeMode(activeGong.themeMode === 'match-host' ? 'match-host' : 'custom');
      setAccent(activeGong.accentColor || '#4A2559');
      setBg(activeGong.bgColor || '#FFFFFF');
      setText(activeGong.textColor || '#1F1124');
    }
  }, [activeGong?.id]);

  const copyToClipboard = async (code: string, label: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedSnippet(label);
      toast.success(`${label} copied to clipboard!`, 'Copied');
      setTimeout(() => setCopiedSnippet(null), 2500);
    } catch {
      toast.error('Could not copy code to clipboard', 'Error');
    }
  };

  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';
  const gongSlug = activeGong?.slug || 'weekly-alpha';
  const pubKey = activeGong?.publishableKey || 'midas_pk_YOUR_GONG_KEY';

  const modalSnippet = `<!-- 1. Include Universal Script once in <head> or <body> -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- 2. Click-to-Open Modal Button (Uses safe write-only midas_pk_ Publishable Key) -->
<button
  data-town-crier-modal
  data-key="${pubKey}"
  data-gong="${gongSlug}"
  data-fields="email,name,cadence"
  data-theme-mode="${themeMode}"
  data-accent="${accent}"
  data-bg="${bg}"
  data-text="${text}"
  data-progressive-steps="${progressiveSteps}"
  data-show-count="${showCount}"
  data-headline="${activeGong?.headline || 'Join 15,000+ Founders'}"
  data-subheadline="${activeGong?.subheadline || 'Choose your digest frequency.'}"
  data-button="${activeGong?.buttonText || 'Get Instant Access'}">
  Subscribe
</button>`;

  const inlineSnippet = `<!-- 1. Include Universal Script -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- 2. In-Page Inline Embed (Supports 'card' or 'horizontal' bar) -->
<div
  data-town-crier-embed
  data-key="${pubKey}"
  data-gong="${gongSlug}"
  data-layout="${layout}"
  data-theme-mode="${themeMode}"
  data-accent="${accent}"
  data-bg="${bg}"
  data-text="${text}"
  data-show-count="${showCount}"
  data-fields="${layout === 'horizontal' ? 'email,name' : 'email,name,cadence'}"
  data-headline="Subscribe to ${activeGong?.name || 'Weekly Dispatch'}"
  data-subheadline="Deep dives delivered directly to your inbox.">
</div>`;

  const progressiveSnippet = `<!-- Email-First Progressive Profiling (Pairs with Cart Recovery if abandoned) -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<button
  data-town-crier-modal
  data-key="${pubKey}"
  data-gong="${gongSlug}"
  data-theme-mode="${themeMode}"
  data-accent="${accent}"
  data-bg="${bg}"
  data-text="${text}"
  data-progressive-steps="true"
  data-schema='[
    {"name":"email","type":"email","label":"Work Email","required":true},
    {"name":"name","type":"text","label":"Full Name"},
    {"name":"company","type":"text","label":"Company"},
    {"name":"isDeveloper","type":"boolean","label":"Are you a developer?","followUp":{"name":"githubUrl","type":"url","label":"GitHub URL"}}
  ]'>
  Progressive Profiling Modal
</button>`;

  const nextJsSnippet = `// 1. app/api/midas/subscribe/route.ts (Zero-CLI 1-line Server Proxy)
export { POST } from '@midas-aem/client/next';

// 2. components/SubscribeCTA.tsx (Client Component - zero secrets exposed!)
'use client';
import { MidasModal, MidasEmbed } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    <>
      <MidasModal
        endpoint="/api/midas/subscribe"
        gongId="${gongSlug}"
        themeMode="${themeMode}"
        accent="${accent}"
        bg="${bg}"
        text="${text}"
        progressiveSteps={${progressiveSteps}}
        showCount={${showCount}}
        className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
      >
        Subscribe
      </MidasModal>

      <MidasEmbed gongId="${gongSlug}" endpoint="/api/midas/subscribe" layout="${layout}" themeMode="${themeMode}" />
    </>
  );
}`;

  const stacksSnippet = `<!-- === 1. ASTRO / SVELTEKIT / REMIX / WEBFLOW / FRAMER === -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>
<div data-town-crier-embed data-key="${pubKey}" data-gong="${gongSlug}" data-theme-mode="match-host" data-layout="horizontal"></div>

<!-- === 2. LIVE READER SOCIAL-PROOF COUNTER === -->
<span data-town-crier-count data-key="${pubKey}" data-gong="${gongSlug}" data-prefix="Join "></span>

<!-- === 3. WORDPRESS SHORTCODE / CUSTOM HTML BLOCK === -->
<div class="wp-block-html">
  <script src="${origin}/api/public/town-crier/widget.js" async></script>
  <button data-town-crier-modal data-key="${pubKey}" data-gong="${gongSlug}" data-theme-mode="match-host">
    Join Newsletter
  </button>
</div>

// === 4. CLAUDE CODE / CURSOR (.mcp.json) ===
{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_SECRET_KEY",
        "MIDAS_BASE_URL": "${origin}"
      }
    }
  }
}`;

  const nodeJsSnippet = `import { MidasClient } from '@midas-aem/client';

// Automatically reads process.env.MIDAS_API_KEY
const client = new MidasClient({ baseUrl: '${origin}' });

await client.subscribe({
  email: 'prospect@acme.com',
  name: 'Alex Mercer',
  gongId: '${gongSlug}',
  cadence: 'weekly',
  tags: ['enterprise'],
  metadata: { company: 'Acme Corp', isDeveloper: true },
});`;

  const CodePanel = ({ filename, code, copyId }: { filename: string; code: string; copyId: string }) => (
    <div className="rounded-2xl border border-royal-700/12 bg-royal-950 overflow-hidden shadow-lg">
      <div className="flex items-center justify-between px-4 py-2.5 bg-royal-800/70 border-b border-royal-700/10">
        <span className="text-[11px] font-mono font-bold text-thistle-300">{filename}</span>
        <button
          type="button"
          onClick={() => copyToClipboard(code, copyId)}
          className="px-3 py-1 bg-royal-950 hover:bg-royal-700 text-thistle-100 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 border border-royal-700/10"
        >
          {copiedSnippet === copyId ? <Icons.CheckCircle className="text-emerald-400" /> : <Icons.Copy className="text-gold-400" />}
          <span>{copiedSnippet === copyId ? 'Copied!' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 text-thistle-100 font-mono text-[11px] overflow-x-auto whitespace-pre leading-relaxed select-all">
        {code}
      </pre>
    </div>
  );

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="Universal Town Crier Integration Suite"
      description="Pre-filled with safe channel Publishable Keys (midas_pk_), live color palette matching, and stack recipes."
      width="2xl"
    >
      <div className="space-y-5 text-xs">
        {/* Live Palette & Gong Configurator */}
        <div className="p-4 bg-thistle-50 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target newsletter channel</label>
              <select
                value={selectedGongId}
                onChange={(e) => setSelectedGongId(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950"
              >
                {gongs.length === 0 ? (
                  <option value="">Default (weekly-alpha)</option>
                ) : (
                  gongs.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} (/{g.slug})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Color Palette Mode</label>
              <div className="flex p-1 bg-thistle-200/70 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setThemeMode('custom')}
                  className={`flex-1 py-1 rounded-lg font-bold ${
                    themeMode === 'custom' ? 'bg-royal-700 text-white' : 'text-royal-800'
                  }`}
                >
                  Custom Palette
                </button>
                <button
                  type="button"
                  onClick={() => setThemeMode('match-host')}
                  className={`flex-1 py-1 rounded-lg font-bold ${
                    themeMode === 'match-host' ? 'bg-royal-700 text-white' : 'text-royal-800'
                  }`}
                >
                  Match Host Software
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {[
              ['Accent', accent, setAccent],
              ['Background', bg, setBg],
              ['Text', text, setText],
            ].map(([lbl, val, setter]) => (
              <div key={lbl as string} className="flex items-center gap-1.5 bg-white px-2 py-1 rounded-lg border border-royal-700/10">
                <input
                  type="color"
                  value={val as string}
                  onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                  className="w-5 h-5 border-0 p-0 cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <span className="block text-[9px] font-bold uppercase text-thistle-500">{lbl as string}</span>
                  <input
                    type="text"
                    value={val as string}
                    onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                    className="w-full font-mono text-[10px] font-bold focus:outline-none"
                  />
                </div>
              </div>
            ))}

            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value as any)}
              className="px-2 py-1 bg-white border border-royal-700/10 rounded-lg font-bold text-[11px]"
            >
              <option value="card">Layout: Card</option>
              <option value="horizontal">Layout: Horizontal</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-[11px]">
            <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={progressiveSteps}
                onChange={(e) => setProgressiveSteps(e.target.checked)}
                className="rounded text-royal-700"
              />
              <span>2-Step Email-First (Cart Recovery Optimal)</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={showCount}
                onChange={(e) => setShowCount(e.target.checked)}
                className="rounded text-royal-700"
              />
              <span>Show Live Reader Count Badge</span>
            </label>
          </div>
        </div>

        <div className="flex border-b border-royal-700/10 gap-2 pb-2 overflow-x-auto">
          {[
            ['modal', '1. Modal'],
            ['inline', '2. In-Page Embed'],
            ['progressive', '3. Progressive Profiling'],
            ['nextjs', '4. Next.js / React'],
            ['stacks', '5. Astro / Webflow / MCP'],
            ['node', '6. Node.js SDK'],
          ].map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => setEmbedFrameworkTab(tabKey as any)}
              className={`text-xs font-bold px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${
                embedFrameworkTab === tabKey
                  ? 'bg-royal-700 text-white border border-royal-700/12 shadow-2xs'
                  : 'text-royal-800 hover:bg-thistle-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {embedFrameworkTab === 'modal' && (
          <CodePanel filename="modal-embed.html" code={modalSnippet} copyId="HTML Modal Snippet" />
        )}
        {embedFrameworkTab === 'inline' && (
          <CodePanel filename="inline-embed.html" code={inlineSnippet} copyId="Inline Embed Snippet" />
        )}
        {embedFrameworkTab === 'progressive' && (
          <CodePanel filename="progressive-profiling.html" code={progressiveSnippet} copyId="Progressive Profiling Snippet" />
        )}
        {embedFrameworkTab === 'nextjs' && (
          <CodePanel filename="app/api/midas/subscribe/route.ts + SubscribeCTA.tsx" code={nextJsSnippet} copyId="Next.js Proxy + React" />
        )}
        {embedFrameworkTab === 'stacks' && (
          <CodePanel filename="stack-recipes.txt" code={stacksSnippet} copyId="Stack Recipes" />
        )}
        {embedFrameworkTab === 'node' && (
          <CodePanel filename="server/subscribe.ts" code={nodeJsSnippet} copyId="Node.js SDK Snippet" />
        )}

        <div className="pt-3 border-t border-royal-700/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 btn-royal rounded-xl text-xs font-bold"
          >
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
};