import type { IntegrationPreset } from '../services/billing/plans';

// Server-side write policy for GitHub PRs: MIDAS-scoped files with explicit, reviewable updates.
const FEATURE = /midas|blog|newsletter|subscribe|town-?crier/i;
const BLOG_PATH = /blog/i;
const SOURCE = /\.(tsx?|jsx?|astro|mdx?|css)$/i;
const TEST_PATH = /(^|\/)(__tests__|tests?|spec)\/|[.\-_](test|spec)\.[tj]sx?$/i;
const BLOCKED = /(^|\/)(\.[^/]*|node_modules|package(-lock)?\.json|middleware\.[tj]s|instrumentation\.[tj]s|[^/]*\.config\.[^/]+)(\/|$)/i;

export type IntegrationFileOperation = 'create' | 'update';

export interface IntegrationFile {
  path: string;
  code: string;
  operation?: IntegrationFileOperation;
}

export interface IntegrationFilePolicyOptions {
  preset?: IntegrationPreset;
  updatablePaths?: string[];
}

export function isIntegrationTestPath(path: string): boolean {
  return SOURCE.test(path) && TEST_PATH.test(path);
}

export function assertSafeIntegrationFiles(
  files: IntegrationFile[],
  existing: string[],
  options: IntegrationFilePolicyOptions = {}
) {
  if (files.length > 12) throw new Error('A MIDAS pull request is limited to 12 files');
  const taken = new Set(existing.map((p) => p.toLowerCase()));
  const updatable = new Set((options.updatablePaths || []).map((p) => p.toLowerCase()));
  const seen = new Set<string>();
  for (const { path, code, operation = 'create' } of files) {
    const fail = (why: string) => { throw new Error(`Blocked file "${path}": ${why}`); };
    if (typeof path !== 'string' || typeof code !== 'string') fail('invalid entry');
    if (operation !== 'create' && operation !== 'update') fail('invalid operation');
    if (path.startsWith('/') || path.includes('\\') || path.split('/').some((s) => !s || s === '.' || s === '..')) fail('unsafe path');
    if (BLOCKED.test(path) || !SOURCE.test(path)) fail('outside the MIDAS integration scope');
    const lower = path.toLowerCase();
    if (seen.has(lower)) fail('duplicate file path');

    if (operation === 'update') {
      if (!updatable.has(lower)) fail('file was not authorized for update by the integration plan');
      if (!taken.has(lower)) fail('cannot update a file that does not exist');
    } else {
      if (!FEATURE.test(path)) fail('outside the MIDAS integration scope');
      if (options.preset === 'newsletter_modal' && BLOG_PATH.test(path)) {
        fail('blog files require the Chief or Syndicate plan');
      }
      if (taken.has(lower)) fail('existing files are never modified without an approved update plan');
      const parts = lower.split('/');
      if (parts.some((_, i) => i && taken.has(parts.slice(0, i).join('/')))) fail('would replace an existing file with a folder');
    }

    seen.add(lower);
    if (code.length > 100_000) fail('file is too large');
    if (/midas_live_[A-Za-z0-9]{8,}/.test(code)) fail('contains a secret key');
    for (const m of code.matchAll(/process\.env(?:\.|\[['"])([A-Z0-9_]+)/g)) if (!m[1].includes('MIDAS')) fail(`reads non-MIDAS variable ${m[1]}`);
    if (/process\.env(?!\.[A-Z]|\[['"])|child_process|\beval\(|new Function\(/.test(code)) fail('uses a disallowed runtime capability');
  }
}
