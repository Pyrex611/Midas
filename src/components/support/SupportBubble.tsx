import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { supportAPI, getErrorMessage } from '../../services/api';

type Msg = { role: 'user' | 'bot'; text: string };

export const SupportBubble: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([{ role: 'bot', text: 'Hi! Ask me how anything in MIDAS works. If I cannot fix it, I will pass it to the team.' }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentToTeam, setSentToTeam] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs, open]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput(''); setError(''); setBusy(true);
    const history = msgs.slice(-6);
    setMsgs((m) => [...m, { role: 'user', text }]);
    try {
      const res = await supportAPI.chat(text, history);
      setMsgs((m) => [...m, { role: 'bot', text: res.data.reply }]);
    } catch (err) {
      setError(getErrorMessage(err, 'Support chat is unavailable. Use "Send to the team".'));
    } finally { setBusy(false); }
  };

  const escalate = async () => {
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user')?.text || '';
    const transcript = msgs.filter((m, i) => i > 0).map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.text}`).join('\n');
    setBusy(true); setError('');
    try {
      await supportAPI.ticket(transcript || lastUser || input, pathname);
      setSentToTeam(true);
      setMsgs((m) => [...m, { role: 'bot', text: 'Done. The team has been notified and will reply to your account email.' }]);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not reach the team. Please try again.'));
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed bottom-4 right-4 z-40 print:hidden">
      {open && (
        <div role="dialog" aria-label="MIDAS support" className="mb-3 w-[min(22rem,calc(100vw-2rem))] h-[26rem] max-h-[70vh] flex flex-col bg-white border border-royal-700/10 rounded-2xl shadow-2xl overflow-hidden">
          <div className="px-4 py-3 bg-royal-950 text-white flex items-center justify-between">
            <div><p className="text-sm font-black">MIDAS Support</p><p className="text-[10px] text-thistle-300">Answers in seconds, or we follow up by email</p></div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close support" className="p-1 text-thistle-300 hover:text-white">✕</button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs bg-thistle-50/50" aria-live="polite">
            {msgs.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <p className={`max-w-[85%] px-3 py-2 rounded-2xl whitespace-pre-wrap ${m.role === 'user' ? 'bg-royal-950 text-white' : 'bg-white border border-royal-700/10 text-royal-950'}`}>{m.text}</p>
              </div>
            ))}
            {busy && <p className="text-[11px] text-thistle-500">Thinking…</p>}
            {error && <p role="alert" className="text-[11px] text-red-700">{error}</p>}
            <div ref={endRef} />
          </div>
          <div className="p-2 border-t border-royal-700/10 space-y-2">
            {!sentToTeam && msgs.length > 1 && <button type="button" onClick={escalate} disabled={busy} className="text-[11px] font-bold text-royal-800 underline disabled:opacity-50">Send to the team</button>}
            <div className="flex gap-2">
              <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Type your question" aria-label="Your message" maxLength={1000} className="flex-1 px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs" />
              <button type="button" onClick={send} disabled={busy || !input.trim()} className="px-3 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">Send</button>
            </div>
          </div>
        </div>
      )}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Close support' : 'Open support chat'} className="ml-auto flex items-center gap-2 px-4 py-3 rounded-full bg-royal-950 text-gold-300 border border-royal-700/12 shadow-xl text-xs font-black hover:bg-royal-800">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
        <span className="hidden sm:inline">Help</span>
      </button>
    </div>
  );
};
