import React, { useEffect, useState } from 'react';
import { githubAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Icons } from '../../lib/icons';

interface GitHubPrPanelProps {
  defaultPreset?: 'newsletter_modal' | 'blog_with_newsletter' | 'custom';
  defaultGoal?: string;
  gongSlug?: string;
}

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

  const [preset, setPreset] = useState<'newsletter_modal' | 'blog_with_newsletter' | 'custom'>(defaultPreset);
  const [goal, setGoal] = useState(defaultGoal);
  const [planning, setPlanning] = useState(false);
  const [plannedPr, setPlannedPr] = useState<any>(null);
  const [openingPr, setOpeningPr] = useState(false);
  const [createdPrResult, setCreatedPrResult] = useState<any>(null);

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await githubAPI.getStatus();
      setStatus(res.data);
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
    setCreatedPrResult(null);
    toast.info('GitHub repository connection removed', 'Disconnected');
    await loadStatus();
  };

  const handlePlanPr = async () => {
    if (!selectedRepo.trim()) return toast.warning('Enter or select a repository (owner/repo)', 'Repo Required');
    setPlanning(true);
    setPlannedPr(null);
    setCreatedPrResult(null);
    try {
      const res = await githubAPI.planPr({
        repoFullName: selectedRepo.trim(),
        preset,
        goal: goal.trim() || undefined,
        gongSlug,
      });
      setPlannedPr(res.data);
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
        prTitle: plannedPr.prTitle,
        prBody: plannedPr.prBody,
        files: plannedPr.files,
      });
      setCreatedPrResult(res.data);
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

  return (
    <div className="card-midas rounded-2xl p-6 space-y-5 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-royal-700/10">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-black text-royal-950 tracking-tight">GitHub 1-Click PR Auto-Integration</h3>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-gold-200 text-royal-950 border border-royal-700/12">
              Chief &amp; Syndicate
            </span>
          </div>
          <p className="text-xs text-thistle-500 mt-0.5">
            Automatically inspect your repo via Gemini and open a reviewable Pull Request with Shadow-DOM modals, Next.js proxies, or a full `/blog` archive.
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target Repository</label>
              {repos.length > 0 ? (
                <select
                  value={selectedRepo}
                  onChange={(e) => setSelectedRepo(e.target.value)}
                  className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono font-bold text-royal-950"
                >
                  {repos.map((r) => (
                    <option key={r.fullName} value={r.fullName}>
                      {r.fullName} ({r.defaultBranch})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={selectedRepo}
                  onChange={(e) => setSelectedRepo(e.target.value)}
                  placeholder="owner/repo"
                  className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono font-bold"
                />
              )}
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Integration Preset</label>
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as any)}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950"
              >
                <option value="newsletter_modal">Shadow-DOM Newsletter Modal + Proxy</option>
                <option value="blog_with_newsletter">Full SEO /blog Section + Newsletter Capture</option>
                <option value="custom">Custom Goal / Event Instrumentation</option>
              </select>
            </div>
          </div>

          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Optional details (e.g. Add /blog and comparative Mailchimp/Beehiiv refugee articles matching Royal Thistle theme)"
            className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl"
          />

          <div className="flex gap-2">
            <button
              type="button"
              disabled={planning}
              onClick={handlePlanPr}
              className="px-4 py-2 btn-royal rounded-xl font-bold flex items-center gap-1.5"
            >
              <Icons.Sparkles className="text-gold-300" />
              <span>{planning ? 'Analyzing Repo & Generating Code...' : '1. Plan Integration Files'}</span>
            </button>

            {plannedPr && (
              <button
                type="button"
                disabled={openingPr}
                onClick={handleOpenPr}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold"
              >
                {openingPr ? 'Committing & Opening PR...' : `2. Open Pull Request (${plannedPr.files?.length || 0} files)`}
              </button>
            )}
          </div>

          {createdPrResult?.prUrl && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3">
              <div>
                <p className="font-bold text-emerald-950">Pull Request #{createdPrResult.prNumber} Opened Cleanly!</p>
                <p className="text-[11px] font-mono text-emerald-800">Branch: {createdPrResult.branchName}</p>
              </div>
              <a
                href={createdPrResult.prUrl}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-1.5 bg-emerald-700 text-white rounded-lg font-bold"
              >
                Review PR on GitHub &rarr;
              </a>
            </div>
          )}

          {plannedPr?.files && (
            <div className="space-y-2.5 pt-2">
              {plannedPr.files.map((f: any, idx: number) => (
                <div key={idx} className="rounded-xl border border-royal-700/10 bg-royal-950 overflow-hidden">
                  <div className="px-3.5 py-2 bg-royal-800/70 border-b border-royal-700/10 flex justify-between text-[11px] font-mono text-gold-300">
                    <span>{f.path}</span>
                    <span className="text-thistle-300">{f.description}</span>
                  </div>
                  <pre className="p-3 text-thistle-100 font-mono text-[11px] overflow-x-auto max-h-44">{f.code}</pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};