import crypto from 'node:crypto';
import { Client } from 'pg';

export interface DbProbe {
  ready: boolean;
  reason: string;
  url: string;
}

export async function probeIntegrationDatabase(): Promise<DbProbe> {
  const required = process.env.INTEGRATION_DB_REQUIRED === '1';
  const url =
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL_POOLED ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    '';

  if (!url) {
    if (required) throw new Error('Integration tests require DATABASE_URL');
    return { ready: false, reason: 'DATABASE_URL not set', url };
  }

  const client = new Client({ connectionString: url, connectionTimeoutMillis: 1_500 });
  try {
    await client.connect();
    const result = await client.query(`
      SELECT
        to_regclass('public.users') IS NOT NULL AS has_users,
        to_regclass('public."ToolApproval"') IS NOT NULL AS has_tool_approval
    `);
    if (!result.rows[0]?.has_users || !result.rows[0]?.has_tool_approval) {
      if (required) throw new Error('Integration database is reachable but migrations are not applied');
      return { ready: false, reason: 'database is reachable but migrations are not applied', url };
    }
    return { ready: true, reason: 'ok', url };
  } catch (err: any) {
    if (required) {
      throw new Error(`Integration database is not reachable: ${err?.message || err}`);
    }
    return { ready: false, reason: err?.message || 'database unreachable', url };
  } finally {
    await client.end().catch(() => {});
  }
}

export function uniqueSuffix(prefix = 'it'): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export async function createTestUser(prisma: any, prefix = 'it') {
  const suffix = uniqueSuffix(prefix);
  const email = `${suffix}@example.test`;
  const user = await prisma.user.create({
    data: { email, name: `Integration ${prefix}` },
    select: { id: true, email: true, isAdmin: true },
  });
  return { user, suffix, email };
}

export async function createTestApiKey(prisma: any, userId: string, scopes: string[] = ['*']) {
  const plaintextKey = `midas_live_${crypto.randomBytes(32).toString('hex')}`;
  const keyPrefix = plaintextKey.slice(0, 19);
  const keyHash = crypto.createHash('sha256').update(plaintextKey).digest('hex');
  const key = await prisma.apiKey.create({
    data: { userId, label: 'integration-test', keyPrefix, keyHash, scopes },
    select: { id: true, keyPrefix: true },
  });
  return { plaintextKey, key };
}

export function inboundTokenFor(domainId: string): string {
  const secret = process.env.ENCRYPTION_KEY || process.env.CRON_SECRET || '';
  return crypto.createHmac('sha256', secret).update(`inbound:${domainId}`).digest('hex');
}

export async function waitFor<T>(
  check: () => Promise<T | null | undefined | false>,
  timeoutMs = 5_000,
  intervalMs = 100
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw lastError || new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}
