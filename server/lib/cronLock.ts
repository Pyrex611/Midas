import prisma from './prisma';
import { logger } from '../config/logger';

const STALE_LOCK_MINUTES = 10;

export type CronJobName = 'queue' | 'leads' | 'followups' | 'newsletter' | 'sequences' | 'snapshots' | 'imap';
export type LockName = CronJobName | `send:${string}`;

/**
 * Claims the named job lock in one atomic statement. Fails CLOSED: if the
 * database cannot be reached we cannot prove the job is not already running,
 * so this run is skipped instead of risking two concurrent senders.
 */
export async function acquireCronLock(name: LockName): Promise<boolean> {
  try {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      INSERT INTO "CronLock" (name, "locked_at", "updated_at")
      VALUES (${name}, NOW(), NOW())
      ON CONFLICT (name) DO UPDATE
        SET "locked_at" = NOW(), "updated_at" = NOW()
        WHERE "CronLock"."locked_at" IS NULL
           OR "CronLock"."locked_at" < NOW() - INTERVAL '1 minute' * ${STALE_LOCK_MINUTES}
      RETURNING name
    `;
    return rows.length > 0;
  } catch (error) {
    logger.error({ error, name }, 'Failed to acquire cron lock — skipping this run (fail closed)');
    return false;
  }
}

export async function releaseCronLock(name: LockName): Promise<void> {
  try {
    await prisma.cronLock.update({ where: { name }, data: { lockedAt: null } });
  } catch (error) {
    logger.error({ error, name }, 'Failed to release cron lock (will self-heal via staleness check)');
  }
}

export async function withCronLock<T>(name: LockName, fn: () => Promise<T>): Promise<T | { skipped: true }> {
  const claimed = await acquireCronLock(name);
  if (!claimed) {
    logger.info({ name }, 'Cron job already running on another instance — skipping this invocation');
    return { skipped: true };
  }
  try {
    return await fn();
  } finally {
    await releaseCronLock(name);
  }
}
