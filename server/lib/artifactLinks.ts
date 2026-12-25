import crypto from 'crypto';
import { env } from '../config/env';

export interface ArtifactTokenPayload {
  v: 1;
  /** Artifact id (opaque cuid). */
  a: string;
  /** Optional lead id for cold campaigns. */
  l?: string;
  /** Optional newsletter recipient id. */
  r?: string;
  /** Expiry, unix seconds. */
  e: number;
}

const DEFAULT_TTL_SECONDS = 365 * 24 * 60 * 60;

// ARTIFACT_LINK_SECRET is the signing key; ARTIFACT_LINK_SECRETS (comma-separated, newest first)
// keeps older keys valid for verification during rotation.
function signingSecrets(): string[] {
  const configured = [process.env.ARTIFACT_LINK_SECRET, ...(process.env.ARTIFACT_LINK_SECRETS?.split(',') ?? [])]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v));
  if (configured.length > 0) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'ARTIFACT_LINK_SECRET is not set — /r/ smart-link signing requires an explicit secret in production.'
    );
  }
  const fallback = [process.env.ENCRYPTION_KEY, process.env.ENCRYPTION_KEYS?.split(',')[0], process.env.CRON_SECRET]
    .map((v) => v?.trim())
    .find(Boolean);
  return [fallback || 'midas-artifact-link-dev-secret'];
}

function sign(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body).digest('base64url');
}

export function resolvePublicBaseUrl(): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  return 'https://midas.pyrexxai.com';
}

export function createArtifactToken(input: {
  artifactId: string;
  leadId?: string | null;
  recipientId?: string | null;
  ttlSeconds?: number;
  nowSeconds?: number;
}): string {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: ArtifactTokenPayload = {
    v: 1,
    a: input.artifactId,
    e: now + (input.ttlSeconds ?? DEFAULT_TTL_SECONDS),
  };
  if (input.leadId) payload.l = input.leadId;
  if (input.recipientId) payload.r = input.recipientId;
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const [primary] = signingSecrets();
  return `${body}.${sign(body, primary)}`;
}

export function verifyArtifactToken(token: string, opts?: { nowSeconds?: number }): ArtifactTokenPayload | null {
  if (typeof token !== 'string' || !token || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, provided] = parts;
  const a = Buffer.from(provided, 'utf8');
  let matched = false;
  for (const secret of signingSecrets()) {
    const b = Buffer.from(sign(body, secret), 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      matched = true;
      break;
    }
  }
  if (!matched) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<ArtifactTokenPayload>;
    const now = opts?.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (parsed?.v !== 1 || typeof parsed.a !== 'string' || !parsed.a) return null;
    if (typeof parsed.e !== 'number' || parsed.e < now) return null;
    if (parsed.l !== undefined && typeof parsed.l !== 'string') return null;
    if (parsed.r !== undefined && typeof parsed.r !== 'string') return null;
    return parsed as ArtifactTokenPayload;
  } catch {
    return null;
  }
}

export function buildSmartLink(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, '')}/r/${token}`;
}

export interface ArtifactUploadTokenPayload {
  v: 1;
  /** Staging storage path. */
  p: string;
  /** Owning user id. */
  u: string;
  /** Original cleaned filename (never an email). */
  n: string;
  /** Declared content type. */
  m: string;
  /** Maximum allowed bytes. */
  b: number;
  /** Expiry, unix seconds. */
  e: number;
}

const DEFAULT_UPLOAD_TTL_SECONDS = 15 * 60;

export function createArtifactUploadToken(input: {
  path: string;
  userId: string;
  filename: string;
  mimeType: string;
  maxBytes: number;
  ttlSeconds?: number;
  nowSeconds?: number;
}): string {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: ArtifactUploadTokenPayload = {
    v: 1,
    p: input.path,
    u: input.userId,
    n: input.filename,
    m: input.mimeType,
    b: input.maxBytes,
    e: now + (input.ttlSeconds ?? DEFAULT_UPLOAD_TTL_SECONDS),
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const [primary] = signingSecrets();
  return `${body}.${sign(body, primary)}`;
}

export function verifyArtifactUploadToken(token: string, opts?: { nowSeconds?: number }): ArtifactUploadTokenPayload | null {
  if (typeof token !== 'string' || !token || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, provided] = parts;
  const a = Buffer.from(provided, 'utf8');
  let matched = false;
  for (const secret of signingSecrets()) {
    const b = Buffer.from(sign(body, secret), 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      matched = true;
      break;
    }
  }
  if (!matched) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<ArtifactUploadTokenPayload>;
    const now = opts?.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (parsed?.v !== 1) return null;
    if (typeof parsed.p !== 'string' || !parsed.p) return null;
    if (typeof parsed.u !== 'string' || !parsed.u) return null;
    if (typeof parsed.n !== 'string' || !parsed.n) return null;
    if (typeof parsed.m !== 'string' || !parsed.m) return null;
    if (typeof parsed.b !== 'number' || !Number.isFinite(parsed.b) || parsed.b <= 0) return null;
    if (typeof parsed.e !== 'number' || parsed.e < now) return null;
    return parsed as ArtifactUploadTokenPayload;
  } catch {
    return null;
  }
}

export function hashIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  let secret: string;
  try {
    [secret] = signingSecrets();
  } catch {
    // Never fail a redirect because signing is misconfigured; skip the IP hash instead.
    return null;
  }
  return crypto.createHmac('sha256', secret).update(ip.trim()).digest('hex').slice(0, 32);
}
