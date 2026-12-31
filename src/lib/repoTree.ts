export interface RepoTreeEntry {
  path: string;
  size?: number | null;
}

export interface RepoTreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  size?: number | null;
  children: RepoTreeNode[];
}

/** Turns a flat list of repo file paths into a nested directory tree (directories first, then files). */
export function buildRepoTree(entries: RepoTreeEntry[]): RepoTreeNode[] {
  const root: RepoTreeNode = { name: '', path: '', type: 'dir', children: [] };
  const nodes = new Map<string, RepoTreeNode>([['', root]]);
  const seen = new Set<string>();

  for (const entry of entries || []) {
    const raw = String(entry?.path || '').replace(/^\/+|\/+$/g, '');
    if (!raw || seen.has(raw)) continue;
    seen.add(raw);
    const parts = raw.split('/').filter(Boolean);
    let parent = root;
    parts.forEach((part, index) => {
      const isFile = index === parts.length - 1;
      const fullPath = parts.slice(0, index + 1).join('/');
      let node = nodes.get(fullPath);
      if (!node) {
        node = {
          name: part,
          path: fullPath,
          type: isFile ? 'file' : 'dir',
          size: isFile ? (typeof entry.size === 'number' ? entry.size : null) : null,
          children: [],
        };
        nodes.set(fullPath, node);
        parent.children.push(node);
      }
      parent = node;
    });
  }

  const sortLevel = (nodesAtLevel: RepoTreeNode[]) => {
    nodesAtLevel.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    nodesAtLevel.forEach((node) => sortLevel(node.children));
  };
  sortLevel(root.children);
  return root.children;
}
