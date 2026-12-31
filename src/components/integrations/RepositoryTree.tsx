import React, { useMemo, useState } from 'react';
import { buildRepoTree, type RepoTreeEntry, type RepoTreeNode } from '../../lib/repoTree';

interface RepositoryTreeProps {
  entries: RepoTreeEntry[];
  className?: string;
}

const TreeRow: React.FC<{ node: RepoTreeNode; depth: number }> = ({ node, depth }) => {
  const [open, setOpen] = useState(true);
  const indent = { paddingLeft: `${depth * 14 + 8}px` };

  if (node.type === 'file') {
    return (
      <li role="treeitem" aria-level={depth + 1} className="py-0.5 font-mono text-[11px] text-royal-800">
        <span style={indent} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="inline-block w-3 text-center text-thistle-400 select-none">·</span>
          <span className="truncate">{node.name}</span>
        </span>
      </li>
    );
  }

  return (
    <li role="treeitem" aria-level={depth + 1} aria-expanded={open} className="py-0.5">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={`${open ? 'Collapse' : 'Expand'} folder ${node.path}`}
        className="flex w-full items-center gap-1 rounded text-left font-mono text-[11px] font-bold text-royal-950 hover:bg-thistle-100"
      >
        <span style={indent} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="inline-block w-3 text-center text-thistle-500 select-none">{open ? '▾' : '▸'}</span>
          <span className="truncate">{node.name}</span>
        </span>
      </button>
      {open && node.children.length > 0 && (
        <ul role="group" className="space-y-0.5">
          {node.children.map((child) => (
            <TreeRow key={child.path} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
};

/** Nested, collapsible repository tree showing directories and their sub-directories. */
export const RepositoryTree: React.FC<RepositoryTreeProps> = ({ entries, className }) => {
  const tree = useMemo(() => buildRepoTree(entries), [entries]);
  if (tree.length === 0) {
    return <p className="text-[11px] text-thistle-500">This repository has no files on this branch.</p>;
  }
  return (
    <ul
      role="tree"
      aria-label="Repository files"
      className={`max-h-64 overflow-y-auto rounded-lg border border-royal-700/10 bg-white py-1 ${className || ''}`}
    >
      {tree.map((node) => (
        <TreeRow key={node.path} node={node} depth={0} />
      ))}
    </ul>
  );
};
