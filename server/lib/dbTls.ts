import { rootCertificates } from 'node:tls';

export type DatabaseProviderName = 'supabase' | 'neon' | 'postgres';

export interface DatabaseSslConfig {
  rejectUnauthorized: boolean;
  ca?: string[];
}

/**
 * Builds the pg `ssl` options for a remote Postgres host.
 * Supabase database certificates chain to Supabase's own root CA (prod-ca-2021.crt,
 * downloadable from the Supabase dashboard → Database → SSL Configuration), which Node
 * does not trust, so it must be supplied via DATABASE_SSL_CA for full verification.
 */
export function buildDatabaseSslConfig(
  provider: DatabaseProviderName,
  rawCa: string | undefined = process.env.DATABASE_SSL_CA
): DatabaseSslConfig {
  const caPem = String(rawCa || '').replace(/\\n/g, '\n').trim();
  if (caPem) return { rejectUnauthorized: true, ca: [...rootCertificates, caPem] };
  // shortcut: Supabase stays encrypted but unverified until DATABASE_SSL_CA is set; Neon/custom hosts stay verify-full.
  if (provider === 'supabase') return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}
