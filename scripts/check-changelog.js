#!/usr/bin/env node
/**
 * Fails CI when routes or MCP tools change without a matching CHANGELOG.md entry.
 * Compares against the PR base branch when available; otherwise falls back to the
 * previous commit and working tree so it is useful locally before committing.
 */
const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const TRIGGER_PATTERNS = [
  /^server\/routes\//,
  /^server\/controllers\//,
  /^server\/registry\/mcp\.json$/,
  /^server\/services\/mcp\.service\.ts$/,
];

function git(args, allowFailure = false) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    if (allowFailure) return '';
    throw err;
  }
}

function refExists(ref) {
  return Boolean(git(['rev-parse', '--verify', '--quiet', ref], true));
}

function resolveBase() {
  const explicit = (process.env.CHANGELOG_BASE || '').trim();
  if (explicit && refExists(explicit)) return explicit;

  const candidates = [];
  if (process.env.GITHUB_BASE_REF) candidates.push(`origin/${process.env.GITHUB_BASE_REF}`);
  candidates.push('origin/vercel', 'origin/main');

  const headSha = git(['rev-parse', 'HEAD'], true);
  for (const candidate of candidates) {
    if (!refExists(candidate)) continue;
    const mergeBase = git(['merge-base', 'HEAD', candidate], true);
    // On a push to the default branch origin/<branch> equals HEAD; compare the
    // pushed commit against its parent instead of an empty range.
    if (mergeBase && mergeBase !== headSha) return mergeBase;
  }

  if (refExists('HEAD~1')) return 'HEAD~1';
  return '';
}

function splitFiles(output) {
  return output ? output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [];
}

const base = resolveBase();
const committedFiles = base ? splitFiles(git(['diff', '--name-only', `${base}...HEAD`], true)) : [];
const stagedFiles = splitFiles(git(['diff', '--cached', '--name-only'], true));
const unstagedFiles = splitFiles(git(['diff', '--name-only'], true));
const changedFiles = Array.from(new Set([...committedFiles, ...stagedFiles, ...unstagedFiles]));

const triggered = changedFiles.filter((file) => TRIGGER_PATTERNS.some((pattern) => pattern.test(file)));

if (triggered.length === 0) {
  console.log('[changelog] No route or MCP tool changes detected; no changelog entry required.');
  process.exit(0);
}

const changelogTouched = changedFiles.includes('CHANGELOG.md');
let addedChangelogLine = false;

if (changelogTouched) {
  const diffs = [];
  if (base) diffs.push(git(['diff', `${base}...HEAD`, '--', 'CHANGELOG.md'], true));
  diffs.push(git(['diff', '--cached', '--', 'CHANGELOG.md'], true));
  diffs.push(git(['diff', '--', 'CHANGELOG.md'], true));
  addedChangelogLine = diffs
    .join('\n')
    .split(/\r?\n/)
    .some((line) => /^\+[^+]/.test(line) && line.slice(1).trim().length > 3);
}

if (!changelogTouched || !addedChangelogLine) {
  console.error(
    `[changelog] Route or MCP tool files changed without a CHANGELOG.md entry:\n` +
      triggered.map((file) => `  - ${file}`).join('\n') +
      `\nAdd a concise line under the current version in CHANGELOG.md and retry.`
  );
  process.exit(1);
}

console.log(`[changelog] Verified CHANGELOG.md entry for ${triggered.length} route/tool file(s).`);
