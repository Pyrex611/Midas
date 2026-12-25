import React, { useEffect, useMemo, useState } from 'react';
import type {
  IntegrationPlan,
  IntegrationPlanFile,
  IntegrationPreset,
  IntegrationValidationCheck,
} from '../../lib/integrationTypes';
import { INTEGRATION_PRESET_LABELS } from '../../lib/integrationTypes';

interface IntegrationPlanViewerProps {
  plan: IntegrationPlan;
  repoFullName?: string;
  defaultSelectedPath?: string;
}

interface TreeNode {
  name: string;
  path: string;
  folders: Map<string, TreeNode>;
  files: IntegrationPlanFile[];
}

function buildTree(files: IntegrationPlanFile[]): TreeNode {
  const root: TreeNode = { name: '', path: '', folders: new Map<string, TreeNode>(), files: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let node = root;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) {
        node.files.push(file);
        return;
      }
      const path = parts.slice(0, index + 1).join('/');
      if (!node.folders.has(part)) {
        node.folders.set(part, { name: part, path, folders: new Map<string, TreeNode>(), files: [] });
      }
      node = node.folders.get(part)!;
    });
  }
  return root;
}

function sortedFolders(node: TreeNode): TreeNode[] {
  return Array.from(node.folders.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function sortedFiles(node: TreeNode): IntegrationPlanFile[] {
  return [...node.files].sort((a, b) => a.path.localeCompare(b.path));
}

function baseName(path: string): string {
  return path.split('/').pop() || path;
}

function findFirstFile(files: IntegrationPlanFile[]): string {
  return files.find((f) => f.operation === 'update')?.path || files[0]?.path || '';
}

function ValidationBadge({ status }: { status: IntegrationValidationCheck['status'] }) {
  const styles: Record<IntegrationValidationCheck['status'], string> = {
    pass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    warn: 'bg-amber-50 text-amber-900 border-amber-200',
    fail: 'bg-rose-50 text-rose-800 border-rose-200',
  };
  const labels: Record<IntegrationValidationCheck['status'], string> = {
    pass: 'Pass',
    warn: 'Review',
    fail: 'Fail',
  };
  return (
    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-wide ${styles[status]}`}>
      {labels[status]}
    </span>
  );
}

function OperationBadge({ operation }: { operation?: 'create' | 'update' }) {
  const isUpdate = operation === 'update';
  return (
    <span
      className={`px-2 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-wide ${
        isUpdate
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-royal-700 text-white border-royal-700'
      }`}
    >
      {isUpdate ? 'Modified' : 'New'}
    </span>
  );
}

function CodeLines({ file, mode }: { file: IntegrationPlanFile; mode: 'full' | 'diff' }) {
  const usingDiff = mode === 'diff' && Boolean(file.diff);
  const lines = (usingDiff ? file.diff! : file.code).replace(/\r\n/g, '\n').split('\n');
  if (usingDiff) {
    return (
      <pre className="p-3 sm:p-4 text-[11px] leading-relaxed font-mono overflow-x-auto bg-royal-950 text-thistle-100 max-h-[28rem]">
        {lines.map((line, idx) => {
          const prefix = line[0];
          const tone =
            prefix === '+'
              ? 'bg-emerald-950/70 text-emerald-200'
              : prefix === '-'
                ? 'bg-rose-950/70 text-rose-200'
                : 'text-thistle-200';
          return (
            <div key={idx} className={`px-1 whitespace-pre ${tone}`}>
              {line || ' '}
            </div>
          );
        })}
      </pre>
    );
  }
  return (
    <div className="overflow-auto max-h-[28rem] bg-royal-950 text-thistle-100">
      <pre className="p-3 sm:p-4 text-[11px] leading-relaxed font-mono min-w-max">
        {lines.map((line, idx) => (
          <div key={idx} className="flex">
            <span className="select-none w-9 shrink-0 text-right pr-3 text-thistle-500" aria-hidden="true">
              {idx + 1}
            </span>
            <span className="whitespace-pre">{line || ' '}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}

function SignupPreview({ preset }: { preset: IntegrationPreset }) {
  const isBlog = preset === 'blog_with_newsletter';
  const isCustom = preset === 'custom';
  return (
    <div className="rounded-2xl border border-royal-700/10 bg-thistle-50 p-3 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-wide text-thistle-500">Stylized integration preview</p>
        <span className="text-[10px] font-mono text-thistle-500">Not executable code</span>
      </div>
      <div className="rounded-2xl border border-royal-700/10 bg-white overflow-hidden shadow-sm">
        <div className="px-4 py-2.5 border-b border-royal-700/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-royal-700" />
            <span className="text-xs font-black text-royal-950">Your site</span>
          </div>
          <span className="text-[10px] font-bold text-thistle-500 uppercase">{INTEGRATION_PRESET_LABELS[preset]}</span>
        </div>
        <div className="p-4 sm:p-6 space-y-4">
          {isBlog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-hidden="true">
              {[1, 2].map((n) => (
                <div key={n} className="rounded-xl border border-royal-700/10 p-3 space-y-2">
                  <div className="h-20 rounded-lg bg-thistle-100" />
                  <div className="h-2.5 rounded bg-royal-700/70 w-4/5" />
                  <div className="h-2 rounded bg-thistle-200 w-full" />
                  <div className="h-2 rounded bg-thistle-200 w-3/4" />
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2" aria-hidden="true">
              <div className="h-3 rounded bg-royal-700/70 w-1/2" />
              <div className="h-2 rounded bg-thistle-200 w-full" />
              <div className="h-2 rounded bg-thistle-200 w-5/6" />
              <div className="h-2 rounded bg-thistle-200 w-2/3" />
            </div>
          )}

          <div className={`mx-auto w-full ${isCustom ? 'max-w-sm' : 'max-w-md'} rounded-2xl border border-royal-700/12 bg-white p-4 shadow-lg space-y-3`}>
            <div>
              <p className="text-sm font-black text-royal-950">Get the next issue</p>
              <p className="text-[11px] text-thistle-500">
                {isCustom ? 'Signup capture placed where your custom goal needs it.' : 'Newsletter signup modal uses your host site theme.'}
              </p>
            </div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500">
              Email address
              <input
                type="email"
                disabled
                placeholder="you@example.com"
                className="mt-1 w-full px-3 py-2 rounded-lg border border-royal-700/10 bg-thistle-50 text-xs text-royal-950"
              />
            </label>
            <div className="w-full py-2 rounded-xl bg-royal-700 text-white text-xs font-bold text-center">Subscribe</div>
            <p className="text-[10px] text-center text-thistle-500">Powered by MIDAS</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TreeBranch({
  node,
  depth,
  selected,
  onSelect,
}: {
  node: TreeNode;
  depth: number;
  selected: string;
  onSelect: (path: string) => void;
}) {
  return (
    <ul className="space-y-0.5">
      {sortedFolders(node).map((folder) => (
        <li key={folder.path}>
          <div className="px-2 py-1 text-[11px] font-mono text-thistle-500" style={{ paddingLeft: 8 + depth * 12 }}>
            {folder.name}/
          </div>
          <TreeBranch node={folder} depth={depth + 1} selected={selected} onSelect={onSelect} />
        </li>
      ))}
      {sortedFiles(node).map((file) => (
        <li key={file.path}>
          <button
            type="button"
            onClick={() => onSelect(file.path)}
            aria-current={selected === file.path ? 'true' : undefined}
            className={`w-full text-left px-2 py-1.5 rounded-lg text-[11px] font-mono flex items-center gap-2 transition-colors ${
              selected === file.path
                ? 'bg-royal-700 text-white font-bold'
                : 'text-royal-950 hover:bg-thistle-100'
            }`}
            style={{ paddingLeft: 8 + depth * 12 }}
          >
            <span className="truncate">{baseName(file.path)}</span>
            <span
              className={`ml-auto shrink-0 text-[9px] font-black uppercase ${
                file.operation === 'update'
                  ? selected === file.path
                    ? 'text-gold-300'
                    : 'text-amber-700'
                  : selected === file.path
                    ? 'text-thistle-100'
                    : 'text-thistle-500'
              }`}
            >
              {file.operation === 'update' ? 'MOD' : 'NEW'}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export const IntegrationPlanViewer: React.FC<IntegrationPlanViewerProps> = ({
  plan,
  repoFullName,
  defaultSelectedPath,
}) => {
  const files = useMemo(() => plan.files || [], [plan.files]);
  const preset: IntegrationPreset = plan.preset || 'newsletter_modal';
  const [selectedPath, setSelectedPath] = useState(defaultSelectedPath || findFirstFile(files));
  const [mainTab, setMainTab] = useState<'file' | 'preview'>('file');
  const [codeMode, setCodeMode] = useState<'full' | 'diff'>('diff');

  useEffect(() => {
    if (!files.some((f) => f.path === selectedPath)) {
      setSelectedPath(findFirstFile(files));
    }
  }, [files, selectedPath]);

  const selected = files.find((f) => f.path === selectedPath) || files[0];
  useEffect(() => {
    setCodeMode(selected?.operation === 'update' && selected.diff ? 'diff' : 'full');
  }, [selected?.path, selected?.operation, selected?.diff]);

  const tree = useMemo(() => buildTree(files), [files]);
  const newCount = files.filter((f) => f.operation !== 'update').length;
  const updateCount = files.length - newCount;
  const checks = plan.validation?.checks || [];
  const context = plan.repoContext;

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-black text-royal-950 tracking-tight">Review integration plan</h3>
            <span className="px-2 py-0.5 rounded-full bg-thistle-100 border border-royal-700/10 text-[10px] font-bold text-royal-800">
              {INTEGRATION_PRESET_LABELS[preset]}
            </span>
          </div>
          <p className="text-[11px] text-thistle-500 mt-0.5">
            {repoFullName || 'Repository'} · {newCount} new · {updateCount} modified · {plan.framework || 'unknown framework'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-0.5 rounded-full bg-royal-700 text-white text-[10px] font-black uppercase">
            {newCount} New
          </span>
          {updateCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[10px] font-black uppercase">
              {updateCount} Modified
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-4">
        <aside className="space-y-3">
          <div className="rounded-2xl border border-royal-700/10 bg-thistle-50/60 p-3 space-y-2">
            <p className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Pull request files</p>
            <TreeBranch node={tree} depth={0} selected={selected?.path || ''} onSelect={(path) => { setSelectedPath(path); setMainTab('file'); }} />
          </div>

          {context && (
            <div className="rounded-2xl border border-royal-700/10 p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Repository context</p>
              <dl className="space-y-1 text-[11px]">
                <div className="flex justify-between gap-2"><dt className="text-thistle-500">Framework</dt><dd className="font-mono font-bold text-royal-950">{context.framework}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-thistle-500">Package manager</dt><dd className="font-mono font-bold text-royal-950">{context.packageManager}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-thistle-500">Test runner</dt><dd className="font-mono font-bold text-royal-950">{context.testRunner || 'none detected'}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-thistle-500">Files indexed</dt><dd className="font-mono font-bold text-royal-950">{context.totalPaths}</dd></div>
              </dl>
              <div className="pt-2 border-t border-royal-700/10 space-y-1">
                <p className="text-[10px] font-bold uppercase text-thistle-500">Read only these files ({context.relevantFiles.length})</p>
                <ul className="space-y-1">
                  {context.relevantFiles.map((file) => (
                    <li key={file.path} className="font-mono text-[10px] text-royal-950 break-all">
                      {file.path}
                      {file.kind === 'existing-integration' && (
                        <span className="ml-1 px-1.5 py-0.5 rounded bg-royal-700 text-white text-[9px] font-bold">existing</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              {context.existingImplementation.length > 0 && (
                <div className="pt-2 border-t border-royal-700/10">
                  <p className="text-[10px] font-bold uppercase text-thistle-500">Existing MIDAS references</p>
                  <p className="text-[11px] text-royal-800 mt-0.5">
                    Reused/extended in {context.existingImplementation.map((e) => e.path).join(', ')}.
                  </p>
                </div>
              )}
            </div>
          )}

          {checks.length > 0 && (
            <div className="rounded-2xl border border-royal-700/10 p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Validation checks</p>
              <ul className="space-y-2">
                {checks.map((check) => (
                  <li key={check.id} className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-royal-950">{check.label}</span>
                      <ValidationBadge status={check.status} />
                    </div>
                    <p className="text-[11px] text-thistle-500 leading-snug">{check.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 bg-thistle-100 p-1 rounded-xl border border-royal-700/10" role="tablist" aria-label="Integration review pane">
              <button
                type="button"
                role="tab"
                aria-selected={mainTab === 'file'}
                onClick={() => setMainTab('file')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${mainTab === 'file' ? 'bg-white text-royal-950 shadow-xs' : 'text-thistle-500'}`}
              >
                File review
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mainTab === 'preview'}
                onClick={() => setMainTab('preview')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${mainTab === 'preview' ? 'bg-white text-royal-950 shadow-xs' : 'text-thistle-500'}`}
              >
                Signup preview
              </button>
            </div>

            {mainTab === 'file' && selected && (
              <div className="flex items-center gap-2">
                {selected.operation === 'update' && selected.diff && (
                  <div className="flex rounded-lg border border-royal-700/10 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCodeMode('diff')}
                      aria-pressed={codeMode === 'diff'}
                      className={`px-2.5 py-1 text-[10px] font-bold ${codeMode === 'diff' ? 'bg-royal-700 text-white' : 'text-thistle-500 bg-white'}`}
                    >
                      Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeMode('full')}
                      aria-pressed={codeMode === 'full'}
                      className={`px-2.5 py-1 text-[10px] font-bold ${codeMode === 'full' ? 'bg-royal-700 text-white' : 'text-thistle-500 bg-white'}`}
                    >
                      Full file
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {mainTab === 'preview' ? (
            <SignupPreview preset={preset} />
          ) : selected ? (
            <div className="rounded-2xl border border-royal-700/10 overflow-hidden bg-white">
              <div className="p-3 sm:p-4 border-b border-royal-700/10 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-mono text-xs font-bold text-royal-950 break-all">{selected.path}</code>
                  <OperationBadge operation={selected.operation} />
                  {selected.operation === 'update' && selected.baseSha && (
                    <span className="text-[10px] font-mono text-thistle-500">base {selected.baseSha.slice(0, 8)}</span>
                  )}
                </div>
                <p className="text-[11px] text-thistle-500">{selected.description}</p>
              </div>
              <CodeLines file={selected} mode={codeMode} />
            </div>
          ) : (
            <p className="p-4 text-xs text-thistle-500">No files were planned.</p>
          )}

          {plan.prTitle && (
            <div className="rounded-2xl border border-royal-700/10 bg-thistle-50/60 p-3 space-y-1">
              <p className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Pull request summary</p>
              <p className="font-bold text-royal-950">{plan.prTitle}</p>
              <p className="text-[11px] text-royal-800 whitespace-pre-wrap line-clamp-4">{plan.prBody}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
