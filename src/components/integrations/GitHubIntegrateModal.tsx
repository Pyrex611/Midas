import React, { useEffect, useMemo, useRef, useState } from 'react';
import { githubAPI, townCrierAPI, getErrorMessage } from '../../services/api';
import type { IntegrationPlan, IntegrationPreset } from '../../lib/integrationTypes';
import { INTEGRATION_GOAL_IDEAS } from '../../lib/integrationTypes';
import { describePlanChanges } from '../../lib/integrationDiff';
import { Icons } from '../../lib/icons';
import { IntegrationPlanViewer } from './IntegrationPlanViewer';
import { IntegrationDiffReview } from './IntegrationDiffReview';
import { RepositoryTree } from './RepositoryTree';
import { PrDeploymentPanel } from './PrDeploymentPanel';

type Step = 'connect' | 'configure' | 'review' | 'done';
type Phase = 'idle' | 'planning' | 'pushing';

const PRESETS: Array<{ id: IntegrationPreset; title: string; body: string; paidOnly: boolean }> = [
  { id: 'newsletter_modal', title: 'Newsletter signup', body: 'A signup form and the API route that keeps your key private.', paidOnly: false },
  { id: 'blog', title: 'Blog only', body: 'Blog pages that publish from MIDAS — no signup form needed.', paidOnly: true },
  { id: 'blog_with_newsletter', title: 'Blog with signup', body: 'Blog pages that publish from MIDAS, plus the signup form.', paidOnly: true },
  { id: 'custom', title: 'Something else', body: 'Describe a MIDAS integration in your own words.', paidOnly: true },
];

const PHASE_STEPS: Record<Exclude<Phase, 'idle'>, Array<{ label: string; fromSeconds: number }>> = {
  planning: [
    { label: 'Reading the repository tree and needed files', fromSeconds: 0 },
    { label: 'Planning the integration files', fromSeconds: 8 },
    { label: 'Writing each file', fromSeconds: 20 },
    { label: 'Checking paths, tests and tokens', fromSeconds: 45 },
  ],
  pushing: [
    { label: 'Verifying the signed plan', fromSeconds: 0 },
    { label: 'Preparing the branch and files', fromSeconds: 3 },
    { label: 'Committing the files', fromSeconds: 8 },
    { label: 'Opening the pull request', fromSeconds: 16 },
  ],
};

const GitHubMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={className || 'fill-current'}>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

const PhaseSteps: React.FC<{ phase: Exclude<Phase, 'idle'>; elapsed: number; detail?: string }> = ({ phase, elapsed, detail }) => {
  const steps = PHASE_STEPS[phase];
  let active = 0;
  steps.forEach((step, index) => {
    if (elapsed >= step.fromSeconds) active = index;
  });
  const heading =
    phase === 'planning'
      ? detail || 'Editing files'
      : detail
      ? `Pushing: ${detail}`
      : 'Pushing your changes';
  return (
    <div className="py-8 flex flex-col items-center gap-4 text-center text-xs">
      <div className="relative w-24 h-24 flex items-center justify-center" aria-hidden="true">
        <span className="absolute inset-0 rounded-full bg-royal-700/15 animate-ping" />
        <span className="relative flex w-20 h-20 items-center justify-center rounded-full bg-royal-950 text-white animate-pulse shadow-lg">
          <GitHubMark className="w-11 h-11 fill-current" />
        </span>
      </div>
      <div>
        <p className="text-sm font-black text-royal-950">{phase === 'planning' ? 'Working on your repository' : 'Pushing your changes'}</p>
        <p className="text-xs text-thistle-500 mt-1">
          {phase === 'planning'
            ? 'Reading the repository tree, planning files and writing each file. This can take 30–120 seconds.'
            : 'Committing the reviewed files and opening a pull request for review.'}
        </p>
        {phase === 'planning' && detail && (
          <p className="text-[11px] font-bold text-royal-900 mt-1">{heading}</p>
        )}
      </div>
      <ol className="space-y-1.5 text-left inline-block">
        {steps.map((step, index) => {
          const done = index < active;
          const current = index === active;
          return (
            <li key={step.label} className="flex items-center gap-2">
              {done ? (
                <Icons.CheckCircle className="text-emerald-600" />
              ) : current ? (
                <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border-2 border-royal-700 border-t-transparent animate-spin" />
              ) : (
                <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border border-royal-700/25" />
              )}
              <span className={current ? 'font-bold text-royal-950' : 'text-thistle-500'}>{step.label}</span>
            </li>
          );
        })}
      </ol>
      <span className="font-mono text-[11px] text-thistle-500">{elapsed}s</span>
    </div>
  );
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onPreviewWithoutGitHub?: () => void;
}

