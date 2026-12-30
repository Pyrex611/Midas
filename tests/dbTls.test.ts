import { rootCertificates } from 'node:tls';
import { describe, it, expect } from 'vitest';
import { buildDatabaseSslConfig } from '../server/lib/dbTls';

const CA_PEM = '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----';

describe('buildDatabaseSslConfig', () => {
  it('keeps full verification for Neon and generic Postgres without a custom CA', () => {
    expect(buildDatabaseSslConfig('neon', undefined)).toEqual({ rejectUnauthorized: true });
    expect(buildDatabaseSslConfig('postgres', '')).toEqual({ rejectUnauthorized: true });
  });

  it('keeps Supabase encrypted but unverified until DATABASE_SSL_CA is configured', () => {
    expect(buildDatabaseSslConfig('supabase', undefined)).toEqual({ rejectUnauthorized: false });
    expect(buildDatabaseSslConfig('supabase', '   ')).toEqual({ rejectUnauthorized: false });
  });

  it('verifies against DATABASE_SSL_CA, accepting escaped newlines from env panels', () => {
    const escaped = CA_PEM.replace(/\n/g, '\\n');
    const ssl = buildDatabaseSslConfig('supabase', escaped);
    expect(ssl.rejectUnauthorized).toBe(true);
    expect(ssl.ca).toEqual([...rootCertificates, CA_PEM]);
  });
});
