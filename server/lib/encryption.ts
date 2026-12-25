import crypto from 'crypto';
import { logger } from '../config/logger';

const ALGORITHM = 'aes-256-gcm';
const FORMAT_PREFIX = 'v1:';

/**
 * Ciphertext format: `v1:<ivHex>:<authTagHex>:<ciphertextHex>`.
 * `v1` is the envelope version; the key that produced it is tried in order from
 * ENCRYPTION_KEYS (comma-separated, newest first) or ENCRYPTION_KEY. Legacy
 * unprefixed values are still accepted so rotation is non-breaking.
 *
 * ENCRYPTION_KEY is checked lazily here (not in env.ts) so a missing key only
 * affects BYO-Mailgun-key storage, not the whole app.
 */
function parseKey(raw: string | undefined, label: string): Buffer | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (trimmed.length < 64 || !/^[0-9a-fA-F]+$/.test(trimmed)) {
    throw new Error(`${label} must be at least 64 hex characters. Generate one with: openssl rand -hex 32`);
  }
  return Buffer.from(trimmed.slice(0, 64), 'hex');
}

function getKeys(): Buffer[] {
  const keys: Buffer[] = [];
  const list = process.env.ENCRYPTION_KEYS?.split(',').map((k) => k.trim()).filter(Boolean) ?? [];
  if (list.length > 0) {
    list.forEach((raw, index) => {
      const key = parseKey(raw, `ENCRYPTION_KEYS[${index}]`);
      if (key) keys.push(key);
    });
  } else {
    const primary = parseKey(process.env.ENCRYPTION_KEY, 'ENCRYPTION_KEY');
    if (primary) keys.push(primary);
  }
  const previous = parseKey(process.env.ENCRYPTION_KEY_PREVIOUS, 'ENCRYPTION_KEY_PREVIOUS');
  if (previous) keys.push(previous);

  if (keys.length === 0) {
    throw new Error(
      'ENCRYPTION_KEY is not set (or too short) — required to store a per-domain Mailgun key. ' +
      'Generate one with: openssl rand -hex 32'
    );
  }
  return keys;
}

function decryptWithKey(key: Buffer, ivHex: string, authTagHex: string, dataHex: string): string {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

export function encrypt(plaintext: string): string {
  const [key] = getKeys();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${FORMAT_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decrypt(payload: string): string {
  const body = payload.startsWith(FORMAT_PREFIX) ? payload.slice(FORMAT_PREFIX.length) : payload;
  const [ivHex, authTagHex, dataHex] = body.split(':');
  if (!ivHex || !authTagHex || !dataHex) throw new Error('Malformed encrypted payload');

  const keys = getKeys();
  let lastError: unknown;
  for (const key of keys) {
    try {
      return decryptWithKey(key, ivHex, authTagHex, dataHex);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not decrypt payload');
}

/** Returns null instead of throwing — for read paths where a missing/bad key should degrade, not crash. */
export function tryDecrypt(payload: string | null | undefined): string | null {
  if (!payload) return null;
  try {
    return decrypt(payload);
  } catch (error) {
    logger.error({ error }, 'Failed to decrypt stored value — ENCRYPTION_KEY may have changed');
    return null;
  }
}
