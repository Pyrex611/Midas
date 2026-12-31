import type { IntegrationPreset } from '../services/billing/plans';
import { isIntegrationTestPath } from './prPathPolicy';

const IGNORED_PATH =
  /(^|\/)(node_modules|\.git|dist|build|\.next|\.nuxt|\.svelte-kit|out|coverage|vendor|__generated__|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|npm-shrinkwrap\.json)(\/|$)/i;
const SOURCE = /\.(tsx?|jsx?|astro|mdx?|js|css)$/i;
const INTEGRATION_HINT = /midas|newsletter|subscribe|town-?crier/i;
const BLOG_HINT = /blog|posts?|articles?/i;
const WIRING_HINT = /(^|\/)(layout|header|navbar|navigation|nav|site-header|_app|_document)\.(tsx?|jsx?|astro)$/i;
const MAX_RELEVANT_FILES = 10;

export interface RepoFileSnapshot {
  path: string;
  content: string;
  sha: string;
  kind: 'config' | 'existing-integration' | 'entry' | 'test';
  matches: string[];
  truncated: boolean;
}

export interface ExistingImplementation {
  path: string;
  kind: RepoFileSnapshot['kind'];
  matches: string[];
}

export interface RepoContext {
  framework: string;
  packageManager: string;
  testRunner: string | null;
  existingIntegrationPaths: string[];
  existingImplementation: ExistingImplementation[];
  relevantFiles: RepoFileSnapshot[];
  updateEligiblePaths: string[];
  envExampleKeys: string[];
  totalPaths: number;
  treeTruncated: boolean;
}

const MIDAS_MARKERS: Array<{ id: string; pattern: RegExp }> = [
  { id: 'client-import', pattern: /@midas-aem\/client/ },
  { id: 'modal-or-embed', pattern: /\bMidas(?:Modal|Embed)\b/ },
  { id: 'proxy-route', pattern: /api\/midas\/subscribe/ },
  { id: 'publishable-key', pattern: /midas_pk_/ },
  { id: 'midas-env', pattern: /MIDAS_[A-Z0-9_]+/ },
];

export function isIgnoredRepoPath(path: string): boolean {
  if (IGNORED_PATH.test(path)) return true;
  const parts = path.split('/');
  if (parts.some((part) => part.startsWith('.') && part !== '.env.example')) return true;
  return false;
}

export function detectFramework(paths: string[]): string {
  const set = new Set(paths);
  const has = (re: RegExp) => paths.some((p) => re.test(p));
  if (set.has('app/layout.tsx') || set.has('app/layout.ts') || set.has('app/page.tsx') || set.has('src/app/layout.tsx') || set.has('src/app/page.tsx')) {
    return 'nextjs-app';
  }
  if (set.has('pages/_app.tsx') || set.has('pages/_app.js') || set.has('src/pages/_app.tsx') || set.has('pages/index.tsx')) {
    return 'nextjs-pages';
  }
  if (has(/(^|\/)astro\.config\.(ts|js|mjs|mts)$/i)) return 'astro';
  if (has(/(^|\/)vite\.config\.(ts|js|mts|cts)$/i) && has(/(^|\/)src\/App\.(tsx?|jsx?)$/i)) return 'vite-react';
  return 'html';
}

export function detectPackageManager(paths: string[]): string {
  const set = new Set(paths.map((p) => p.toLowerCase()));
  if (set.has('pnpm-lock.yaml')) return 'pnpm';
  if (set.has('yarn.lock')) return 'yarn';
  if (set.has('bun.lockb') || set.has('bun.lock')) return 'bun';
  if (set.has('package-lock.json')) return 'npm';
  return 'npm';
}

export function detectTestRunner(packageJsonText: string, paths: string[]): string | null {
  let pkg: any = null;
  try {
    pkg = JSON.parse(packageJsonText || '{}');
  } catch {
    pkg = null;
  }
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const testScript = typeof scripts.test === 'string' ? scripts.test : '';
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const haystack = `${testScript} ${Object.keys(deps).join(' ')}`.toLowerCase();
  if (haystack.includes('vitest')) return 'vitest';
  if (haystack.includes('jest')) return 'jest';
  if (haystack.includes('playwright')) return 'playwright';
  if (haystack.includes('mocha')) return 'mocha';
  if (testScript.trim()) return 'npm test';
  if (paths.some((p) => isIntegrationTestPath(p))) return 'existing test files';
  return null;
}

export function detectMarkers(content: string): string[] {
  return MIDAS_MARKERS.filter((marker) => marker.pattern.test(content)).map((marker) => marker.id);
}

