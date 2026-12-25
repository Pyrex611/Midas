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

function signingSecret(): string {
  const candidates = [
    process.env.ARTIFACT_LINK_SECRET,
    process.env.ENCRYPTION_KEY,
    process.env.ENCRYPTION_KEYS?.split(',')[0],
    process.env.CRON_SECRET,
  ];
  const found = candidates.find((v) => typeof v === 'string' && v.trim().length > 0);
  return (found || 'midas-artifact-link-dev-secret').trim();
}

function sign(body: string): string {
  return crypto.createHmac('sha256', signingSecret()).update(body).digest('base64url');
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
  return `${body}.${sign(body)}`;
}

export function verifyArtifactToken(token: string, opts?: { nowSeconds?: number }): ArtifactTokenPayload | null {
  if (typeof token !== 'string' || !token || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, provided] = parts;
  const expected = sign(body);
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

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

export function hashIp(ip: string | undefined | null): string | null {
  if (!ip) return null;
  return crypto.createHmac('sha256', signingSecret()).update(ip.trim()).digest('hex').slice(0, 32);
}
