import React, { useState } from 'react';
import type { IntegrationPlan } from '../../lib/integrationTypes';
import { describePlanChanges, diffTextForFile, summarizeFileDiff, summarizePlanChanges } from '../../lib/integrationDiff';
import { Icons } from '../../lib/icons';

interface IntegrationDiffReviewProps {
  plan: IntegrationPlan;
}

/** Summary of created/edited files with +/− counts; clicking a file reveals its actual diff. */
export const IntegrationDiffReview: React.FC<IntegrationDiffReviewProps> = ({ plan }) => {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const files = plan.files || [];
  const summary = summarizePlanChanges(files);
  const checks = plan.validation?.checks || [];

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-black text-royal-950">{describePlanChanges(files)}</p>
          <p className="text-[11px] text-thistle-500">
            {plan.framework} · the plan is signed to this repository, branch and file set.
          </p>
        </div>
        <span className="font-mono text-[11px] font-bold">
          <span className="text-emerald-700">+{summary.additions}</span>{' '}
          <span className="text-rose-700">−{summary.deletions}</span>
        </span>
      </div>

      <ul className="rounded-xl border border-royal-700/10 divide-y divide-royal-700/10 bg-white overflow-hidden">
        {files.map((file) => {
          const isUpdate = file.operation === 'update';
          const stat = summarizeFileDiff(file);
          const isOpen = openPath === file.path;
          const diffText = diffTextForFile(file);
          return (
            <li key={file.path}>
              <button
                type="button"
                onClick={() => setOpenPath(isOpen ? null : file.path)}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-thistle-50"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase border ${
                      isUpdate
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}
                  >
                    {isUpdate ? 'Edited' : 'Created'}
                  </span>
                  <span className="font-mono font-bold text-royal-950 truncate">{file.path}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0 font-mono text-[11px] font-bold">
                  <span className="text-emerald-700">+{stat.additions}</span>
                  <span className="text-rose-700">−{stat.deletions}</span>
                  <span aria-hidden="true" className="text-thistle-500">{isOpen ? '▾' : '▸'}</span>
                </span>
              </button>
              {isOpen && (
                <div className="border-t border-royal-700/10 bg-thistle-50/60">
                  <p className="px-3 py-1.5 text-[10px] text-thistle-500">{file.description}</p>
                  <pre className="max-h-72 overflow-auto px-3 py-2 font-mono text-[10.5px] leading-relaxed">
                    {diffText.split('\n').map((line, index) => (
                      <span
                        key={index}
                        className={`block whitespace-pre ${
                          line.startsWith('+') && !line.startsWith('+++')
                            ? 'text-emerald-700 bg-emerald-50/70'
                            : line.startsWith('-') && !line.startsWith('---')
                            ? 'text-rose-700 bg-rose-50/70'
                            : 'text-royal-900'
                        }`}
                      >
                        {line || ' '}
                      </span>
                    ))}
                  </pre>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {checks.length > 0 && (
        <ul className="space-y-1">
          {checks.map((check) => (
            <li key={check.id} className="flex items-start gap-2">
              {check.status === 'pass' ? (
                <Icons.CheckCircle className="text-emerald-600 mt-0.5" />
              ) : (
                <Icons.Warning className={check.status === 'fail' ? 'text-rose-600 mt-0.5' : 'text-amber-600 mt-0.5'} />
              )}
              <span>
                <span className="font-bold text-royal-950">{check.label}:</span>{' '}
                <span className="text-thistle-600">{check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
