import React, { useEffect, useState } from 'react';
import { githubAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { GitHubIntegrateModal } from './GitHubIntegrateModal';

export const GitHubPrPanel: React.FC = () => {
  const { toast } = useToast();
  const [status, setStatus] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await githubAPI.getStatus();
      setStatus(res.data);
      const jobsRes = await githubAPI.listJobs(6).catch(() => ({ data: { jobs: [] } }));
      setJobs(Array.isArray(jobsRes.data?.jobs) ? jobsRes.data.jobs : []);
    } catch {
      // Leave previous state on transient failure.
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const installationId = params.get('installation_id');
    if (!installationId) {
      void load();
      return;
    }
    void (async () => {
      try {
        await githubAPI.connectInstallation(installationId);
        toast.success('GitHub App connected', 'Connected');
      } catch (err: any) {
        toast.error(getErrorMessage(err, 'Could not link the GitHub App installation'), 'Error');
      } finally {
        const url = new URL(window.location.href);
        url.searchParams.delete('installation_id');
        url.searchParams.delete('setup_action');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        await load();
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({ type: 'midas:github-connected' }, window.location.origin);
          window.close();
        } else {
          setModalOpen(true);
        }
      }
    })();
  }, []);

  const handleDisconnect = async () => {
    await githubAPI.disconnect();
    toast.info('GitHub repository connection removed', 'Disconnected');
    await load();
  };

  if (loading) {
    return <div className="py-8 text-center text-xs text-thistle-500">Loading GitHub integration status...</div>;
  }

  return (
    <div className="card-midas rounded-2xl p-6 space-y-4 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-royal-700/10">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-base font-black text-royal-950 tracking-tight">GitHub 1-Click PR Auto-Integration</h3>
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-gold-200 text-royal-950 border border-royal-700/12">
              Newsletter on Scout · Blog &amp; Custom on Chief+
            </span>
          </div>
          <p className="text-xs text-thistle-500 mt-0.5">
            Add a blog that publishes from MIDAS, a newsletter signup form or a custom integration to any repository. You review the
            diff and confirm before anything is pushed.
          </p>
        </div>
        {status?.connected && (
          <button type="button" onClick={handleDisconnect} className="text-rose-600 hover:underline font-bold">
            Disconnect @{status.connection?.accountLogin || 'GitHub'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-thistle-500">
          {status?.connected ? (
            <>
              Connected as <strong className="text-royal-950">@{status.connection?.accountLogin || 'GitHub'}</strong>
              {status.connection?.selectedRepo ? (
                <>
                  {' '}· default repository <span className="font-mono font-bold text-royal-950">{status.connection.selectedRepo}</span>
                </>
              ) : null}
            </>
          ) : (
            'Connect GitHub to add a blog, newsletter signup or custom integration to any repository.'
          )}
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="px-4 py-2 btn-royal rounded-xl font-bold inline-flex items-center gap-2"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="w-4 h-4 fill-current">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
          </svg>
          {status?.connected ? 'Open GitHub Integration' : 'Connect GitHub & Open Integration'}
        </button>
      </div>

      {jobs.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase text-thistle-500 mb-1">Recent integration runs</p>
          <ul className="space-y-1">
            {jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-royal-700/10 bg-thistle-50/60">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                      job.status === 'DONE'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : job.status === 'FAILED'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {job.status}
                  </span>
                  <span className="font-bold text-royal-950">{job.kind === 'github_open_pr' ? 'Push' : 'Plan'}</span>
                  <span className="font-mono text-[11px] text-royal-800 truncate">
                    {job.repoFullName || '—'}
                    {job.preset ? ` · ${job.preset}` : ''}
                  </span>
                </span>
                <span className="text-[10px] text-thistle-500">{new Date(job.createdAt).toLocaleString()}</span>
                {job.error && <p className="w-full text-[11px] text-rose-700 break-words">{job.error}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <GitHubIntegrateModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          void load();
        }}
      />
    </div>
  );
};
