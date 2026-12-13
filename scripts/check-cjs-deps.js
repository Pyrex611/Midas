#!/usr/bin/env node
/**
 * Fails when server code imports a dependency that is ESM-only, because the production server is compiled to CommonJS
 * and older Node versions cannot require() such packages (this caused a full outage). Reads package metadata, so the
 * result does not depend on the Node version used to run the check.
 */
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const declared = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.devDependencies || {})]);

const used = new Set();
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.ts$/.test(f.name)) {
      for (const m of fs.readFileSync(p, 'utf8').matchAll(/^(?:import\s[^'"\n]*?from\s+|import\s+|.*\brequire\()\s*['"]([^./'"][^'"]*)['"]/gm)) {
        const parts = m[1].split('/'); const name = m[1].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
        if (declared.has(name)) used.add(name);
      }
    }
  }
})(path.join(root, 'server'));

function hasCjsEntry(meta) {
  if (meta.type !== 'module') return true;
  if (typeof meta.main === 'string' && /\.cjs$/.test(meta.main)) return true;
  const hasRequire = (node) => node && typeof node === 'object' && Object.entries(node).some(([k, v]) => k === 'require' || (typeof v === 'object' && hasRequire(v)));
  return hasRequire(meta.exports);
}

let bad = 0;
for (const name of [...used].sort()) {
  let meta;
  try { meta = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')); } catch { continue; }
  if (!hasCjsEntry(meta)) { console.log(`FAIL ${name}@${meta.version}: ESM-only; the CommonJS server build cannot load it on all Node versions. Pin an older CommonJS release or use dynamic import().`); bad++; }
}
console.log(bad ? `${bad} problem(s)` : `OK: ${used.size} server dependencies are loadable by the CommonJS build`);
process.exit(bad ? 1 : 0);
