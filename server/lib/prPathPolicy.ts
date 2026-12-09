// Server-side write policy for GitHub PRs: create-only, MIDAS integration files only.
const FEATURE = /midas|blog|newsletter|subscribe|town-?crier/i;
const SOURCE = /\.(tsx?|jsx?|astro|mdx?|css)$/i;
const BLOCKED = /(^|\/)(\.[^/]*|node_modules|package(-lock)?\.json|middleware\.[tj]s|instrumentation\.[tj]s|[^/]*\.config\.[^/]+)(\/|$)/i;

export function assertSafeIntegrationFiles(files: Array<{ path: string; code: string }>, existing: string[]) {
  if (files.length > 12) throw new Error('A MIDAS pull request is limited to 12 files');
  const taken = new Set(existing.map((p) => p.toLowerCase()));
  const seen = new Set<string>();
  for (const { path, code } of files) {
    const fail = (why: string) => { throw new Error(`Blocked file "${path}": ${why}`); };
    if (typeof path !== 'string' || typeof code !== 'string') fail('invalid entry');
    if (path.startsWith('/') || path.includes('\\') || path.split('/').some((s) => !s || s === '.' || s === '..')) fail('unsafe path');
    if (BLOCKED.test(path) || !SOURCE.test(path) || !FEATURE.test(path)) fail('outside the MIDAS integration scope');
    const lower = path.toLowerCase();
    if (taken.has(lower) || seen.has(lower)) fail('existing files are never modified');
    const parts = lower.split('/');
    if (parts.some((_, i) => i && taken.has(parts.slice(0, i).join('/')))) fail('would replace an existing file with a folder');
    seen.add(lower);
    if (code.length > 100_000) fail('file is too large');
    if (/midas_live_[A-Za-z0-9]{8,}/.test(code)) fail('contains a secret key');
    for (const m of code.matchAll(/process\.env(?:\.|\[['"])([A-Z0-9_]+)/g)) if (!m[1].includes('MIDAS')) fail(`reads non-MIDAS variable ${m[1]}`);
    if (/process\.env(?!\.[A-Z]|\[['"])|child_process|\beval\(|new Function\(/.test(code)) fail('uses a disallowed runtime capability');
  }
}
