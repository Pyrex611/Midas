#!/usr/bin/env node
/**
 * Migration safety checks.
 *
 * Static: every migration folder has SQL and every post-cutoff migration is idempotent.
 * Database (when PostgreSQL is reachable; required in CI):
 *   1. Replays post-cutoff migrations against the saved schema snapshot, then replays
 *      them a second time to prove the SQL is idempotent.
 *   2. Rebuilds an empty database through the production baseline path
 *      (`baseline-migrations.js --auto` + `prisma migrate deploy`) and verifies all
 *      migrations are recorded as applied.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
export const MIGRATIONS_DIR = path.join(ROOT, 'prisma', 'migrations');
export const SNAPSHOT_PATH = path.join(ROOT, 'tests', 'fixtures', 'migrations', 'schema-snapshot.sql');
export const LEGACY_BASELINE_CUTOFF = '20260926000000_add_domain_route_id';

function stripComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
}

export function listMigrationFolders(migrationsDir = MIGRATIONS_DIR) {
  return fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function validateMigrationSql(folder, sql) {
  const problems = [];
  if (!sql.trim()) problems.push(`${folder}: migration.sql is empty`);

  const release = folder > LEGACY_BASELINE_CUTOFF;
  if (release) {
    const clean = stripComments(sql);
    const duplicateGuard = /EXCEPTION\s+WHEN\s+duplicate_object/i.test(sql);
    const checks = [
      [/CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE TABLE must use IF NOT EXISTS', false],
      [/CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS|CONCURRENTLY\s+IF\s+NOT\s+EXISTS)/i, 'CREATE INDEX must use IF NOT EXISTS', false],
      [/ALTER\s+TABLE\s+[^;]*?\bADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS)/i, 'ADD COLUMN must use IF NOT EXISTS', false],
      [/CREATE\s+TYPE\s+(?!IF\s+NOT\s+EXISTS)/i, 'CREATE TYPE must use IF NOT EXISTS', duplicateGuard],
      [/\bDROP\s+(?:TABLE|INDEX|COLUMN|CONSTRAINT|TYPE)\s+(?!IF\s+EXISTS)/i, 'DROP must use IF EXISTS', false],
    ];
    for (const [pattern, message, allowedByDuplicateGuard] of checks) {
      if (allowedByDuplicateGuard && duplicateGuard) continue;
      if (pattern.test(clean)) problems.push(`${folder}: ${message}`);
    }
    const addConstraint = /\bADD\s+CONSTRAINT\b/i.test(clean);
    const constraintGuarded =
      duplicateGuard || /IF\s+NOT\s+EXISTS\s*\([\s\S]*?pg_constraint/i.test(sql);
    if (addConstraint && !constraintGuarded) {
      problems.push(`${folder}: ADD CONSTRAINT must be guarded by a duplicate-object or pg_constraint check`);
    }
  }
  return problems;
}

export function checkMigrationFolders(migrationsDir = MIGRATIONS_DIR) {
  const folders = listMigrationFolders(migrationsDir);
  const problems = [];
  if (!folders.length) problems.push('No migration folders found');
  if (!folders.includes(LEGACY_BASELINE_CUTOFF)) {
    problems.push(`Legacy baseline cutoff migration missing: ${LEGACY_BASELINE_CUTOFF}`);
  }
  for (const folder of folders) {
    const sqlPath = path.join(migrationsDir, folder, 'migration.sql');
    if (!fs.existsSync(sqlPath)) {
      problems.push(`${folder}: migration.sql missing`);
      continue;
    }
    problems.push(...validateMigrationSql(folder, fs.readFileSync(sqlPath, 'utf8')));
  }
  const lockPath = path.join(migrationsDir, 'migration_lock.toml');
  if (!fs.existsSync(lockPath) || !/provider\s*=\s*"postgresql"/.test(fs.readFileSync(lockPath, 'utf8'))) {
    problems.push('migration_lock.toml must declare provider = "postgresql"');
  }
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    problems.push('Saved schema snapshot fixture is missing');
  } else {
    const snapshot = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
    if (!/CREATE TABLE "users"/.test(snapshot) || !/McpOAuthConsentRequest/.test(snapshot)) {
      problems.push('Saved schema snapshot appears stale or incomplete');
    }
  }
  return { folders, problems };
}

function resolveBaseUrl() {
  let url =
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL_POOLED ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL;
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (
      (parsed.hostname.includes('pooler.supabase.com') || parsed.hostname.includes('pooler.supabase.co')) &&
      parsed.port === '6543'
    ) {
      parsed.port = '5432';
    }
    url = parsed.toString();
  } catch {}
  return url;
}

function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}

async function withClient(url, fn) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 8_000 });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

function urlForDatabase(baseUrl, database) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function runNodeTool(script, args, env) {
  execFileSync(process.execPath, [path.join(ROOT, script), ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'pipe',
    encoding: 'utf8',
  });
}

function runPrisma(args, env) {
  const cli = path.join(ROOT, 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(process.execPath, [cli, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'pipe',
    encoding: 'utf8',
  });
}

export async function runDatabaseChecks(baseUrl) {
  const maintenanceUrl = urlForDatabase(baseUrl, 'postgres');
  const suffix = `${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const snapDb = `midas_mig_snap_${suffix}`;
  const emptyDb = `midas_mig_empty_${suffix}`;
  const snapshotSql = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
  const folders = listMigrationFolders();
  const releaseFolders = folders.filter((name) => name > LEGACY_BASELINE_CUTOFF);
  const results = [];

  await withClient(maintenanceUrl, async (admin) => {
    await admin.query(`CREATE DATABASE ${quoteIdent(snapDb)}`);
    await admin.query(`CREATE DATABASE ${quoteIdent(emptyDb)}`);
  });

  try {
    // 1. Saved-snapshot replay + idempotency.
    const snapUrl = urlForDatabase(baseUrl, snapDb);
    await withClient(snapUrl, async (client) => {
      await client.query(snapshotSql);
      for (const folder of releaseFolders) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
        await client.query(sql);
      }
      results.push(`snapshot replay applied ${releaseFolders.length} release migration(s)`);
      for (const folder of releaseFolders) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
        await client.query(sql);
      }
      results.push(`snapshot idempotency re-applied ${releaseFolders.length} release migration(s)`);
      const tableCount = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
      );
      if (tableCount.rows[0].cnt < 10) {
        throw new Error(`Snapshot replay produced only ${tableCount.rows[0].cnt} public tables`);
      }
    });

    // 2. Empty database rebuild through the production baseline path.
    const emptyUrl = urlForDatabase(baseUrl, emptyDb);
    const env = {
      DATABASE_URL: emptyUrl,
      POSTGRES_URL_NON_POOLING: emptyUrl,
      DIRECT_URL: emptyUrl,
      DATABASE_URL_POOLED: emptyUrl,
    };
    delete env.POSTGRES_URL;
    runNodeTool('scripts/baseline-migrations.js', ['--auto'], env);
    runPrisma(['migrate', 'deploy'], env);

    await withClient(emptyUrl, async (client) => {
      const applied = await client.query(
        `SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
      );
      const appliedNames = new Set(applied.rows.map((row) => row.migration_name));
      const missing = folders.filter((folder) => !appliedNames.has(folder));
      if (missing.length) {
        throw new Error(`Empty rebuild missing applied migrations: ${missing.join(', ')}`);
      }
      const probe = await client.query(
        `SELECT to_regclass('public.users') IS NOT NULL AS users, to_regclass('public."McpOAuthConsentRequest"') IS NOT NULL AS consent`
      );
      if (!probe.rows[0].users || !probe.rows[0].consent) {
        throw new Error('Empty rebuild finished without expected core tables');
      }
    });
    results.push(`empty database rebuilt and recorded ${folders.length} migration(s)`);
  } finally {
    for (const db of [snapDb, emptyDb]) {
      await withClient(maintenanceUrl, async (admin) => {
        await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [db]
        );
        await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(db)}`);
      }).catch(() => {});
    }
  }
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const staticResult = checkMigrationFolders();
  if (staticResult.problems.length) {
    console.error('Migration static checks failed:');
    for (const problem of staticResult.problems) console.error(`  - ${problem}`);
    return 1;
  }
  console.log(`Static migration checks passed (${staticResult.folders.length} folders).`);

  if (argv.includes('--static-only')) return 0;

  const baseUrl = resolveBaseUrl();
  if (!baseUrl) {
    if (process.env.CI) {
      console.error('CI requires a PostgreSQL DATABASE_URL for migration replay checks.');
      return 1;
    }
    console.log('No DATABASE_URL set; skipping database replay checks.');
    return 0;
  }

  try {
    const results = await runDatabaseChecks(baseUrl);
    for (const line of results) console.log(`  ✓ ${line}`);
    console.log('Migration database checks passed.');
    return 0;
  } catch (err) {
    if (!process.env.CI && /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|timeout/i.test(String(err?.message || err))) {
      console.warn(`PostgreSQL unreachable locally; skipping database replay checks (${err.message}).`);
      return 0;
    }
    console.error('Migration database checks failed:', err?.message || err);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => process.exit(code));
}
