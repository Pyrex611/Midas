#!/usr/bin/env node
/**
 * Boots the COMPILED server exactly as production does (CommonJS, real node_modules) and checks key routes.
 * Catches problems unit tests cannot: ESM-only dependencies, missing files, broken startup code.
 * Usage: npm run build:server && node scripts/smoke-boot.js
 */
const path = require('path');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/smoke';
process.env.CRON_SECRET = process.env.CRON_SECRET || 'smoke-secret';

function findApp() {
  for (const p of ['dist/server/server/app.js', 'dist/server/app.js']) {
    try { require.resolve(path.resolve(p)); return path.resolve(p); } catch { /* try next */ }
  }
  throw new Error('Compiled server not found. Run the server build first.');
}

(async () => {
  const mod = require(findApp());
  const app = mod.default || mod.app || mod;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const checks = [
    ['/api/health', [200]],
    ['/api/public/town-crier/widget.js', [200]],
    ['/pricing', [200]],
    ['/api/campaigns', [401, 403]], // protected routes must refuse anonymous access, not crash
    ['/api/push/public-key', [401, 403]],
    ['/mcp', [200, 401]],
  ];
  let failed = 0;
  for (const [route, ok] of checks) {
    try {
      const res = await fetch(base + route, { method: route === '/mcp' ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: route === '/mcp' ? '{}' : undefined });
      const pass = ok.includes(res.status);
      console.log(`${pass ? 'PASS' : 'FAIL'} ${route} -> ${res.status}`);
      if (!pass) failed++;
    } catch (err) { console.log(`FAIL ${route} -> ${err.message}`); failed++; }
  }
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error('BOOT FAILURE:', err && err.message ? err.message : err); process.exit(1); });