function priorityScore(path: string): number {
  const lower = path.toLowerCase();
  let score = lower.length;
  if (/^(src\/)?(app|pages|components|lib)\//.test(lower)) score -= 40;
  if (isIntegrationTestPath(lower)) score += 25;
  if (/(^|\/)(layout|header|navbar|navigation|nav)\b/.test(lower)) score -= 20;
  return score;
}

function byPriority(a: string, b: string): number {
  return priorityScore(a) - priorityScore(b) || a.localeCompare(b);
}

export function selectRelevantRepoPaths(paths: string[], preset: IntegrationPreset): string[] {
  const candidates = paths.filter((p) => !isIgnoredRepoPath(p));
  const existing = new Set(candidates.map((p) => p.toLowerCase()));
  const picked: string[] = [];
  const add = (path: string | undefined) => {
    if (!path || picked.length >= MAX_RELEVANT_FILES) return;
    if (picked.some((p) => p.toLowerCase() === path.toLowerCase())) return;
    picked.push(path);
  };

  if (existing.has('package.json')) add('package.json');

  const integrationMatches = candidates
    .filter((p) => SOURCE.test(p) && INTEGRATION_HINT.test(p) && !isIntegrationTestPath(p))
    .sort(byPriority)
    .slice(0, 4);
  for (const p of integrationMatches) add(p);

  const isBlogPreset = preset === 'blog' || preset === 'blog_with_newsletter';
  if (isBlogPreset) {
    const blogMatches = candidates
      .filter((p) => SOURCE.test(p) && BLOG_HINT.test(p) && !isIntegrationTestPath(p))
      .sort(byPriority)
      .slice(0, 3);
    for (const p of blogMatches) add(p);
  }

  const wiring = candidates.filter((p) => WIRING_HINT.test(p)).sort(byPriority).slice(0, 3);
  for (const p of wiring) add(p);

  const tests = candidates
    .filter((p) => isIntegrationTestPath(p) && (INTEGRATION_HINT.test(p) || ((preset === 'blog' || preset === 'blog_with_newsletter') && BLOG_HINT.test(p))))
    .sort(byPriority)
    .slice(0, 2);
  for (const p of tests) add(p);

  return picked;
}

export function extractEnvExampleKeys(content: string): string[] {
  const keys = new Set<string>();
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(MIDAS_[A-Z0-9_]+)\s*=/);
    if (match) keys.add(match[1]);
  }
  return Array.from(keys).sort();
}

export function classifySnapshot(path: string, content: string, sha: string, truncated: boolean): RepoFileSnapshot {
  const matches = detectMarkers(content);
  const lower = path.toLowerCase();
  let kind: RepoFileSnapshot['kind'];
  if (lower === 'package.json') kind = 'config';
  else if (isIntegrationTestPath(path)) kind = 'test';
  else if (matches.length > 0) kind = 'existing-integration';
  else kind = 'entry';
  return { path, content, sha, kind, matches, truncated };
}

export function buildRepoContext(input: {
  framework?: string;
  packageManager: string;
  testRunner: string | null;
  relevantFiles: RepoFileSnapshot[];
  envExampleKeys: string[];
  totalPaths: number;
  treeTruncated: boolean;
}): RepoContext {
  const existingImplementation = input.relevantFiles
    .filter((f) => f.matches.length > 0)
    .map((f) => ({ path: f.path, kind: f.kind, matches: f.matches }));
  const existingIntegrationPaths = existingImplementation.map((f) => f.path);
  const updateEligiblePaths = input.relevantFiles
    .filter((f) => f.kind !== 'config' && !f.truncated && f.path.toLowerCase() !== 'package.json')
    .map((f) => f.path);
  const framework = input.framework || detectFramework(input.relevantFiles.map((f) => f.path));
  return {
    framework,
    packageManager: input.packageManager,
    testRunner: input.testRunner,
    existingIntegrationPaths,
    existingImplementation,
    relevantFiles: input.relevantFiles,
    updateEligiblePaths,
    envExampleKeys: input.envExampleKeys,
    totalPaths: input.totalPaths,
    treeTruncated: input.treeTruncated,
  };
}

export function contextPromptSummary(context: RepoContext, maxCharsPerFile = 1800): string {
  const lines: string[] = [];
  lines.push(`Framework: ${context.framework}`);
  lines.push(`Package manager: ${context.packageManager}`);
  lines.push(`Test runner: ${context.testRunner || 'none detected'}`);
  lines.push(`Repository files indexed: ${context.totalPaths}${context.treeTruncated ? ' (tree truncated by GitHub)' : ''}`);
  if (context.envExampleKeys.length > 0) {
    lines.push(`Known MIDAS env variable names from .env.example (values are never read): ${context.envExampleKeys.join(', ')}`);
  }
  if (context.existingImplementation.length > 0) {
    lines.push('Existing MIDAS references detected:');
    for (const item of context.existingImplementation) {
      lines.push(`- ${item.path}: ${item.matches.join(', ')}`);
    }
  } else {
    lines.push('No existing MIDAS integration references were detected in the inspected files.');
  }
  lines.push('Relevant files inspected (bounded context):');
  for (const file of context.relevantFiles) {
    const body = file.content.length > maxCharsPerFile
      ? `${file.content.slice(0, maxCharsPerFile)}\n... [truncated for planning; full file available when updating]`
      : file.content;
    lines.push(`--- ${file.path} (${file.kind}, sha ${file.sha}) ---\n${body}`);
  }
  return lines.join('\n');
}
