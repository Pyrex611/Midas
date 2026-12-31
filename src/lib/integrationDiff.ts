import type { IntegrationPlanFile } from './integrationTypes';

export interface FileDiffSummary {
  additions: number;
  deletions: number;
}

export interface PlanDiffSummary extends FileDiffSummary {
  created: number;
  edited: number;
}

/** Counts +/− lines from a plan file's unified diff, or treats a new file's code as additions. */
export function summarizeFileDiff(file: Pick<IntegrationPlanFile, 'operation' | 'code' | 'diff'>): FileDiffSummary {
  if (file.diff) {
    let additions = 0;
    let deletions = 0;
    for (const line of String(file.diff).split('\n')) {
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+')) additions += 1;
      else if (line.startsWith('-')) deletions += 1;
    }
    return { additions, deletions };
  }
  const code = String(file.code || '');
  const lines = code ? code.replace(/\n$/, '').split('\n').length : 0;
  return { additions: lines, deletions: 0 };
}

export function summarizePlanChanges(files: IntegrationPlanFile[]): PlanDiffSummary {
  let created = 0;
  let edited = 0;
  let additions = 0;
  let deletions = 0;
  for (const file of files || []) {
    if (file.operation === 'update') edited += 1;
    else created += 1;
    const stat = summarizeFileDiff(file);
    additions += stat.additions;
    deletions += stat.deletions;
  }
  return { created, edited, additions, deletions };
}

export function describePlanChanges(files: IntegrationPlanFile[]): string {
  const { created, edited } = summarizePlanChanges(files);
  const parts: string[] = [];
  if (edited > 0) parts.push(`Edited ${edited} file${edited === 1 ? '' : 's'}`);
  if (created > 0) parts.push(`created ${created} file${created === 1 ? '' : 's'}`);
  return parts.length ? parts.join(', ') : 'No files changed';
}

export function diffTextForFile(file: Pick<IntegrationPlanFile, 'code' | 'diff'>): string {
  if (file.diff) return String(file.diff);
  const code = String(file.code || '').replace(/\n$/, '');
  return code
    .split('\n')
    .map((line) => `+${line}`)
    .join('\n');
}
