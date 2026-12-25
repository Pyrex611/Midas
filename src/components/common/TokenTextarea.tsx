import React, { useEffect, useRef, useState } from 'react';
import { artifactAPI } from '../../services/api';

interface TokenOption {
  token: string;
  label: string;
  category: string;
}

interface TokenTextareaProps {
  value: string;
  onChange: (nextValue: string) => void;
  rows?: number;
  placeholder?: string;
  required?: boolean;
  includeRecoveryTokens?: boolean;
  gongId?: string;
  gongName?: string;
  className?: string;
}

const BASE_TOKENS: TokenOption[] = [
  { token: '{{firstName|there}}', label: 'First Name (fallback)', category: 'Personalization' },
  { token: '{{name|there}}', label: 'Full Name (fallback)', category: 'Personalization' },
  { token: '{{company|your company}}', label: 'Company Name', category: 'Personalization' },
  { token: '{{senderName}}', label: 'Sender Name', category: 'Personalization' },
  { token: '{Hi|Hey|Hello}', label: 'Greeting variations', category: 'Message variations' },
  { token: '{Quick question|Wanted to share}', label: 'Opener variations', category: 'Message variations' },
];

const RECOVERY_TOKENS: TokenOption[] = [
  { token: '{{complete_url}}', label: '1-Click Finish & Subscribe Link', category: 'Cart Recovery' },
  { token: '{{resume_url}}', label: 'Resume Partial Form Link', category: 'Cart Recovery' },
  { token: '{{gongName}}', label: 'Newsletter channel name', category: 'Cart Recovery' },
];

export const TokenTextarea: React.FC<TokenTextareaProps> = ({
  value,
  onChange,
  rows = 6,
  placeholder,
  required = false,
  includeRecoveryTokens = false,
  gongId,
  gongName = 'Weekly Dispatch',
  className = '',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [artifactTokens, setArtifactTokens] = useState<TokenOption[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [triggerStart, setTriggerStart] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    artifactAPI
      .list(gongId ? { gongId } : undefined)
      .then((res) => {
        const list = (res.data || []).map((a: any) => ({
          token: `{{artifact:${a.slug}}}`,
          label: a.title,
          category: 'Artifact',
        }));
        setArtifactTokens(list);
      })
      .catch(() => {});
  }, [gongId]);

  const allTokens: TokenOption[] = [
    ...BASE_TOKENS,
    ...(includeRecoveryTokens ? RECOVERY_TOKENS : []),
    ...artifactTokens,
  ];

  const visibleTokens = allTokens.filter((t) => {
    if (!filterText) return true;
    const q = filterText.toLowerCase();
    return t.token.toLowerCase().includes(q) || t.label.toLowerCase().includes(q);
  });

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    onChange(nextVal);

    const cursor = e.target.selectionStart || 0;
    const beforeCursor = nextVal.slice(0, cursor);
    const lastOpen = beforeCursor.lastIndexOf('{{');
    const lastClose = beforeCursor.lastIndexOf('}}');

    if (lastOpen !== -1 && lastOpen > lastClose) {
      const query = beforeCursor.slice(lastOpen + 2);
      if (!query.includes('\n') && query.length < 28) {
        setTriggerStart(lastOpen);
        setFilterText(query);
        setMenuOpen(true);
        return;
      }
    }

    setMenuOpen(false);
    setTriggerStart(null);
    setFilterText('');
  };

  const insertToken = (tokenStr: string) => {
    const el = textareaRef.current;
    const cursor = el ? el.selectionStart : value.length;
    const replaceStart = triggerStart !== null ? triggerStart : cursor;
    const nextVal = value.slice(0, replaceStart) + tokenStr + value.slice(cursor);
    onChange(nextVal);
    setMenuOpen(false);
    setTriggerStart(null);
    setFilterText('');

    setTimeout(() => {
      if (el) {
        const nextPos = replaceStart + tokenStr.length;
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    }, 10);
  };

  const resolveSamplePreview = (raw: string): string => {
    return raw
      .replace(/\{\{firstName\|([^}]+)\}\}/gi, 'Sarah')
      .replace(/\{\{firstName\}\}/gi, 'Sarah')
      .replace(/\{\{name\|([^}]+)\}\}/gi, 'Sarah Chen')
      .replace(/\{\{name\}\}/gi, 'Sarah Chen')
      .replace(/\{\{company\|([^}]+)\}\}/gi, 'Acme Robotics')
      .replace(/\{\{company\}\}/gi, 'Acme Robotics')
      .replace(/\{\{senderName\}\}/gi, 'Alex Mercer')
      .replace(/\{\{gongName\}\}/gi, gongName)
      .replace(/\{\{complete_url\}\}/gi, 'https://midas.pyrexxai.com/api/public/town-crier/recover/demo?complete=1')
      .replace(/\{\{resume_url\}\}/gi, 'https://midas.pyrexxai.com/api/public/town-crier/recover/demo')
      .replace(/\{\{artifact:([a-z0-9_-]+)\}\}/gi, 'https://midas.pyrexxai.com/assets/$1')
      .replace(/\{([^{}]+?\|[^{}]+?)\}/g, (_, choices) => choices.split('|')[0] || '');
  };

  return (
    <div className="space-y-2 relative">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-thistle-500 font-bold uppercase mr-1">Insert Token (type {'{{'}):</span>
          {allTokens.slice(0, 5).map((t) => (
            <button
              key={t.token}
              type="button"
              onClick={() => {
                setTriggerStart(null);
                insertToken(t.token);
              }}
              className="px-1.5 py-0.5 rounded bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 font-mono text-royal-800 transition-colors"
            >
              {t.token}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="font-bold text-royal-700 hover:underline"
        >
          {showPreview ? 'Edit Raw Copy' : 'Preview as Sarah Chen'}
        </button>
      </div>

      {showPreview ? (
        <div className="p-3.5 bg-white border border-royal-700/12 rounded-xl text-xs whitespace-pre-wrap leading-relaxed text-royal-950 min-h-[120px]">
          {resolveSamplePreview(value) || 'Nothing to preview yet.'}
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          rows={rows}
          value={value}
          onChange={handleChange}
          placeholder={placeholder}
          required={required}
          className={
            className ||
            'w-full p-3 bg-white border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500'
          }
        />
      )}

      {menuOpen && visibleTokens.length > 0 && !showPreview && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-48 overflow-y-auto bg-white border border-royal-700/12 rounded-xl shadow-xl p-1.5 space-y-0.5 text-xs">
          {visibleTokens.map((opt) => (
            <button
              key={opt.token}
              type="button"
              onClick={() => insertToken(opt.token)}
              className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-thistle-100 flex items-center justify-between gap-2"
            >
              <div>
                <code className="font-mono font-bold text-royal-700">{opt.token}</code>
                <span className="text-thistle-500 ml-2 text-[11px]">{opt.label}</span>
              </div>
              <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-thistle-50 border border-royal-700/10 text-royal-800">
                {opt.category}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};