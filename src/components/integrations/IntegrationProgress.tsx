import React from 'react';
import { Icons } from '../../lib/icons';

export interface IntegrationProgressStep {
  label: string;
  fromSeconds: number;
}

interface IntegrationProgressProps {
  title: string;
  subtitle?: string;
  steps: IntegrationProgressStep[];
  elapsed: number;
}

/** Shows the integration actions as they run, with the GitHub mark and elapsed time. */
export const IntegrationProgress: React.FC<IntegrationProgressProps> = ({ title, subtitle, steps, elapsed }) => {
  let activeIndex = 0;
  steps.forEach((step, index) => {
    if (elapsed >= step.fromSeconds) activeIndex = index;
  });

  return (
    <div role="status" aria-live="polite" className="p-3.5 rounded-xl border border-royal-700/10 bg-thistle-50/70 space-y-2 text-xs">
      <div className="flex items-center gap-2">
        <svg viewBox="0 0 16 16" aria-hidden="true" className="w-4 h-4 fill-royal-950 shrink-0">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
        </svg>
        <span className="font-bold text-royal-950">{title}</span>
        <span className="ml-auto font-mono text-[11px] text-thistle-500">{elapsed}s</span>
      </div>
      {subtitle && <p className="text-[11px] text-thistle-500">{subtitle}</p>}
      <ol className="space-y-1.5">
        {steps.map((step, index) => {
          const done = index < activeIndex;
          const active = index === activeIndex;
          return (
            <li key={step.label} className="flex items-center gap-2">
              {done ? (
                <Icons.CheckCircle className="text-emerald-600" />
              ) : active ? (
                <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border-2 border-royal-700 border-t-transparent animate-spin" />
              ) : (
                <span aria-hidden="true" className="inline-block w-3 h-3 rounded-full border border-royal-700/25" />
              )}
              <span className={done ? 'text-thistle-500' : active ? 'font-bold text-royal-950' : 'text-thistle-500'}>{step.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export const INTEGRATION_PLAN_STEPS: IntegrationProgressStep[] = [
  { label: 'Reading the repository tree and needed files', fromSeconds: 0 },
  { label: 'Planning the integration files', fromSeconds: 8 },
  { label: 'Writing each file', fromSeconds: 20 },
  { label: 'Checking paths, tests and tokens', fromSeconds: 45 },
];

export const INTEGRATION_PR_STEPS: IntegrationProgressStep[] = [
  { label: 'Verifying the signed plan', fromSeconds: 0 },
  { label: 'Preparing the branch and files', fromSeconds: 3 },
  { label: 'Committing the files', fromSeconds: 8 },
  { label: 'Opening the pull request', fromSeconds: 16 },
];
