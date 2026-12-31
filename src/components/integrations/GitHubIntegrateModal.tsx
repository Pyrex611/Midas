import React, { useEffect, useMemo, useRef, useState } from 'react';
import { githubAPI, townCrierAPI, getErrorMessage } from '../../services/api';
import type { IntegrationPlan, IntegrationPreset } from '../../lib/integrationTypes';
import { INTEGRATION_GOAL_IDEAS } from '../../lib/integrationTypes';
import { IntegrationPlanViewer } from './IntegrationPlanViewer';
import { IntegrationProgress, INTEGRATION_PLAN_STEPS, INTEGRATION_PR_STEPS } from './IntegrationProgress';
import { RepositoryTree } from './RepositoryTree';
import { PrDeploymentPanel } from './PrDeploymentPanel';

type Step = 'connect' | 'configure' | 'review' | 'done';

const PRESETS: Array<{ id: IntegrationPreset; title: string; body: string; paidOnly: boolean }> = [
  { id: 'newsletter_modal', title: 'Newsletter signup', body: 'A signup form and the API route that keeps your key private.', paidOnly: false },
  { id: 'blog', title: 'Blog only', body: 'Blog pages that publish from MIDAS — no signup form needed.', paidOnly: true },
  { id: 'blog_with_newsletter', title: 'Blog with signup', body: 'Blog pages that publish from MIDAS, plus the signup form.', paidOnly: true },
  { id: 'custom', title: 'Something else', body: 'Describe a MIDAS integration in your own words.', paidOnly: true },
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
  const [preset, setPreset] = useState<IntegrationPreset>('newsletter_modal');
  const [allowedPresets, setAllowedPresets] = useState<IntegrationPreset[]>(['newsletter_modal']);
  const [goal, setGoal] = useState('');
  const [gongs, setGongs] = useState<any[]>([]);
  const [gongSlug, setGongSlug] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [plan, setPlan] = useState<IntegrationPlan | null>(null);
  const [account, setAccount] = useState('');
  const [notice, setNotice] = useState('');
  const [appInfo, setAppInfo] = useState<{ installUrl?: string | null; authType?: string | null; connected?: boolean }>({});
  const [pr, setPr] = useState<any>(null);
  const [tree, setTree] = useState<{
    repoFullName: string;
    defaultBranch: string;
    totalFiles: number;
    truncated: boolean;
    entries: Array<{ path: string; size: number | null }>;
  } | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState('');
  const [treeConfirmed, setTreeConfirmed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const loadRepos = async () => {
    const res = await githubAPI.listRepos();
    setRepos(res.data || []);
  };

  useEffect(() => {
    if (!isOpen) return;
    townCrierAPI
      .getGongs()
      .then((res) => {
        const data = res.data;
        setGongs(Array.isArray(data) ? data : Array.isArray(data?.gongs) ? data.gongs : []);
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    setTree(null);
    setTreeError('');
    setTreeConfirmed(false);
    const repoName = repo.trim();
    if (!isOpen || step !== 'configure' || !/^[^/\s]+\/[^/\s]+$/.test(repoName)) return;
    let cancelled = false;
    setTreeLoading(true);
    githubAPI
      .repoTree(repoName)
      .then((res) => {
        if (!cancelled) setTree(res.data);
      })
      .catch((err) => {
        if (!cancelled) setTreeError(getErrorMessage(err, 'Could not read the repository tree'));
      })
      .finally(() => {
        if (!cancelled) setTreeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, step, repo]);

  useEffect(() => {
    if (!isOpen) return;
    setError(''); setPlan(null); setPr(null); setLoading(true);
    setNotice(''); setAccount('');
    githubAPI.getStatus(true)
      .then(async (res) => {
        const allowed: IntegrationPreset[] = Array.isArray(res.data?.allowedIntegrationPresets) && res.data.allowedIntegrationPresets.length > 0
          ? res.data.allowedIntegrationPresets
          : ['newsletter_modal'];
        setAllowedPresets(allowed);
        setPreset((current) => (allowed.includes(current) ? current : allowed[0]));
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
    const res = await githubAPI.planPr({
      repoFullName: repo,
      preset,
      goal: goal.trim() || undefined,
      gongSlug: gongSlug.trim() || undefined,
    });
    setPlan(res.data);
    setStep('review');
  });

  const openPr = () => run(async () => {
    if (!plan) return;
    const res = await githubAPI.openPr({
      repoFullName: repo,
      baseBranch: plan.baseBranch,
      preset: plan.preset || preset,
      planToken: plan.planToken,
      prTitle: plan.prTitle,
      prBody: plan.prBody,
      files: plan.files,
    });
    setPr(res.data);
    setStep('done');
  });

  const field = 'w-full px-3.5 py-2.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm text-royal-950';
  const canAnalyze = repo && allowedPresets.includes(preset) && (preset !== 'custom' || goal.trim().length > 9);
  const hasPaidLock = allowedPresets.includes('newsletter_modal') && !allowedPresets.includes('custom');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-royal-950/60" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="gh-title" className={`w-full ${step === 'review' ? 'max-w-5xl' : 'max-w-xl'} max-h-[92vh] overflow-y-auto bg-white rounded-2xl shadow-2xl outline-none`}>
        <div className="flex items-start justify-between p-5 border-b border-royal-700/10">
          <div>
            <h2 id="gh-title" className="text-base font-black text-royal-950">Add MIDAS to your repository</h2>
            <p className="text-xs text-thistle-500 mt-1">We inspect only the repository files needed for the plan, detect existing MIDAS code, and open a pull request. Existing files change only when the reviewed plan says so.</p>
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

              {repo.trim() && (
                <div className="p-3.5 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-royal-950">Repository tree</p>
                    {tree && (
                      <span className="text-[11px] text-thistle-500">
                        {tree.totalFiles} file{tree.totalFiles === 1 ? '' : 's'} on {tree.defaultBranch}
                      </span>
                    )}
                  </div>
                  {treeLoading && <p className="text-[11px] text-thistle-500">Reading the repository tree...</p>}
                  {treeError && <p role="alert" className="text-[11px] text-rose-700">{treeError}</p>}
                  {tree && (
                    <>
                      <RepositoryTree entries={tree.entries} />
                      {tree.totalFiles > tree.entries.length && (
                        <p className="text-[10px] text-thistle-500">
                          Showing the first {tree.entries.length} of {tree.totalFiles} files{tree.truncated ? ' (GitHub truncated the tree)' : ''}.
                        </p>
                      )}
                      {treeConfirmed ? (
                        <p className="text-[11px] font-bold text-emerald-700">Repository confirmed. Choose what MIDAS should add below.</p>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-thistle-500">Check this is the repository MIDAS should read before choosing what to add.</p>
                          <button type="button" onClick={() => setTreeConfirmed(true)} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold">
                            Confirm repository
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {treeConfirmed && (
                <>
              <fieldset>
                <legend className="text-[11px] font-bold uppercase text-thistle-500 mb-1">What should MIDAS add?</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PRESETS.map((p) => {
                    const locked = !allowedPresets.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={locked}
                        aria-pressed={preset === p.id}
                        aria-disabled={locked}
                        onClick={() => !locked && setPreset(p.id)}
                        className={`text-left p-3 rounded-xl border text-xs transition-colors ${
                          preset === p.id
                            ? 'border-royal-800 bg-thistle-100'
                            : 'border-royal-700/10 hover:bg-thistle-50'
                        } ${locked ? 'opacity-55 cursor-not-allowed' : ''}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="font-bold text-royal-950">{p.title}</span>
                          {locked && <span className="text-[9px] font-black uppercase text-thistle-500">Chief+</span>}
                        </span>
                        <span className="text-thistle-500">{locked ? 'Unlocks on Chief ($35/mo) or Syndicate ($99/mo).' : p.body}</span>
                      </button>
                    );
                  })}
                </div>
                {hasPaidLock && (
                  <p className="text-[11px] text-thistle-500 mt-2">
                    Scout includes the newsletter signup integration. Blog and custom integrations unlock on paid plans.{' '}
                    <button type="button" onClick={() => window.dispatchEvent(new Event('open_plan_selector'))} className="font-bold text-royal-800 underline">Compare plans</button>
                  </p>
                )}
              </fieldset>
              {preset === 'custom' && (
                <>
                  <textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Example: add a signup form to my pricing page's footer" className={field} aria-label="Describe the integration" />
                  <div>
                    <p className="text-[11px] font-bold uppercase text-thistle-500 mb-1">Likely requests — pick one to start, then edit</p>
                    <div className="flex flex-wrap gap-1.5">
                      {INTEGRATION_GOAL_IDEAS.map((idea) => (
                        <button
                          key={idea}
                          type="button"
                          onClick={() => setGoal(idea)}
                          className="px-2.5 py-1 rounded-lg border border-royal-700/10 bg-thistle-50 text-[10px] font-bold text-royal-800 hover:bg-thistle-100"
                        >
                          {idea}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <div>
                <label className="block text-[11px] font-bold uppercase text-thistle-500 mb-1" htmlFor="gh-channel">Target newsletter channel</label>
                <select id="gh-channel" value={gongSlug} onChange={(e) => setGongSlug(e.target.value)} className={field}>
                  <option value="">Latest channel (default)</option>
                  {gongs.map((g) => (
                    <option key={g.id} value={g.slug}>{g.name} (/{g.slug})</option>
                  ))}
                </select>
                <p className="text-[11px] text-thistle-500 mt-1">
                  {preset === 'blog_with_newsletter' || preset === 'blog'
                    ? 'Blog pages will read live published issues from this channel\'s MIDAS public archive.'
                    : 'Used for the signup form, publishable key, and channel theme.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" disabled={busy || !canAnalyze} onClick={analyze} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50 ml-auto">{busy ? `Reading necessary files & planning… (${elapsed}s)` : 'Review changes'}</button>
              </div>
              {busy && (
                <IntegrationProgress
                  title="Building your integration plan"
                  steps={INTEGRATION_PLAN_STEPS}
                  elapsed={elapsed}
                  subtitle="Blog plans usually take 30–120 seconds; keep this tab open."
                />
              )}
                </>
              )}
            </>
          )}

          {!loading && step === 'review' && plan && (
            <>
              <IntegrationPlanViewer plan={plan} repoFullName={repo} />
              {busy && (
                <IntegrationProgress
                  title="Opening the pull request"
                  steps={INTEGRATION_PR_STEPS}
                  elapsed={elapsed}
                  subtitle="Committing the reviewed files and opening a pull request for your review."
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-royal-700/10">
                <button type="button" onClick={() => setStep('configure')} className="text-xs font-bold text-thistle-500">Back</button>
                <button type="button" disabled={busy} onClick={openPr} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{busy ? `Opening… (${elapsed}s)` : `Open pull request (${plan.files?.length || 0} files)`}</button>
              </div>
            </>
          )}

          {step === 'done' && pr && (
            <div className="space-y-3 py-2">
              <PrDeploymentPanel
                repo={repo}
                prNumber={pr.prNumber}
                prUrl={pr.prUrl}
                branchName={pr.branchName}
                files={plan?.files?.map((file) => file.path) || []}
                channelSlug={gongSlug}
              />
              <div className="text-center">
                <button type="button" onClick={onClose} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold">Done</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
