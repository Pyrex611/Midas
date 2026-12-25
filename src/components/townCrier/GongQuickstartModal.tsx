import React, { useState } from 'react';
import { Sheet } from '../common/Sheet';
import { useToast } from '../../context/ToastContext';
import { Icons } from '../../lib/icons';

interface GongQuickstartModalProps {
  isOpen: boolean;
  onClose: () => void;
  gong: {
    id: string;
    name: string;
    slug: string;
    publishableKey?: string | null;
    welcomeEmailEnabled?: boolean;
    cartRecoveryEnabled?: boolean;
    embedTheme?: string;
    themeMode?: string;
    accentColor?: string;
    bgColor?: string;
    textColor?: string;
  } | null;
}

export const GongQuickstartModal: React.FC<GongQuickstartModalProps> = ({
  isOpen,
  onClose,
  gong,
}) => {
  const { toast } = useToast();
  const [activeSnippetTab, setActiveSnippetTab] = useState<'html' | 'inline' | 'nextjs' | 'curl'>('html');
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  if (!gong) return null;

  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';
  const pubKey = gong.publishableKey || 'midas_pk_YOUR_GONG_KEY';
  const accent = gong.accentColor || '#4A2559';
  const bg = gong.bgColor || '#FFFFFF';
  const text = gong.textColor || '#1F1124';
  const themeMode = gong.themeMode || 'custom';

  const copyCode = (code: string, label: string) => {
    navigator.clipboard.writeText(code);
    setCopiedLabel(label);
    toast.success(`${label} copied to clipboard`, 'Ready to Deploy');
    setTimeout(() => setCopiedLabel(null), 2500);
  };

  const htmlSnippet = `<!-- 1. Universal Script Tag (Include once in <head> or <body>) -->
<script src="${origin}/api/public/town-crier/widget.js" async></script>

<!-- 2. Modal Trigger Button bound to ${gong.name} via write-only Publishable Key -->
<button
  data-town-crier-modal
  data-key="${pubKey}"
  data-gong="${gong.slug}"
  data-fields="email,name,cadence"
  data-theme-mode="${themeMode}"
  data-accent="${accent}"
  data-bg="${bg}"
  data-text="${text}"
  data-progressive-steps="${Boolean(gong.cartRecoveryEnabled)}">
  Subscribe to ${gong.name}
</button>`;

  const inlineSnippet = `<script src="${origin}/api/public/town-crier/widget.js" async></script>

<div
  data-town-crier-embed
  data-key="${pubKey}"
  data-gong="${gong.slug}"
  data-layout="card"
  data-theme-mode="${themeMode}"
  data-accent="${accent}"
  data-bg="${bg}"
  data-text="${text}"
  data-show-count="true">
</div>`;

  const nextJsSnippet = `// 1. app/api/midas/subscribe/route.ts
export { POST } from '@midas-aem/client/next';

// 2. Client Component
'use client';
import { MidasModal } from '@midas-aem/client/react';

export function SubscribeCTA() {
  return (
    <MidasModal
      endpoint="/api/midas/subscribe"
      gongId="${gong.slug}"
      themeMode="${themeMode}"
      accent="${accent}"
    >
      Subscribe to ${gong.name}
    </MidasModal>
  );
}`;

  const curlSnippet = `curl -X POST "${origin}/api/public/town-crier/subscribe" \\
  -H "Authorization: Bearer ${pubKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "email": "lead@company.com",
    "name": "Alex Mercer",
    "cadence": "weekly"
  }'`;

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={`Deploy "${gong.name}" Channel`}
      description="Pre-filled with this channel's safe Publishable Key (midas_pk_) and Color Palette."
      width="xl"
    >
      <div className="space-y-5 text-xs">
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-col gap-1.5 text-emerald-950">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <p className="font-bold">Channel Ready to Ingest: /{gong.slug}</p>
          </div>
          <p className="text-[11px] opacity-90">
            Publishable Key: <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded font-bold">{pubKey}</code>
          </p>
          <p className="text-[11px] opacity-80">
            {gong.welcomeEmailEnabled ? 'Welcome autoresponder active (<60s)' : 'Welcome autoresponder off'}
            {gong.cartRecoveryEnabled ? ' · Cart Recovery enabled' : ''}
          </p>
        </div>

        <div className="flex border-b border-royal-700/10 gap-2 pb-2 overflow-x-auto">
          {[
            ['html', '1. Modal Button'],
            ['inline', '2. In-Page Embed'],
            ['nextjs', '3. Next.js / React'],
            ['curl', '4. cURL Test'],
          ].map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveSnippetTab(tab as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                activeSnippetTab === tab
                  ? 'bg-royal-700 text-white border border-royal-700/12 shadow-2xs'
                  : 'text-royal-800 hover:bg-thistle-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {[
          { key: 'html', file: 'modal-button.html', code: htmlSnippet, label: 'HTML Modal Snippet' },
          { key: 'inline', file: 'inline-card.html', code: inlineSnippet, label: 'Inline Embed Snippet' },
          { key: 'nextjs', file: 'nextjs-zero-cli.tsx', code: nextJsSnippet, label: 'Next.js Snippet' },
          { key: 'curl', file: 'terminal-test.sh', code: curlSnippet, label: 'cURL Command' },
        ]
          .filter((item) => item.key === activeSnippetTab)
          .map((item) => (
            <div key={item.key} className="rounded-2xl border border-royal-700/12 bg-royal-950 overflow-hidden shadow-lg">
              <div className="flex justify-between items-center px-4 py-2 bg-royal-800/70 border-b border-royal-700/10 font-mono text-[11px] text-thistle-300">
                <span>{item.file}</span>
                <button
                  type="button"
                  onClick={() => copyCode(item.code, item.label)}
                  className="text-xs text-thistle-100 hover:text-gold-300 font-bold flex items-center gap-1"
                >
                  {copiedLabel === item.label ? <Icons.CheckCircle className="text-emerald-400" /> : <Icons.Copy className="text-gold-400" />}
                  <span>{copiedLabel === item.label ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="p-4 text-thistle-100 font-mono text-xs overflow-x-auto select-all">{item.code}</pre>
            </div>
          ))}

        <div className="pt-3 border-t border-royal-700/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 btn-royal rounded-xl text-xs font-bold"
          >
            Done with Setup
          </button>
        </div>
      </div>
    </Sheet>
  );
};