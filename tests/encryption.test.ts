import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../server/config/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { encrypt, decrypt, tryDecrypt } from '../server/lib/encryption';

const KEY_A = 'a'.repeat(64);
const KEY_B = 'b'.repeat(64);

const original = { ...process.env };
const setKeyEnv = (values: Record<string, string | undefined>) => {
  delete process.env.ENCRYPTION_KEY;
  delete process.env.ENCRYPTION_KEYS;
  delete process.env.ENCRYPTION_KEY_PREVIOUS;
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};

describe('encryption keyring', () => {
  beforeEach(() => setKeyEnv({ ENCRYPTION_KEY: KEY_A }));
  afterEach(() => { process.env = { ...original }; });

  it('writes a versioned v1 envelope and round-trips', () => {
    const payload = encrypt('re-key-0123456789abcdef');
    expect(payload.startsWith('v1:')).toBe(true);
    expect(payload.split(':')).toHaveLength(4);
    expect(payload).not.toContain('re-key');
    expect(decrypt(payload)).toBe('re-key-0123456789abcdef');
  });

  it('decrypts legacy unprefixed ciphertext produced before v1', () => {
    const current = encrypt('legacy-secret');
    const legacy = current.slice(3);
    expect(decrypt(legacy)).toBe('legacy-secret');
  });

  it('rotates: new writes use the first ENCRYPTION_KEYS entry while previous keys still decrypt', () => {
    const oldCiphertext = encrypt('written-with-a');

    setKeyEnv({ ENCRYPTION_KEYS: `${KEY_B},${KEY_A}` });
    expect(decrypt(oldCiphertext)).toBe('written-with-a');

    const newCiphertext = encrypt('written-with-b');
    expect(decrypt(newCiphertext)).toBe('written-with-b');

    // Dropping the old key makes old ciphertext unreadable, and tryDecrypt degrades to null.
    setKeyEnv({ ENCRYPTION_KEYS: KEY_B });
    expect(() => decrypt(oldCiphertext)).toThrow();
    expect(tryDecrypt(oldCiphertext)).toBeNull();
  });

  it('accepts ENCRYPTION_KEY_PREVIOUS alongside ENCRYPTION_KEY', () => {
    const oldCiphertext = encrypt('from-a');
    setKeyEnv({ ENCRYPTION_KEY: KEY_B, ENCRYPTION_KEY_PREVIOUS: KEY_A });
    expect(decrypt(oldCiphertext)).toBe('from-a');
  });

  it('rejects malformed payloads without leaking details', () => {
    expect(() => decrypt('v1:not-a-valid-envelope')).toThrow('Malformed encrypted payload');
    expect(() => decrypt('v1:00:00:00')).toThrow();
  });
});
