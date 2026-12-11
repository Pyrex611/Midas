import { describe, it, expect } from 'vitest';
import { Webhook } from 'svix';

describe('per-domain Resend verification', () => {
  const secret = 'whsec_' + Buffer.from('a-test-signing-secret-1234567890').toString('base64');
  const payload = JSON.stringify({ type: 'email.bounced' });
  const sign = (s: string) => {
    const id = 'msg_1', ts = String(Math.floor(Date.now() / 1000));
    return { 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': new Webhook(s).sign(id, new Date(Number(ts) * 1000), payload) };
  };
  it('accepts a payload signed with the domain secret', () => {
    expect(() => new Webhook(secret).verify(payload, sign(secret))).not.toThrow();
  });
  it('rejects a payload signed with a different account secret', () => {
    const other = 'whsec_' + Buffer.from('another-account-secret-0987654321').toString('base64');
    expect(() => new Webhook(secret).verify(payload, sign(other))).toThrow();
  });
});
