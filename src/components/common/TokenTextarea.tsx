import React, { useEffect, useRef, useState } from 'react';
import { artifactAPI } from '../../services/api';
import { Icons } from '../../lib/icons';

interface TokenOption {
  token: string;
  label: string;
  category: string;
  meta?: string;
}

interface TokenTextareaProps {
  value: string;
  onChange: (nextValue: string) => void;
  rows?: number;
  placeholder?: string;
  required?: boolean;
  includeRecoveryTokens?: boolean;
  campaignId?: string;
  gongId?: string;
  broadcastId?: string;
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
  campaignId,
  gongId,
  broadcastId,
  gongName = 'Weekly Dispatch',
  className = '',
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [artifactTokens, setArtifactTokens] = useState<TokenOption[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [triggerStart, setTriggerStart] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    artifactAPI
      .list({
        ...(campaignId ? { campaignId } : {}),
        ...(gongId ? { gongId } : {}),
        ...(broadcastId ? { broadcastId } : {}),
      })
      .then((res) => {
        const rows = Array.isArray(res.data) ? res.data : [];
        const list = rows.map((a: any) => ({
          token: `{{artifact:${a.slug}}}`,
          label: a.title,
          category: 'Artifact',
          meta: [
            a.kind === 'FILE' ? `Hosted file${a.sizeBytes ? ` · ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB` : ''}` : 'Smart link',
            a.attachmentMode === 'MIME_ATTACHMENT' ? 'email attachment' : null,
          ].filter(Boolean).join(' · '),
        }));
        setArtifactTokens(list);
      })
      .catch(() => {});
  }, [campaignId, gongId, broadcastId]);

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

  const pickerTokens = artifactTokens.filter((t) => {
    if (!pickerQuery.trim()) return true;
    const q = pickerQuery.toLowerCase();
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
        setPickerOpen(false);
        return;
      }
    }

    setMenuOpen(false);
    setTriggerStart(null);
    setFilterText('');
  };

  const insertToken = (tokenStr: string, overrideStart?: number) => {
    const el = textareaRef.current;
    const cursor = el ? (el.selectionStart ?? value.length) : value.length;
    const replaceStart = overrideStart !== undefined ? overrideStart : triggerStart !== null ? triggerStart : cursor;
    const nextVal = value.slice(0, replaceStart) + tokenStr + value.slice(cursor);
    onChange(nextVal);
    setMenuOpen(false);
    setPickerOpen(false);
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

  const insertAtCursor = (tokenStr: string) => {
    const el = textareaRef.current;
    insertToken(tokenStr, el ? (el.selectionStart ?? value.length) : value.length);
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
      .replace(/\{\{artifact:([a-z0-9_-]+)\}\}/gi, 'https://midas.pyrexxai.com/r/$1')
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
              onClick={() => insertAtCursor(t.token)}
              className="px-1.5 py-0.5 rounded bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 font-mono text-royal-800 transition-colors"
            >
              {t.token}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPickerOpen((open) => !open);
              setPickerQuery('');
              setMenuOpen(false);
            }}
            aria-expanded={pickerOpen}
            className={`px-1.5 py-0.5 rounded border font-bold transition-colors inline-flex items-center gap-1 ${
              pickerOpen
                ? 'bg-royal-700 text-white border-royal-700'
                : 'bg-gold-100 hover:bg-gold-200 border-royal-700/10 text-amber-900'
            }`}
          >
            <Icons.Link className={pickerOpen ? 'text-gold-300' : 'text-gold-600'} />
            <span>Insert artifact</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="font-bold text-royal-700 hover:underline"
        >
          {showPreview ? 'Edit Raw Copy' : 'Preview as Sarah Chen'}
        </button>
      </div>

      {pickerOpen && !showPreview && (
        <div className="p-2 bg-white border border-royal-700/12 rounded-xl shadow-lg space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9px] font-black uppercase tracking-wider text-thistle-500">Insert artifact</span>
            <button type="button" onClick={() => setPickerOpen(false)} className="text-[10px] font-bold text-thistle-500 hover:text-royal-950">
              Close
            </button>
          </div>
          {artifactTokens.length > 0 && (
            <input
              type="search"
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
              placeholder="Search artifacts by title or token..."
              aria-label="Search artifacts"
              className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-[11px] focus:outline-none focus:border-gold-500"
            />
          )}
          {pickerTokens.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-thistle-500 italic">
              {artifactTokens.length === 0
                ? 'No artifacts in this scope yet. Add a smart link or uploaded file in the Artifacts panel first.'
                : 'No artifacts match that search.'}
            </p>
          ) : (
            <div className="max-h-44 overflow-y-auto space-y-0.5">
              {pickerTokens.map((opt) => (
                <button
                  key={opt.token}
                  type="button"
                  onClick={() => insertAtCursor(opt.token)}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-thistle-100 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-royal-950 truncate">{opt.label}</div>
                    <code className="font-mono text-[10px] text-royal-700 block truncate">{opt.token}</code>
                    {opt.meta && <span className="text-[10px] text-thistle-500 block truncate">{opt.meta}</span>}
                  </div>
                  <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded bg-thistle-50 border border-royal-700/10 text-royal-800 shrink-0">
                    Insert
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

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
