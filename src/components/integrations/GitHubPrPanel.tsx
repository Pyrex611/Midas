import React, { useEffect, useMemo, useState } from 'react';
import { githubAPI, townCrierAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Icons } from '../../lib/icons';
import type { IntegrationPlan, IntegrationPreset } from '../../lib/integrationTypes';
import { INTEGRATION_GOAL_IDEAS, INTEGRATION_PRESET_LABELS } from '../../lib/integrationTypes';
import { IntegrationPlanViewer } from './IntegrationPlanViewer';
import { IntegrationProgress, INTEGRATION_PLAN_STEPS, INTEGRATION_PR_STEPS } from './IntegrationProgress';
import { RepositoryTree } from './RepositoryTree';
import { PrDeploymentPanel } from './PrDeploymentPanel';

interface GitHubPrPanelProps {
  defaultPreset?: IntegrationPreset;
  defaultGoal?: string;
  gongSlug?: string;
}

const PRESET_OPTIONS: Array<{ id: IntegrationPreset; paidOnly: boolean; label: string }> = [
  { id: 'newsletter_modal', paidOnly: false, label: 'Website Signup Modal + Proxy' },
  { id: 'blog', paidOnly: true, label: 'Blog Section Only (publish from MIDAS, no signup form)' },
  { id: 'blog_with_newsletter', paidOnly: true, label: 'Full SEO /blog Section + Newsletter Capture' },
  { id: 'custom', paidOnly: true, label: 'Custom Goal / Event Instrumentation' },
];

