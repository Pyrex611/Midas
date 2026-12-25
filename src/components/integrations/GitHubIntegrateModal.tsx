import React, { useEffect, useMemo, useRef, useState } from 'react';
import { githubAPI, getErrorMessage } from '../../services/api';

type Preset = 'newsletter_modal' | 'blog_with_newsletter' | 'custom';
type Step = 'connect' | 'configure' | 'review' | 'done';

const PRESETS: Array<{ id: Preset; title: string; body: string }> = [
  { id: 'newsletter_modal', title: 'Newsletter signup', body: 'A signup form and the API route that keeps your key private.' },
  { id: 'blog_with_newsletter', title: 'Blog with signup', body: 'Blog pages that publish from MIDAS, plus the signup form.' },
  { id: 'custom', title: 'Something else', body: 'Describe a MIDAS integration in your own words.' },
];

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onPreviewWithoutGitHub?: () => void;
}

export const GitHubIntegrateModal: React.FC<Props> = ({ isOpen, onClose, onPreviewWithoutGitHub }) => {
  const [step, setStep] = useState<Step>('connect');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [token, setToken] = useState('');
  const [repos, setRepos] = useState<Array<{ fullName: string; private: boolean }>>([]);
  const [repo, setRepo] = useState('');
  const [repoOpen, setRepoOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [preset, setPreset] = useState<Preset>('newsletter_modal');
  const [goal, setGoal] = useState('');
  const [plan, setPlan] = useState<any>(null);
  const [account, setAccount] = useState('');
  const [notice, setNotice] = useState('');
  const [appInfo, setAppInfo] = useState<{ installUrl?: string | null; authType?: string | null; connected?: boolean }>({});
  const [pr, setPr] = useState<any>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const loadRepos = async () => {
    const res = await githubAPI.listRepos();
    setRepos(res.data || []);
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(''); setPlan(null); setPr(null); setLoading(true);
    setNotice(''); setAccount('');
    githubAPI.getStatus(true)
      .then(async (res) => {
        setAppInfo({ installUrl: res.data?.githubAppConfigured ? res.data?.installUrl : null, authType: res.data?.authType, connected: !!res.data?.connected });
        if (res.data?.connected && res.data?.tokenStatus === 'invalid') {
          setNotice((res.data?.tokenError || 'This GitHub connection no longer works.') + ' Reconnect below.');
          setStep('connect');
        } else if (res.data?.connected) {
          setAccount(res.data.connection?.accountLogin || '');
          await loadRepos();
          if (res.data.connection?.selectedRepo) setRepo(res.data.connection.selectedRepo);
          setStep('configure');
        } else setStep('connect');
      })
      .catch(() => setStep('connect'))
      .finally(() => setLoading(false));
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const shown = useMemo(() => repos.filter((r) => r.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 30), [repos, query]);

  if (!isOpen) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (err: any) {
      if (err?.response?.status === 403) window.dispatchEvent(new Event('open_plan_selector'));
      setError(getErrorMessage(err, 'Something went wrong. Nothing was changed in your repository.'));
    } finally { setBusy(false); }
  };

  const connect = () => run(async () => {
    await githubAPI.connectPat(token.trim());
    setToken('');
    await loadRepos();
    setStep('configure');
  });

  const refreshAfterAppChange = () => run(async () => {
    await loadRepos();
    setNotice('');
    setStep('configure');
  });

  const disconnect = () => run(async () => {
    await githubAPI.disconnect();
    setAppInfo((a) => ({ ...a, connected: false }));
    setRepos([]); setRepo('');
    setNotice('GitHub disconnected. Connect again to continue.');
  });

  const analyze = () => run(async () => {
    const res = await githubAPI.planPr({ repoFullName: repo, preset, goal: preset === 'custom' ? goal.trim() : undefined });
    setPlan(res.data);
    setStep('review');
  });

  const openPr = () => run(async () => {
    const res = await githubAPI.openPr({ repoFullName: repo, prTitle: plan.prTitle, prBody: plan.prBody, files: plan.files });
    setPr(res.data);
    setStep('done');
  });

  const field = 'w-full px-3.5 py-2.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm text-royal-950';
  const canAnalyze = repo && (preset !== 'custom' || goal.trim().length > 9);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-royal-950/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="gh-title" className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-2xl outline-none">
        <div className="flex items-start justify-between p-5 border-b border-royal-700/10">
          <div>
            <h2 id="gh-title" className="text-base font-black text-royal-950">Add MIDAS to your repository</h2>
            <p className="text-xs text-thistle-500 mt-1">We open a pull request with new files only. Your existing code is never edited.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 text-thistle-500 hover:text-royal-950"><i className="lni lni-close" aria-hidden="true" /></button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-800 text-xs">{error}</div>}
          {loading ? <p className="py-8 text-center text-xs text-thistle-500">Checking your GitHub connection…</p> : null}

          {!loading && step === 'connect' && (
            <>
              {notice && <div role="status" className="p-3 rounded-xl bg-amber-50 text-amber-900 text-xs">{notice}</div>}

              <div className="p-3.5 border border-royal-700/10 rounded-xl space-y-2">
                <p className="text-xs font-bold text-royal-950">Option 1: Use a GitHub token</p>
                <p className="text-[11px] text-royal-800">Create a fine-grained token on GitHub. Under <b>Repository access</b> pick <b>All repositories</b> or only the ones you want. Under <b>Repository permissions</b>, set <b>Contents</b> and <b>Pull requests</b> to read and write. Pasting a new token replaces the old one.</p>
                <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" className={field} aria-label="GitHub token" />
                <div className="flex justify-end"><button type="button" disabled={busy || token.trim().length < 20} onClick={connect} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{busy ? 'Connecting…' : 'Save token'}</button></div>
              </div>

              {appInfo.installUrl && (
                <div className="p-3.5 border border-royal-700/10 rounded-xl space-y-2">
                  <p className="text-xs font-bold text-royal-950">Option 2: Use the MIDAS GitHub app</p>
                  <p className="text-[11px] text-royal-800">No token to expire. On GitHub, choose which repositories MIDAS may use. You can change that choice at any time.</p>
                  <div className="flex flex-wrap gap-2 justify-end">
                    <a href={appInfo.installUrl} target="_blank" rel="noopener noreferrer" className="px-4 py-2 bg-white border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950">Choose repositories on GitHub</a>
                    {appInfo.authType === 'APP_INSTALLATION' && <button type="button" disabled={busy} onClick={refreshAfterAppChange} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">I have updated access</button>}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                {onPreviewWithoutGitHub ? <button type="button" onClick={onPreviewWithoutGitHub} className="text-xs font-bold text-thistle-500 underline">Preview files without GitHub</button> : <span />}
                {appInfo.connected && <button type="button" onClick={disconnect} className="text-xs font-bold text-red-700 underline">Disconnect GitHub</button>}
              </div>
            </>
          )}

          {!loading && step === 'configure' && (
            <>
              <div className="flex items-center justify-between text-[11px] text-thistle-500">
                <span>Connected{account ? ` as @${account}` : ''} · {repos.length} repositor{repos.length === 1 ? 'y' : 'ies'} available</span>
                <button type="button" onClick={() => { setNotice('Update this connection to change which repositories MIDAS can use.'); setStep('connect'); }} className="font-bold text-royal-800 underline">Change access</button>
              </div>
              <div className="relative">
                <label className="block text-[11px] font-bold uppercase text-thistle-500 mb-1" htmlFor="gh-repo">Repository</label>
                <button id="gh-repo" type="button" aria-expanded={repoOpen} aria-haspopup="listbox" onClick={() => setRepoOpen(!repoOpen)} className={`${field} text-left flex justify-between`}>
                  <span>{repo || 'Choose a repository'}</span><i className="lni lni-chevron-down" aria-hidden="true" />
                </button>
                {repoOpen && (
                  <div className="absolute z-10 mt-1 w-full bg-white border border-royal-700/10 rounded-xl shadow-lg p-2">
                    <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search repositories" className={field} aria-label="Search repositories" />
                    <ul role="listbox" className="mt-1 max-h-48 overflow-y-auto">
                      {shown.map((r) => (
                        <li key={r.fullName} role="option" aria-selected={r.fullName === repo}>
                          <button type="button" onClick={() => { setRepo(r.fullName); setRepoOpen(false); }} className="w-full text-left px-3 py-2 rounded-lg hover:bg-thistle-100 text-xs">{r.fullName}{r.private ? '  · private' : ''}</button>
                        </li>
                      ))}
                      {shown.length === 0 && <li className="px-3 py-2 text-xs text-thistle-500">No matching repositories</li>}
                    </ul>
                  </div>
                )}
              </div>
              <fieldset>
                <legend className="text-[11px] font-bold uppercase text-thistle-500 mb-1">What should MIDAS add?</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PRESETS.map((p) => (
                    <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => setPreset(p.id)} className={`text-left p-3 rounded-xl border text-xs ${preset === p.id ? 'border-royal-800 bg-thistle-100' : 'border-royal-700/10'}`}>
                      <span className="block font-bold text-royal-950">{p.title}</span><span className="text-thistle-500">{p.body}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              {preset === 'custom' && <textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Example: add a signup form to my pricing page's footer" className={field} aria-label="Describe the integration" />}
              <div className="flex justify-end"><button type="button" disabled={busy || !canAnalyze} onClick={analyze} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{busy ? 'Reading your repository…' : 'Review changes'}</button></div>
            </>
          )}

          {!loading && step === 'review' && plan && (
            <>
              <p className="text-xs text-royal-800"><b>{plan.files?.length || 0} new file(s)</b> in <b>{repo}</b>. No existing file will be changed.</p>
              <div className="space-y-2">
                {(plan.files || []).map((f: any) => (
                  <details key={f.path} className="border border-royal-700/10 rounded-xl">
                    <summary className="px-3 py-2 cursor-pointer text-xs font-bold text-royal-950">{f.path}<span className="font-normal text-thistle-500"> · {f.description}</span></summary>
                    <pre className="p-3 text-[11px] overflow-x-auto bg-thistle-50 rounded-b-xl">{f.code}</pre>
                  </details>
                ))}
              </div>
              <div className="flex justify-between gap-2">
                <button type="button" onClick={() => setStep('configure')} className="text-xs font-bold text-thistle-500">Back</button>
                <button type="button" disabled={busy} onClick={openPr} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{busy ? 'Opening…' : 'Open pull request'}</button>
              </div>
            </>
          )}

          {step === 'done' && pr && (
            <div className="text-center space-y-3 py-4">
              <p className="font-bold text-royal-950">Pull request #{pr.prNumber} is open</p>
              <p className="text-xs text-thistle-500">Review it, then merge when you're happy. MIDAS never merges for you.</p>
              <a href={pr.prUrl} target="_blank" rel="noopener noreferrer" className="inline-block px-5 py-2 btn-royal rounded-xl text-xs font-bold">View on GitHub</a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
