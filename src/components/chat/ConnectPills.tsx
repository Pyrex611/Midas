import React, { useEffect, useRef, useState } from 'react';
import { BRAND_PATHS } from '../../lib/brandPaths';

export type AgentId = 'claude' | 'chatgpt' | 'gemini' | 'cursor';
type Brand = keyof typeof BRAND_PATHS;

export const BrandMark: React.FC<{ brand: Brand; size?: number }> = ({ brand, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={BRAND_PATHS[brand]} /></svg>
);

const AGENTS: Array<{ id: AgentId; label: string; brand: Brand }> = [
  { id: 'claude', label: 'Claude', brand: 'claude' },
  { id: 'chatgpt', label: 'ChatGPT', brand: 'openai' },
  { id: 'gemini', label: 'Gemini', brand: 'gemini' },
  { id: 'cursor', label: 'Cursor', brand: 'cursor' },
];

const pill = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-thistle-50 border border-royal-700/10 text-[11px] font-bold text-royal-950 transition-colors';

export const AgentConnectPill: React.FC<{ onSelect: (id: AgentId) => void }> = ({ onSelect }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button type="button" className={pill} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Use MIDAS from your AI agent">
        <span className="flex -space-x-1 text-royal-800">
          {AGENTS.map((a) => <span key={a.id} className="bg-white rounded-full p-0.5"><BrandMark brand={a.brand} size={13} /></span>)}
        </span>
        <span>Connect agents</span>
      </button>
      {open && (
        <div role="menu" className="absolute z-20 bottom-full mb-2 left-0 w-48 bg-white border border-royal-700/10 rounded-xl shadow-lg p-1">
          {AGENTS.map((a) => (
            <button key={a.id} role="menuitem" type="button" onClick={() => { setOpen(false); onSelect(a.id); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-thistle-100 text-xs font-bold text-royal-950">
              <BrandMark brand={a.brand} size={15} />{a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const GitHubConnectPill: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} className={pill} title="Add MIDAS to a repository through a pull request">
    <BrandMark brand="github" size={14} /><span>Connect GitHub</span>
  </button>
);
