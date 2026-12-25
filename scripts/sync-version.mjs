#!/usr/bin/env node
/**
 * Single version source: root package.json. Propagates (or --check verifies) the
 * version in every manifest that ships with the product.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const json = (obj) => JSON.stringify(obj, null, 2) + '\n';

const version = readJson('package.json').version;
if (!version) {
  console.error('Root package.json has no version.');
  process.exit(1);
}

const expected = new Map();

for (const rel of ['server.json', 'packages/client/server.json']) {
  const data = readJson(rel);
  data.version = version;
  for (const pkg of data.packages || []) pkg.version = version;
  expected.set(rel, json(data));
}

{
  const rel = 'packages/client/package.json';
  const data = readJson(rel);
  data.version = version;
  expected.set(rel, json(data));
}

{
  const rel = 'packages/python/pyproject.toml';
  const updated = read(rel).replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`);
  expected.set(rel, updated);
}

const check = process.argv.includes('--check');
const stale = [];
for (const [rel, want] of expected) {
  const have = read(rel);
  if (have === want) continue;
  if (check) stale.push(rel);
  else fs.writeFileSync(path.join(root, rel), want);
}

if (check && stale.length > 0) {
  console.error(`Version drift in: ${stale.join(', ')} — run: npm run version:sync`);
  process.exit(1);
}

console.log(check ? `Version ${version} is consistent across ${expected.size} manifests.` : `Synced ${expected.size} manifests to ${version}.`);
