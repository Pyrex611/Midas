import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// @ts-ignore -- plain ESM script under scripts/
import {
  checkMigrationFolders,
  validateMigrationSql,
  SNAPSHOT_PATH,
  LEGACY_BASELINE_CUTOFF,
} from '../scripts/check-migrations.mjs';

describe('migration safety', () => {
  it('validates every migration folder and the saved schema snapshot', () => {
    const result = checkMigrationFolders();
    expect(result.problems).toEqual([]);
    expect(result.folders.length).toBeGreaterThanOrEqual(29);
    expect(result.folders).toContain(LEGACY_BASELINE_CUTOFF);
  });

  it('rejects non-idempotent release migration SQL', () => {
    const folder = '20991231000000_example';
    expect(validateMigrationSql(folder, '')).toContain(`${folder}: migration.sql is empty`);
    expect(validateMigrationSql(folder, 'CREATE TABLE "Thing" ("id" TEXT);')).toContain(
      `${folder}: CREATE TABLE must use IF NOT EXISTS`
    );
    expect(validateMigrationSql(folder, 'CREATE INDEX "thing_idx" ON "Thing"("id");')).toContain(
      `${folder}: CREATE INDEX must use IF NOT EXISTS`
    );
    expect(validateMigrationSql(folder, 'ALTER TABLE "Thing" ADD COLUMN "x" TEXT;')).toContain(
      `${folder}: ADD COLUMN must use IF NOT EXISTS`
    );
    expect(validateMigrationSql(folder, 'ALTER TABLE "Thing" ADD CONSTRAINT "fk" FOREIGN KEY ("x") REFERENCES "Other"("id");')).toContain(
      `${folder}: ADD CONSTRAINT must be guarded by a duplicate-object or pg_constraint check`
    );
    expect(validateMigrationSql(folder, 'DROP TABLE "Thing";')).toContain(
      `${folder}: DROP must use IF EXISTS`
    );
  });

  it('accepts idempotent release migration patterns', () => {
    const sql = `
      CREATE TABLE IF NOT EXISTS "Thing" ("id" TEXT PRIMARY KEY);
      CREATE UNIQUE INDEX IF NOT EXISTS "thing_id_key" ON "Thing"("id");
      ALTER TABLE "Thing" ADD COLUMN IF NOT EXISTS "x" TEXT;
      DO $$ BEGIN
        ALTER TABLE "Thing" ADD CONSTRAINT "fk" FOREIGN KEY ("id") REFERENCES "Other"("id");
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `;
    expect(validateMigrationSql('20991231000000_example', sql)).toEqual([]);
  });

  it('keeps the saved snapshot in sync with new tables', () => {
    const snapshot = fs.readFileSync(SNAPSHOT_PATH, 'utf8');
    expect(snapshot).toContain('CREATE TABLE "users"');
    expect(snapshot).toContain('CREATE TABLE "McpOAuthConsentRequest"');
    const schema = fs.readFileSync(path.resolve('prisma/schema.prisma'), 'utf8');
    expect(schema).toContain('model McpOAuthConsentRequest');
  });
});
