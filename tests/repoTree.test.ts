import { describe, it, expect } from 'vitest';
import { buildRepoTree } from '../src/lib/repoTree';

describe('buildRepoTree', () => {
  it('nests directories and their sub-directories', () => {
    const tree = buildRepoTree([
      { path: 'package.json', size: 10 },
      { path: 'app/layout.tsx', size: 20 },
      { path: 'app/blog/page.tsx', size: 30 },
      { path: 'app/blog/[slug]/page.tsx', size: 40 },
      { path: 'lib/utils.ts', size: 50 },
    ]);

    expect(tree.map((node) => node.name)).toEqual(['app', 'lib', 'package.json']);
    const app = tree[0];
    expect(app.type).toBe('dir');
    expect(app.children.map((node) => node.name)).toEqual(['blog', 'layout.tsx']);
    const blog = app.children[0];
    expect(blog.type).toBe('dir');
    expect(blog.children.map((node) => node.name)).toEqual(['[slug]', 'page.tsx']);
    expect(blog.children[0].children[0].path).toBe('app/blog/[slug]/page.tsx');
    expect(blog.children[0].children[0].type).toBe('file');
    expect(blog.children[0].children[0].size).toBe(40);
  });

  it('deduplicates paths, normalises leading slashes and sorts directories before files', () => {
    const tree = buildRepoTree([
      { path: '/src/z.ts' },
      { path: 'src/a.ts' },
      { path: 'src' },
      { path: 'src/a.ts' },
      { path: 'README.md' },
      { path: 'docs/guide/intro.md' },
    ]);
    expect(tree.map((node) => node.name)).toEqual(['docs', 'src', 'README.md']);
    expect(tree[0].type).toBe('dir');
    expect(tree[0].children[0].children[0].path).toBe('docs/guide/intro.md');
    expect(tree[1].children.map((node) => node.name)).toEqual(['a.ts', 'z.ts']);
  });

  it('handles empty input', () => {
    expect(buildRepoTree([])).toEqual([]);
  });
});