export const GitHubIntegrateModal: React.FC<Props> = ({ isOpen, onClose, onPreviewWithoutGitHub }) => {
  const [step, setStep] = useState<Step>('connect');
  const [phase, setPhase] = useState<Phase>('idle');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [token, setToken] = useState('');
  const [repos, setRepos] = useState<Array<{ fullName: string; private: boolean; defaultBranch?: string }>>([]);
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
  const [showFullViewer, setShowFullViewer] = useState(false);
  const [account, setAccount] = useState('');
  const [notice, setNotice] = useState('');
  const [progressLabel, setProgressLabel] = useState('');
  const [appInfo, setAppInfo] = useState<{ installUrl?: string | null; manageAccessUrl?: string | null; authType?: string | null; connected?: boolean }>({});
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
  const popupTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    if (phase === 'idle') {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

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
    setError('');
    setPlan(null);
    setPr(null);
    setShowFullViewer(false);
    setPhase('idle');
    setLoading(true);
    setNotice('');
    setAccount('');
    githubAPI
      .getStatus(true)
      .then(async (res) => {
        const allowed: IntegrationPreset[] =
          Array.isArray(res.data?.allowedIntegrationPresets) && res.data.allowedIntegrationPresets.length > 0
            ? res.data.allowedIntegrationPresets
            : ['newsletter_modal'];
        setAllowedPresets(allowed);
        setPreset((current) => (allowed.includes(current) ? current : allowed[0]));
        setAppInfo({
          installUrl: res.data?.githubAppConfigured ? res.data?.installUrl : null,
          manageAccessUrl: res.data?.manageAccessUrl || null,
          authType: res.data?.authType,
          connected: !!res.data?.connected,
        });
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase === 'idle') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const stopPopupWatch = () => {
    if (popupTimerRef.current) {
      clearInterval(popupTimerRef.current);
      popupTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) stopPopupWatch();
    return () => stopPopupWatch();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'midas:github-connected') {
        stopPopupWatch();
        void refreshAfterAppChange();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isOpen]);

  const shown = useMemo(
    () => repos.filter((r) => r.fullName.toLowerCase().includes(query.toLowerCase())).slice(0, 30),
    [repos, query]
  );

  if (!isOpen) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err: any) {
      if (err?.response?.status === 403) window.dispatchEvent(new Event('open_plan_selector'));
      setError(getErrorMessage(err, 'Something went wrong. Nothing was changed in your repository.'));
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      await githubAPI.connectPat(token.trim());
      setToken('');
      await loadRepos();
      setStep('configure');
    });

  const refreshAfterAppChange = () =>
    run(async () => {
      const res = await githubAPI.getStatus();
      const connected = !!res.data?.connected;
      setAppInfo((info) => ({
        ...info,
        connected,
        authType: res.data?.authType || info.authType,
        manageAccessUrl: res.data?.manageAccessUrl || info.manageAccessUrl,
      }));
      if (!connected) {
        setNotice('Still waiting for GitHub. Select repositories in the GitHub window, then close it.');
        return;
      }
      setAccount(res.data?.connection?.accountLogin || '');
      if (res.data?.connection?.selectedRepo) setRepo(res.data.connection.selectedRepo);
      await loadRepos();
      setNotice('');
      setStep('configure');
    });

  const openAppAccess = () => {
    const url = appInfo.authType === 'APP_INSTALLATION' && appInfo.manageAccessUrl ? appInfo.manageAccessUrl : appInfo.installUrl;
    if (!url) return;
    setError('');
    stopPopupWatch();
    const width = 1024;
    const height = 760;
    const left = Math.round(window.screenX + Math.max(0, (window.outerWidth - width) / 2));
    const top = Math.round(window.screenY + Math.max(0, (window.outerHeight - height) / 2));
    const popup = window.open(url, 'midas-github-access', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
    if (!popup) {
      window.location.assign(url);
      return;
    }
    popupTimerRef.current = setInterval(() => {
      if (!popup.closed) return;
      stopPopupWatch();
      void refreshAfterAppChange();
    }, 700);
  };

  const handleChangeAccess = () => {
    if (appInfo.authType === 'APP_INSTALLATION' && appInfo.installUrl) {
      setNotice('Choose repositories in the GitHub window, then close it. MIDAS refreshes access automatically.');
      openAppAccess();
      return;
    }
    setNotice('');
    setStep('connect');
  };

  const disconnect = () =>
    run(async () => {
      await githubAPI.disconnect();
      setAppInfo((a) => ({ ...a, connected: false }));
      setRepos([]);
      setRepo('');
      setNotice('GitHub disconnected. Connect again to continue.');
    });

  const analyze = async () => {
    setError('');
    setPhase('planning');
    setProgressLabel('');
    try {
      const res = await githubAPI.planPr(
        {
          repoFullName: repo,
          preset,
          goal: goal.trim() || undefined,
          gongSlug: gongSlug.trim() || undefined,
        },
        {
          onProgress: (job) => {
            const stage = job?.result?.progress?.stage;
            if (stage) setProgressLabel(String(stage));
            else if (job?.status === 'QUEUED') setProgressLabel('Continuing in background — checking progress…');
          },
        }
      );
      setPlan(res.data);
      setShowFullViewer(false);
      setStep('review');
    } catch (err: any) {
      if (err?.response?.status === 403) window.dispatchEvent(new Event('open_plan_selector'));
      setError(getErrorMessage(err, 'Something went wrong. Nothing was changed in your repository.'));
    } finally {
      setPhase('idle');
      setProgressLabel('');
    }
  };

  const openPr = async () => {
    if (!plan) return;
    setError('');
    setPhase('pushing');
    try {
      const res = await githubAPI.openPr(
        {
          repoFullName: repo,
          baseBranch: plan.baseBranch,
          preset: plan.preset || preset,
          planToken: plan.planToken,
          prTitle: plan.prTitle,
          prBody: plan.prBody,
          files: plan.files,
        },
        { onProgress: (job) => job?.status === 'QUEUED' && setProgressLabel('Continuing in background — checking progress…') }
      );
      setPr(res.data);
      setStep('done');
    } catch (err: any) {
      if (err?.response?.status === 403) window.dispatchEvent(new Event('open_plan_selector'));
      setError(getErrorMessage(err, 'Could not push the changes. Nothing was changed in your repository.'));
    } finally {
      setPhase('idle');
      setProgressLabel('');
    }
  };

  const field = 'w-full px-3.5 py-2.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm text-royal-950';
  const busyAny = busy || phase !== 'idle';
  const canAnalyze = repo && allowedPresets.includes(preset) && (preset !== 'custom' || goal.trim().length > 9);
  const hasPaidLock = allowedPresets.includes('newsletter_modal') && !allowedPresets.includes('custom');
  const changeSummary = plan ? describePlanChanges(plan.files) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-royal-950/60"
      onMouseDown={(e) => e.target === e.currentTarget && phase === 'idle' && onClose()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gh-title"
        className={`w-full ${step === 'review' || phase !== 'idle' ? 'max-w-3xl' : 'max-w-xl'} max-h-[92vh] overflow-y-auto bg-white rounded-2xl shadow-2xl outline-none`}
      >
        <div className="flex items-start justify-between p-5 border-b border-royal-700/10">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex w-9 h-9 items-center justify-center rounded-xl bg-royal-950 text-white shrink-0" aria-hidden="true">
              <GitHubMark className="w-5 h-5 fill-current" />
            </span>
            <div>
              <h2 id="gh-title" className="text-base font-black text-royal-950">Add MIDAS to your repository</h2>
              <p className="text-xs text-thistle-500 mt-0.5">
                We read only the files needed for the plan, show you the exact diff, and push to a pull request only when you confirm.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={phase !== 'idle'}
            aria-label="Close"
            className="p-1.5 text-thistle-500 hover:text-royal-950 disabled:opacity-40"
          >
            <i className="lni lni-close" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          {error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-800 text-xs">{error}</div>}

          {notice && <div role="status" className="p-3 rounded-xl bg-amber-50 text-amber-900 text-xs">{notice}</div>}

          {phase !== 'idle' ? (
            <PhaseSteps phase={phase} elapsed={elapsed} detail={phase === 'pushing' ? progressLabel || changeSummary : progressLabel || undefined} />
          ) : (
            <>
              {loading ? <p className="py-8 text-center text-xs text-thistle-500">Checking your GitHub connection…</p> : null}

              {!loading && step === 'connect' && (
                <>
                  <p className="text-xs text-thistle-500">Choose how MIDAS accesses your repositories.</p>

                  {appInfo.installUrl && (
                    <div className="p-3.5 border border-royal-700/10 rounded-xl space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-royal-950">GitHub App</p>
                        <span className="text-[9px] font-black uppercase tracking-wide text-royal-700 bg-thistle-100 border border-royal-700/10 rounded-md px-1.5 py-0.5">
                          Recommended
                        </span>
                      </div>
                      <p className="text-[11px] text-royal-800">
                        Select the repositories MIDAS can use on GitHub. No token to create, copy or renew, and you can change access whenever you want.
                      </p>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyAny}
                          onClick={openAppAccess}
                          className="px-4 py-2 btn-royal rounded-xl text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
                        >
                          <GitHubMark className="w-4 h-4 fill-current" />
                          {appInfo.authType === 'APP_INSTALLATION' ? 'Update access' : 'Select access'}
                        </button>
                      </div>
                      <p className="text-[10px] text-thistle-500 text-right">
                        Opens GitHub in a small window. MIDAS refreshes automatically when you close it.
                      </p>
                    </div>
                  )}

                  <div className="p-3.5 border border-royal-700/10 rounded-xl space-y-2">
                    <p className="text-xs font-bold text-royal-950">Personal access token</p>
                    <p className="text-[11px] text-royal-800">
                      Prefer a token instead? Create a fine-grained token on GitHub. Under <b>Repository access</b> pick <b>All repositories</b> or only the ones
                      you want, and set <b>Contents</b> and <b>Pull requests</b> to read and write. Pasting a new token replaces the old one.
                    </p>
                    <input
                      type="password"
                      autoComplete="off"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="github_pat_…"
                      className={field}
                      aria-label="GitHub token"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={busyAny || token.trim().length < 20}
                        onClick={connect}
                        className="px-5 py-2 bg-white border border-royal-700/15 rounded-xl text-xs font-bold text-royal-950 disabled:opacity-50"
                      >
                        {busy ? 'Connecting…' : 'Save token'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {onPreviewWithoutGitHub ? (
                      <button type="button" onClick={onPreviewWithoutGitHub} className="text-xs font-bold text-thistle-500 underline">
                        Preview files without GitHub
                      </button>
                    ) : (
                      <span />
                    )}
                    {appInfo.connected && (
                      <button type="button" onClick={disconnect} className="text-xs font-bold text-red-700 underline">
                        Disconnect GitHub
                      </button>
                    )}
                  </div>
                </>
              )}

              {!loading && step === 'configure' && (
                <>
                  <div className="flex items-center justify-between text-[11px] text-thistle-500">
                    <span>
                      Connected{account ? ` as @${account}` : ''} · {repos.length} repositor{repos.length === 1 ? 'y' : 'ies'} available
                    </span>
                    <button
                      type="button"
                      onClick={handleChangeAccess}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-royal-700/15 bg-white hover:bg-thistle-50 font-bold text-royal-900"
                    >
                      <GitHubMark className="w-3.5 h-3.5 fill-current" />
                      Change access
                    </button>
                  </div>
                  <div className="relative">
                    <label className="block text-[11px] font-bold uppercase text-thistle-500 mb-1" htmlFor="gh-repo">
                      Repository
                    </label>
                    <button
                      id="gh-repo"
                      type="button"
                      aria-expanded={repoOpen}
                      aria-haspopup="listbox"
                      onClick={() => setRepoOpen(!repoOpen)}
                      className={`${field} text-left flex justify-between`}
                    >
                      <span>{repo || 'Choose a repository'}</span>
                      <i className="lni lni-chevron-down" aria-hidden="true" />
                    </button>
                    {repoOpen && (
                      <div className="absolute z-10 mt-1 w-full bg-white border border-royal-700/10 rounded-xl shadow-lg p-2">
                        <input
                          autoFocus
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder="Search repositories"
                          className={field}
                          aria-label="Search repositories"
                        />
                        <ul role="listbox" className="mt-1 max-h-48 overflow-y-auto">
                          {shown.map((r) => (
                            <li key={r.fullName} role="option" aria-selected={r.fullName === repo}>
                              <button
                                type="button"
                                onClick={() => {
                                  setRepo(r.fullName);
                                  setRepoOpen(false);
                                }}
                                className="w-full text-left px-3 py-2 rounded-lg hover:bg-thistle-100 text-xs"
                              >
                                {r.fullName}
                                {r.private ? '  · private' : ''}
                              </button>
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
                              Showing the first {tree.entries.length} of {tree.totalFiles} files
                              {tree.truncated ? ' (GitHub truncated the tree)' : ''}.
                            </p>
                          )}
                          {treeConfirmed ? (
                            <p className="text-[11px] font-bold text-emerald-700">
                              Repository confirmed. Choose what MIDAS should add below.
                            </p>
                          ) : (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] text-thistle-500">
                                Check this is the repository MIDAS should read before choosing what to add.
                              </p>
                              <button
                                type="button"
                                onClick={() => setTreeConfirmed(true)}
                                className="px-4 py-2 btn-royal rounded-xl text-xs font-bold"
                              >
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
                        <div className="grid gap-2 sm:grid-cols-2">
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
                                  preset === p.id ? 'border-royal-800 bg-thistle-100' : 'border-royal-700/10 hover:bg-thistle-50'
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
                            <button
                              type="button"
                              onClick={() => window.dispatchEvent(new Event('open_plan_selector'))}
                              className="font-bold text-royal-800 underline"
                            >
                              Compare plans
                            </button>
                          </p>
                        )}
                      </fieldset>
                      {preset === 'custom' && (
                        <>
                          <textarea
                            rows={3}
                            value={goal}
                            onChange={(e) => setGoal(e.target.value)}
                            placeholder="Example: add a signup form to my pricing page's footer"
                            className={field}
                            aria-label="Describe the integration"
                          />
                          <div>
                            <p className="text-[11px] font-bold uppercase text-thistle-500 mb-1">
                              Likely requests — pick one to start, then edit
                            </p>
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
                        <label className="block text-[11px] font-bold uppercase text-thistle-500 mb-1" htmlFor="gh-channel">
                          Target newsletter channel
                        </label>
                        <select id="gh-channel" value={gongSlug} onChange={(e) => setGongSlug(e.target.value)} className={field}>
                          <option value="">Latest channel (default)</option>
                          {gongs.map((g) => (
                            <option key={g.id} value={g.slug}>
                              {g.name} (/{g.slug})
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-thistle-500 mt-1">
                          {preset === 'blog_with_newsletter' || preset === 'blog'
                            ? "Blog pages will read live published issues from this channel's MIDAS public archive."
                            : 'Used for the signup form, publishable key, and channel theme.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={busyAny || !canAnalyze}
                          onClick={analyze}
                          className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50 ml-auto"
                        >
                          Review changes
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              {!loading && step === 'review' && plan && (
                <>
                  {showFullViewer ? (
                    <>
                      <IntegrationPlanViewer plan={plan} repoFullName={repo} />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-royal-700/10">
                        <button
                          type="button"
                          onClick={() => setShowFullViewer(false)}
                          className="text-xs font-bold text-thistle-500"
                        >
                          Back to diff
                        </button>
                        <button
                          type="button"
                          disabled={busyAny}
                          onClick={openPr}
                          className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50"
                        >
                          Confirm and Push ({plan.files?.length || 0} files)
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-black text-royal-950">Review changes for {repo}</h3>
                      </div>
                      <IntegrationDiffReview plan={plan} />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-royal-700/10">
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" onClick={() => setStep('configure')} className="text-xs font-bold text-thistle-500">
                            Back
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowFullViewer(true)}
                            className="text-xs font-bold text-royal-800 underline"
                          >
                            Open full viewer &amp; preview
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busyAny}
                          onClick={openPr}
                          className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50"
                        >
                          Confirm and Push ({plan.files?.length || 0} files)
                        </button>
                      </div>
                    </>
                  )}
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
                    <button type="button" onClick={onClose} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold">
                      Done
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
