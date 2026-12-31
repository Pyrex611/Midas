import React, { useEffect, useRef, useState } from 'react';
import { githubAPI, getErrorMessage } from '../../services/api';
import { Icons } from '../../lib/icons';

interface PrDeploymentPanelProps {
  repo: string;
  prNumber: number;
  prUrl: string;
  branchName?: string;
  files?: string[];
  channelSlug?: string;
}

/** Shows pull request checks and what the integration changed, so the whole test can run in-platform. */
export const PrDeploymentPanel: React.FC<PrDeploymentPanelProps> = ({
  repo,
  prNumber,
  prUrl,
  branchName,
  files = [],
  channelSlug,
}) => {
  const [status, setStatus] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const activeRef = useRef(true);
  const pollCountRef = useRef(0);

  useEffect(() => {
    activeRef.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const res = await githubAPI.prStatus(repo, prNumber);
        if (!activeRef.current) return;
        setStatus(res.data);
        setError('');
        pollCountRef.current += 1;
        const summary = res.data?.summary;
        const allDone = summary && summary.total > 0 && summary.pending === 0;
        if (!allDone && pollCountRef.current < 30) {
          timer = setTimeout(load, 10_000);
        }
      } catch (err: any) {
        if (!activeRef.current) return;
        setError(getErrorMessage(err, 'Could not read the pull request status'));
      } finally {
        if (activeRef.current) setLoading(false);
      }
    };
    setLoading(true);
    load();
    return () => {
      activeRef.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [repo, prNumber, reloadKey]);

  const checkState = (check: { status: string; conclusion: string | null }) => {
    if (check.status !== 'completed') return 'pending';
    if (['success', 'neutral', 'skipped'].includes(String(check.conclusion))) return 'pass';
    return 'fail';
  };

  return (
    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-bold text-emerald-950">Pull Request #{prNumber} opened cleanly</p>
          <p className="text-[11px] font-mono text-emerald-800">
            {repo}{branchName ? ` · branch ${branchName}` : ''}
            {status ? ` · ${status.merged ? 'merged' : status.draft ? 'draft' : status.state}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { pollCountRef.current = 0; setReloadKey((k) => k + 1); }}
            className="px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950"
          >
            Refresh checks
          </button>
          <a href={prUrl} target="_blank" rel="noreferrer" className="px-4 py-1.5 bg-emerald-700 text-white rounded-lg font-bold">
            Review PR on GitHub &rarr;
          </a>
        </div>
      </div>

      <div className="p-3 rounded-lg bg-white border border-emerald-200/70 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-bold text-royal-950">Checks</span>
          {status?.summary && (
            <span className="text-[11px] text-thistle-500">
              {status.summary.passed} passed · {status.summary.failed} failed · {status.summary.pending} pending
            </span>
          )}
        </div>
        {loading && !status && <p className="text-[11px] text-thistle-500">Reading checks...</p>}
        {error && <p role="alert" className="text-[11px] text-rose-700">{error}</p>}
        {status && status.checks?.length === 0 && (
          <p className="text-[11px] text-thistle-500">
            No checks have reported yet. GitHub creates them shortly after the pull request opens; refresh in a moment.
          </p>
        )}
        {status && status.checks?.length > 0 && (
          <ul className="space-y-1">
            {status.checks.slice(0, 12).map((check: any) => {
              const state = checkState(check);
              return (
                <li key={`${check.name}-${check.url || ''}`} className="flex items-center gap-2">
                  {state === 'pass' ? (
                    <Icons.CheckCircle className="text-emerald-600" />
                  ) : state === 'fail' ? (
                    <Icons.Warning className="text-rose-600" />
                  ) : (
                    <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border-2 border-royal-700 border-t-transparent animate-spin" />
                  )}
                  {check.url ? (
                    <a href={check.url} target="_blank" rel="noreferrer" className="text-royal-900 underline truncate">{check.name}</a>
                  ) : (
                    <span className="text-royal-900 truncate">{check.name}</span>
                  )}
                  <span className="ml-auto text-[10px] font-bold uppercase text-thistle-500 shrink-0">
                    {state === 'pending' ? check.status : check.conclusion}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="p-3 rounded-lg bg-white border border-emerald-200/70 space-y-1.5">
        <p className="font-bold text-royal-950">What was deployed</p>
        {files.length > 0 && (
          <p className="text-[11px] text-royal-800">
            <span className="font-bold">Files ({files.length}):</span>{' '}
            <span className="font-mono">{files.join(', ')}</span>
          </p>
        )}
        <p className="text-[11px] text-royal-800">
          <span className="font-bold">Environment variables:</span> set <code className="font-mono">MIDAS_API_KEY</code> on your
          hosting server (never <code className="font-mono">NEXT_PUBLIC_</code>) and optionally{' '}
          <code className="font-mono">MIDAS_BACKEND_URL</code> (defaults to <code className="font-mono">https://midas.pyrexxai.com</code>).
        </p>
        <p className="text-[11px] text-royal-800">
          <span className="font-bold">Target newsletter channel:</span>{' '}
          <span className="font-mono">{channelSlug || 'latest channel (default)'}</span>. Published issues from this channel appear
          on the blog through the public archive API.
        </p>
        <p className="text-[11px] text-royal-800">
          <span className="font-bold">Rollback:</span> before merging, close this pull request{branchName ? ` or delete branch ${branchName}` : ''}.
          After merging, revert the pull request on GitHub; MIDAS never merges for you.
        </p>
      </div>
    </div>
  );
};