export const GitHubPrPanel: React.FC<GitHubPrPanelProps> = ({
  defaultPreset = 'newsletter_modal',
  defaultGoal = '',
  gongSlug,
}) => {
  const { toast } = useToast();
  const [status, setStatus] = useState<any>(null);
  const [repos, setRepos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [patInput, setPatInput] = useState('');
  const [selectedRepo, setSelectedRepo] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [repoOpen, setRepoOpen] = useState(false);
  const [repoQuery, setRepoQuery] = useState('');
  const [accessOpen, setAccessOpen] = useState(false);
  const [newPat, setNewPat] = useState('');
  const [updatingAccess, setUpdatingAccess] = useState(false);
  const [refreshingRepos, setRefreshingRepos] = useState(false);

  const [preset, setPreset] = useState<IntegrationPreset>(defaultPreset);
  const [goal, setGoal] = useState(defaultGoal);
  const [gongs, setGongs] = useState<any[]>([]);
  const [selectedGongSlug, setSelectedGongSlug] = useState(gongSlug || '');
  const [planning, setPlanning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [plannedPr, setPlannedPr] = useState<IntegrationPlan | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [openingPr, setOpeningPr] = useState(false);
  const [createdPrResult, setCreatedPrResult] = useState<any>(null);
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

  const allowedPresets = useMemo<IntegrationPreset[]>(() => {
    const raw = status?.allowedIntegrationPresets;
    return Array.isArray(raw) && raw.length > 0 ? raw : ['newsletter_modal'];
  }, [status]);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await githubAPI.getStatus();
      setStatus(res.data);
      const allowed: IntegrationPreset[] = Array.isArray(res.data?.allowedIntegrationPresets) && res.data.allowedIntegrationPresets.length > 0
        ? res.data.allowedIntegrationPresets
        : ['newsletter_modal'];
      if (!allowed.includes(preset)) setPreset(allowed[0]);
      if (res.data?.connection?.selectedRepo) {
        setSelectedRepo(res.data.connection.selectedRepo);
      }
      if (res.data?.connected) {
        const repoRes = await githubAPI.listRepos().catch(() => ({ data: [] }));
        setRepos(repoRes.data || []);
        if (!res.data?.connection?.selectedRepo && repoRes.data?.[0]?.fullName) {
          setSelectedRepo(repoRes.data[0].fullName);
        }
      }
    } catch {} finally {
      setLoading(false);
    }
  };

  const filteredRepos = useMemo(() => {
    const q = repoQuery.trim().toLowerCase();
    return repos.filter((r: any) => !q || String(r.fullName || '').toLowerCase().includes(q)).slice(0, 60);
  }, [repos, repoQuery]);

  const refreshRepos = async () => {
    setRefreshingRepos(true);
    try {
      const res = await githubAPI.getStatus(true);
      setStatus(res.data);
      const repoRes = await githubAPI.listRepos();
      const nextRepos = repoRes.data || [];
      setRepos(nextRepos);
      if (selectedRepo && !nextRepos.some((r: any) => r.fullName === selectedRepo) && nextRepos[0]?.fullName) {
        setSelectedRepo(nextRepos[0].fullName);
      }
      toast.success(`Repository list refreshed — ${nextRepos.length} repositor${nextRepos.length === 1 ? 'y' : 'ies'} available`, 'Access Updated');
      setAccessOpen(false);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not refresh repositories'), 'Access Error');
    } finally {
      setRefreshingRepos(false);
    }
  };

  const replacePat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPat.trim().length < 20) return;
    setUpdatingAccess(true);
    try {
      await githubAPI.connectPat(newPat.trim());
      setNewPat('');
      toast.success('GitHub token updated with its new repository access', 'GitHub Updated');
      await loadStatus();
      setAccessOpen(false);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update GitHub token'), 'Access Error');
    } finally {
      setUpdatingAccess(false);
    }
  };

  useEffect(() => {
    townCrierAPI
      .getGongs()
      .then((res) => {
        const data = res.data;
        setGongs(Array.isArray(data) ? data : Array.isArray(data?.gongs) ? data.gongs : []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!planning && !openingPr) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [planning, openingPr]);

  useEffect(() => {
    setTree(null);
    setTreeError('');
    setTreeConfirmed(false);
    const repoName = selectedRepo.trim();
    if (!status?.connected || !/^[^/\s]+\/[^/\s]+$/.test(repoName)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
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
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [status?.connected, selectedRepo]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const installId = params.get('installation_id');
    if (installId) {
      githubAPI
        .connectInstallation(installId)
        .then(() => {
          toast.success('GitHub App installation linked!', 'Connected');
          window.history.replaceState(null, '', window.location.pathname + window.location.search.replace(/&?installation_id=[^&]+/, ''));
          loadStatus();
        })
        .catch((err) => {
          toast.error(getErrorMessage(err, 'Could not link GitHub App installation'), 'Upgrade / Error');
          loadStatus();
        });
    } else {
      loadStatus();
    }
  }, []);

  const handleConnectPat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patInput.trim()) return;
    setConnecting(true);
    try {
      await githubAPI.connectPat(patInput.trim(), selectedRepo.trim() || undefined);
      setPatInput('');
      toast.success('GitHub token verified and encrypted', 'GitHub Connected');
      await loadStatus();
    } catch (err: any) {
      if (err.response?.status === 403) {
        window.dispatchEvent(new Event('open_plan_selector'));
      }
      toast.error(getErrorMessage(err, 'Failed to connect GitHub token'), 'Connection Error');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await githubAPI.disconnect();
    setPlannedPr(null);
    setViewerOpen(false);
    setCreatedPrResult(null);
    toast.info('GitHub repository connection removed', 'Disconnected');
    await loadStatus();
  };

  const handlePlanPr = async () => {
    if (!selectedRepo.trim()) return toast.warning('Enter or select a repository (owner/repo)', 'Repo Required');
    if (!allowedPresets.includes(preset)) {
      window.dispatchEvent(new Event('open_plan_selector'));
      return toast.warning('Blog and custom GitHub integrations require the Chief or Syndicate plan.', 'Upgrade Required');
    }
    setPlanning(true);
    setPlannedPr(null);
    setViewerOpen(false);
    setCreatedPrResult(null);
    try {
      const res = await githubAPI.planPr({
        repoFullName: selectedRepo.trim(),
        preset,
        goal: goal.trim() || undefined,
        gongSlug: selectedGongSlug.trim() || gongSlug,
      });
      setPlannedPr(res.data);
      setViewerOpen(true);
      toast.success(`Generated ${res.data.files?.length || 0} integration file(s)`, 'PR Files Ready');
    } catch (err: any) {
      if (err.response?.status === 403) {
        window.dispatchEvent(new Event('open_plan_selector'));
      }
      toast.error(getErrorMessage(err, 'Could not analyze repository'), 'Error');
    } finally {
      setPlanning(false);
    }
  };

  const handleOpenPr = async () => {
    if (!plannedPr || !selectedRepo.trim()) return;
    setOpeningPr(true);
    try {
      const res = await githubAPI.openPr({
        repoFullName: selectedRepo.trim(),
        baseBranch: plannedPr.baseBranch,
        preset: plannedPr.preset || preset,
        planToken: plannedPr.planToken,
        prTitle: plannedPr.prTitle,
        prBody: plannedPr.prBody,
        files: plannedPr.files,
      });
      setCreatedPrResult(res.data);
      setViewerOpen(false);
      toast.success(`Pull Request #${res.data.prNumber} opened cleanly!`, 'PR Created');
    } catch (err: any) {
      if (err.response?.status === 403) {
        window.dispatchEvent(new Event('open_plan_selector'));
      }
      toast.error(getErrorMessage(err, 'Could not open Pull Request'), 'GitHub PR Error');
    } finally {
      setOpeningPr(false);
    }
  };

  if (loading) {
    return <div className="py-8 text-center text-xs text-thistle-500">Loading GitHub integration status...</div>;
  }

  const selectedHasUpdates = Boolean(plannedPr?.files?.some((f) => f.operation === 'update'));

  return (
    <div className="card-midas rounded-2xl p-6 space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-royal-700/10">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-black text-royal-950 tracking-tight">GitHub 1-Click PR Auto-Integration</h3>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-gold-200 text-royal-950 border border-royal-700/12">
              Newsletter on Scout · Blog &amp; Custom on Chief+
            </span>
          </div>
          <p className="text-xs text-thistle-500 mt-0.5">
            Reads only the repository files needed to plan the integration, detects existing MIDAS code, generates tests, and opens a reviewable Pull Request. You inspect the file tree, changes, checks, and preview before anything is opened.
          </p>
        </div>

        {status?.connected && (
          <button type="button" onClick={handleDisconnect} className="text-rose-600 hover:underline font-bold">
            Disconnect @{status.connection?.accountLogin || 'GitHub'}
          </button>
        )}
      </div>

      {!status?.connected ? (
        <div className="space-y-4">
          {status?.githubAppConfigured && status?.installUrl && (
            <div className="p-4 bg-royal-950 text-white rounded-2xl border border-royal-700/12 flex items-center justify-between gap-4">
              <div>
                <p className="font-bold">Option 1: Install Official MIDAS GitHub App (Recommended)</p>
                <p className="text-[11px] text-thistle-300">Grants scoped 1-hour access strictly to the repositories you select.</p>
              </div>
              <a
                href={status.installUrl}
                className="px-4 py-2 rounded-xl bg-white text-royal-950 font-black whitespace-nowrap"
              >
                Install GitHub App &rarr;
              </a>
            </div>
          )}

          <form onSubmit={handleConnectPat} className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
            <p className="font-bold text-royal-950">
              {status?.githubAppConfigured ? 'Option 2: Connect via Fine-Grained Personal Access Token' : 'Connect via Fine-Grained GitHub Personal Access Token'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                required
                value={patInput}
                onChange={(e) => setPatInput(e.target.value)}
                placeholder="github_pat_... (Contents: Read/Write + PRs: Read/Write)"
                className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono"
              />
              <input
                type="text"
                value={selectedRepo}
                onChange={(e) => setSelectedRepo(e.target.value)}
                placeholder="Optional default repo (e.g. Pyrex611/midas-web)"
                className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono"
              />
            </div>
            <button type="submit" disabled={connecting} className="px-4 py-2 btn-royal rounded-xl font-bold">
              {connecting ? 'Verifying Token...' : 'Verify & Encrypt GitHub Token'}
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label htmlFor="gh-target-repo" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target Repository</label>
            <div className="relative">
              <button
                id="gh-target-repo"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={repoOpen}
                aria-label="Target Repository"
                onClick={() => setRepoOpen((open) => !open)}
                className="w-full px-3 py-2.5 bg-thistle-50 border border-royal-700/10 rounded-xl flex items-center justify-between gap-2 text-left"
              >
                <span className="font-mono font-bold text-royal-950 truncate">{selectedRepo || 'Choose a repository'}</span>
                <i className="lni lni-chevron-down text-thistle-500" aria-hidden="true" />
              </button>
              {repoOpen && (
                <div className="absolute z-20 mt-1 w-full bg-white border border-royal-700/10 rounded-xl shadow-lg p-2 space-y-1.5">
                  <input
                    autoFocus
                    value={repoQuery}
                    onChange={(e) => setRepoQuery(e.target.value)}
                    placeholder="Search repositories"
                    aria-label="Search repositories"
                    className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs"
                  />
                  <ul role="listbox" aria-label="Repositories" className="max-h-56 overflow-y-auto divide-y divide-royal-700/5">
                    {filteredRepos.map((r: any) => (
                      <li key={r.fullName} role="option" aria-selected={r.fullName === selectedRepo}>
                        <button
                          type="button"
                          onClick={() => { setSelectedRepo(r.fullName); setRepoOpen(false); setRepoQuery(''); }}
                          className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-thistle-100 text-xs flex items-center justify-between gap-2"
                        >
                          <span className="font-mono font-bold text-royal-950 truncate">{r.fullName}</span>
                          <span className="flex items-center gap-1 shrink-0">
                            {r.private && <span className="px-1.5 py-0.5 rounded bg-thistle-100 text-royal-800 text-[9px] font-bold uppercase">private</span>}
                            <span className="text-[10px] text-thistle-500">{r.defaultBranch}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {filteredRepos.length === 0 && <li className="px-2.5 py-2 text-xs text-thistle-500">No matching repositories</li>}
                  </ul>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 mt-1.5">
              <p className="text-[10px] text-thistle-500">
                {repos.length} repositor{repos.length === 1 ? 'y' : 'ies'} available to MIDAS
                {repoQuery && filteredRepos.length !== repos.length ? ` · ${filteredRepos.length} shown` : ''}.
              </p>
              <button
                type="button"
                onClick={() => setAccessOpen((open) => !open)}
                aria-label="Add or change repository access"
                aria-expanded={accessOpen}
                title="Add or change repository access"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-royal-700/12 bg-white hover:bg-thistle-100 text-royal-800"
              >
                <Icons.Plus />
              </button>
            </div>
            {accessOpen && (
              <div className="mt-2 p-3.5 rounded-xl border border-royal-700/10 bg-thistle-50/70 space-y-3 text-xs">
                <div>
                  <p className="font-bold text-royal-950">Repository access</p>
                  <p className="text-[11px] text-thistle-500 mt-0.5">
                    {status?.authType === 'APP_INSTALLATION'
                      ? 'Control which repositories the MIDAS GitHub App can use on GitHub — all repositories, selected ones, or personal and organization repos — then refresh this list.'
                      : 'A fine-grained token allows all repositories or only the ones you pick on GitHub. After changing its access, replace the token below.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {status?.manageAccessUrl && (
                    <a href={status.manageAccessUrl} target="_blank" rel="noopener noreferrer" className="inline-flex px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950">
                      {status.authType === 'APP_INSTALLATION' ? 'Manage repositories on GitHub' : 'Manage token repositories on GitHub'} &rarr;
                    </a>
                  )}
                  {status?.githubAppConfigured && status?.installUrl && status?.authType !== 'APP_INSTALLATION' && (
                    <a href={status.installUrl} target="_blank" rel="noopener noreferrer" className="inline-flex px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950">
                      Install the GitHub App &rarr;
                    </a>
                  )}
                </div>
                {status?.authType === 'APP_INSTALLATION' ? (
                  <button type="button" onClick={refreshRepos} disabled={refreshingRepos} className="px-4 py-2 btn-royal rounded-lg font-bold disabled:opacity-50">
                    {refreshingRepos ? 'Refreshing...' : 'I have updated access — refresh repositories'}
                  </button>
                ) : (
                  <form onSubmit={replacePat} className="space-y-2">
                    <label htmlFor="gh-replace-pat" className="block text-[10px] font-bold uppercase text-thistle-500">Replace token after changing its repository access</label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        id="gh-replace-pat"
                        type="password"
                        autoComplete="off"
                        value={newPat}
                        onChange={(e) => setNewPat(e.target.value)}
                        placeholder="github_pat_..."
                        className="flex-1 min-w-[200px] px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono text-xs"
                      />
                      <button type="submit" disabled={updatingAccess || newPat.trim().length < 20} className="px-4 py-2 btn-royal rounded-lg font-bold disabled:opacity-50">
                        {updatingAccess ? 'Updating...' : 'Update token'}
                      </button>
                    </div>
                  </form>
                )}
                <button type="button" onClick={refreshRepos} disabled={refreshingRepos} className="text-[11px] font-bold text-royal-800 underline">
                  {refreshingRepos ? 'Refreshing...' : 'Refresh repository list'}
                </button>
              </div>
            )}
          </div>

          {selectedRepo.trim() && (
            <div className="p-3.5 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-royal-950">Repository tree</p>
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
                      <button type="button" onClick={() => setTreeConfirmed(true)} className="px-4 py-2 btn-royal rounded-xl font-bold">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="gh-integration-preset" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Integration Preset</label>
                  <select
                    id="gh-integration-preset"
                    value={preset}
                    onChange={(e) => setPreset(e.target.value as IntegrationPreset)}
                    className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950"
                  >
                    {PRESET_OPTIONS.map((option) => {
                      const locked = !allowedPresets.includes(option.id);
                      return (
                        <option key={option.id} value={option.id} disabled={locked}>
                          {option.label}{locked ? ' (Chief+ plan)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <p className="text-[10px] text-thistle-500 mt-1">
                    {allowedPresets.includes('custom')
                      ? 'All integration presets are available on your plan.'
                      : 'Scout includes newsletter signup. Blog and custom integrations unlock on Chief ($35/mo) or Syndicate ($99/mo).'}
                  </p>
                </div>

                <div>
                  <label htmlFor="gh-integration-channel" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target Newsletter Channel</label>
                  <select
                    id="gh-integration-channel"
                    value={selectedGongSlug}
                    onChange={(e) => setSelectedGongSlug(e.target.value)}
                    className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950"
                  >
                    <option value="">Latest channel (default)</option>
                    {gongs.map((g) => (
                      <option key={g.id} value={g.slug}>{g.name} (/{g.slug})</option>
                    ))}
                  </select>
                  <p className="text-[10px] text-thistle-500 mt-1">
                    {preset === 'blog_with_newsletter' || preset === 'blog'
                      ? 'Blog pages pull live published issues from this channel\'s MIDAS public archive.'
                      : 'Used for the signup form, publishable key, and channel theme.'}
                  </p>
                </div>
              </div>

              <input
                type="text"
                aria-label="Integration goal"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Optional details (e.g. Add /blog and comparative Mailchimp/Beehiiv refugee articles matching Royal Thistle theme)"
                className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl"
              />
              {preset === 'custom' && (
                <div>
                  <p className="text-[10px] font-bold uppercase text-thistle-500 mb-1">Likely requests — pick one to start, then edit</p>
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
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={planning || !allowedPresets.includes(preset)}
                  onClick={handlePlanPr}
                  className="px-4 py-2 btn-royal rounded-xl font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Icons.Sparkles className="text-gold-300" />
                  <span>{planning ? `Inspecting necessary files & generating tests... (${elapsed}s)` : '1. Inspect Repo & Plan Integration'}</span>
                </button>

                {plannedPr && (
                  <>
                    <button
                      type="button"
                      onClick={() => setViewerOpen(true)}
                      className="px-4 py-2 bg-white border border-royal-700/12 text-royal-950 rounded-xl font-bold hover:bg-thistle-50"
                    >
                      Review integration ({plannedPr.files?.length || 0} files)
                    </button>
                    <button
                      type="button"
                      disabled={openingPr}
                      onClick={handleOpenPr}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold"
                    >
                      {openingPr ? `Committing & Opening PR... (${elapsed}s)` : `2. Open Pull Request`}
                    </button>
                  </>
                )}
              </div>

              {planning && (
                <IntegrationProgress
                  title="Building your integration plan"
                  steps={INTEGRATION_PLAN_STEPS}
                  elapsed={elapsed}
                  subtitle="Blog plans usually take 30–120 seconds. Nothing changes in your repository until you approve the plan and open the PR."
                />
              )}

              {openingPr && (
                <IntegrationProgress
                  title="Opening the pull request"
                  steps={INTEGRATION_PR_STEPS}
                  elapsed={elapsed}
                  subtitle="Committing the reviewed files and opening a pull request for your review."
                />
              )}

              {plannedPr && (
                <div className="p-3.5 rounded-xl border border-royal-700/10 bg-thistle-50/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-bold text-royal-950">
                      {plannedPr.files?.length || 0} file(s) planned for {selectedRepo}
                      {selectedHasUpdates ? ' · includes authorized updates to existing files' : ' · new files only'}
                    </p>
                    <p className="text-[11px] text-thistle-500">
                      {plannedPr.framework} · test runner: {plannedPr.repoContext?.testRunner || 'not detected'} · review changes before opening the PR.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewerOpen(true)}
                    className="px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950"
                  >
                    Open viewer
                  </button>
                </div>
              )}

              {createdPrResult?.prUrl && (
                <PrDeploymentPanel
                  repo={selectedRepo}
                  prNumber={createdPrResult.prNumber}
                  prUrl={createdPrResult.prUrl}
                  branchName={createdPrResult.branchName}
                  files={plannedPr?.files?.map((file) => file.path) || []}
                  channelSlug={selectedGongSlug || gongSlug}
                />
              )}
            </>
          )}
        </div>
      )}

      {viewerOpen && plannedPr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-royal-950/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="integration-viewer-title"
          onMouseDown={(e) => e.target === e.currentTarget && setViewerOpen(false)}
        >
          <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto bg-white rounded-[24px] border border-royal-700/12 shadow-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 id="integration-viewer-title" className="sr-only">Integration plan viewer</h2>
              <button
                type="button"
                onClick={() => setViewerOpen(false)}
                aria-label="Close integration viewer"
                className="ml-auto p-2 rounded-lg text-thistle-500 hover:text-royal-950 hover:bg-thistle-100"
              >
                <Icons.Close />
              </button>
            </div>
            <IntegrationPlanViewer plan={plannedPr} repoFullName={selectedRepo} />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-royal-700/10">
              <p className="text-[11px] text-thistle-500">
                {plannedPr.planToken
                  ? 'This plan is signed to the repository, branch, preset, and exact reviewed code. If the repo changes, re-run the plan.'
                  : 'Review the files before opening the pull request.'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setViewerOpen(false)}
                  className="px-4 py-2 rounded-xl border border-royal-700/12 font-bold text-royal-950 hover:bg-thistle-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={openingPr}
                  onClick={handleOpenPr}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold disabled:opacity-50"
                >
                  {openingPr ? 'Committing & Opening PR...' : `Open Pull Request (${plannedPr.files?.length || 0} files)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
