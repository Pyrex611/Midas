import crypto from 'node:crypto';
import type { IntegrationPreset } from '../services/billing/plans';
import type { IntegrationFileOperation } from './prPathPolicy';

export interface IntegrationPlanFile {
  path: string;
  operation: IntegrationFileOperation;
  baseSha?: string | null;
  codeHash: string;
}

export interface IntegrationPlanPayload {
  v: 1;
  userId: string;
  repoFullName: string;
  baseBranch: string;
  preset: IntegrationPreset;
  files: IntegrationPlanFile[];
  exp: number;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000;

function tokenError(message: string, status = 400): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

function signingSecret(): string {
  const secret = process.env.ENCRYPTION_KEY || process.env.CRON_SECRET;
  if (!secret) throw tokenError('Integration plan signing is not configured on this server', 503);
  return secret;
}

export function integrationCodeHash(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function codeDigest(code: string): string {
  return integrationCodeHash(code);
}

function comparisonFiles(files: Array<{ path: string; operation?: IntegrationFileOperation; baseSha?: string | null; codeHash?: string; code?: string }>): IntegrationPlanFile[] {
  return files.map((f) => ({
    path: String(f.path || '').toLowerCase(),
    operation: f.operation === 'update' ? 'update' : 'create',
    baseSha: f.operation === 'update' ? f.baseSha || null : null,
    codeHash: f.codeHash || codeDigest(String(f.code || '')),
  }));
}

export function signIntegrationPlan(
  payload: Omit<IntegrationPlanPayload, 'v' | 'exp'>,
  now = Date.now(),
  ttlMs = DEFAULT_TTL_MS
): string {
  const body = Buffer.from(
    JSON.stringify({ v: 1, ...payload, exp: now + ttlMs } satisfies IntegrationPlanPayload)
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyIntegrationPlan(
  token: string,
  expected: {
    userId: string;
    repoFullName: string;
    baseBranch: string;
    preset: IntegrationPreset;
    files: Array<{ path: string; operation?: IntegrationFileOperation; baseSha?: string | null; code?: string }>;
  },
  now = Date.now()
): IntegrationPlanPayload {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    throw tokenError('A valid integration plan token is required to open a pull request. Re-run the plan.', 400);
  }
  const [body, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', signingSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig || '');
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    throw tokenError('Integration plan token is invalid. Re-run the plan.');
  }

  let parsed: IntegrationPlanPayload;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw tokenError('Integration plan token is unreadable. Re-run the plan.');
  }
  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.files)) {
    throw tokenError('Integration plan token has an unsupported format. Re-run the plan.');
  }
  if (!Number.isFinite(parsed.exp) || parsed.exp < now) {
    throw tokenError('Integration plan expired. Re-run the plan to review fresh files.');
  }
  if (
    parsed.userId !== expected.userId ||
    parsed.repoFullName.toLowerCase() !== expected.repoFullName.toLowerCase() ||
    parsed.baseBranch !== expected.baseBranch ||
    parsed.preset !== expected.preset
  ) {
    throw tokenError('Integration plan does not match this repository, branch, plan, or preset. Re-run the plan.');
  }

  const actual = comparisonFiles(expected.files);
  const planned = comparisonFiles(parsed.files);
  if (actual.length !== planned.length) {
    throw tokenError('Files submitted differ from the reviewed integration plan. Re-run the plan.');
  }
  for (let i = 0; i < planned.length; i++) {
    const a = actual[i];
    const p = planned[i];
    if (a.path !== p.path || a.operation !== p.operation || (a.baseSha || null) !== (p.baseSha || null) || a.codeHash !== p.codeHash) {
      throw tokenError('Files submitted differ from the reviewed integration plan. Re-run the plan.');
    }
  }
  return parsed;
}
