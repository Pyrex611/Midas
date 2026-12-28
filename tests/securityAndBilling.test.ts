import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';

vi.mock('../server/lib/prisma', () => ({ default: {} }));
import {
  isPrivateIpAddress,
  isPrivateOrLocalHostname,
  assertSafePublicUrl,
} from '../server/lib/ssrfGuard';
import { sanitizeCsvCell } from '../server/lib/csv';
import {
  generateApiKey,
  generatePublishableKey,
  verifyApiKey,
} from '../server/lib/apiKeys';
import { isOriginAllowed } from '../server/middleware/apiKeyAuth.middleware';
import { DodoService } from '../server/services/billing/dodo.service';
import { AuthEmailHookService } from '../server/services/authEmailHook.service';
import { WebhooksService } from '../server/services/webhooks.service';
import { MidasClient } from '../packages/client/src/index';

describe('SSRF Guard & Private IP Filtering', () => {
  it('blocks loopback, link-local, AWS/GCP metadata, and RFC-1918 ranges', () => {
    expect(isPrivateIpAddress('127.0.0.1')).toBe(true);
    expect(isPrivateIpAddress('10.0.0.5')).toBe(true);
    expect(isPrivateIpAddress('172.16.0.1')).toBe(true);
    expect(isPrivateIpAddress('192.168.1.10')).toBe(true);
    expect(isPrivateIpAddress('169.254.169.254')).toBe(true);
    expect(isPrivateIpAddress('::1')).toBe(true);
    expect(isPrivateIpAddress('fc00::1')).toBe(true);
    expect(isPrivateIpAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIpAddress('::ffff:7f00:1')).toBe(true);
    expect(isPrivateIpAddress('::7f00:1')).toBe(true);
    expect(isPrivateIpAddress('fec0::1')).toBe(true);
    expect(isPrivateIpAddress('ff02::1')).toBe(true);
    expect(isPrivateIpAddress('64:ff9b::7f00:1')).toBe(true);
    expect(isPrivateIpAddress('2002:7f00:1::')).toBe(true);
    expect(isPrivateIpAddress('8.8.8.8')).toBe(false);
    expect(isPrivateIpAddress('1.1.1.1')).toBe(false);
    expect(isPrivateIpAddress('2001:4860:4860::8888')).toBe(false);
    expect(isPrivateIpAddress('2606:4700:4700::1111')).toBe(false);
  });

  it('rejects localhost, .internal, and non-HTTP schemes', async () => {
    expect(isPrivateOrLocalHostname('localhost')).toBe(true);
    expect(isPrivateOrLocalHostname('metadata.google.internal')).toBe(true);
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(assertSafePublicUrl('http://127.0.0.1/admin')).rejects.toThrow();
  });
});

describe('CSV Formula-Injection Sanitizer', () => {
  it('neutralizes formula prefixes while preserving safe values and quotes', () => {
    expect(sanitizeCsvCell(`=cmd|'/C calc'!A0`)).toBe(`"'=cmd|'/C calc'!A0"`);
    expect(sanitizeCsvCell('+1-555-0100')).toBe(`"'+1-555-0100"`);
    expect(sanitizeCsvCell('-SUM(A1:A2)')).toBe(`"'-SUM(A1:A2)"`);
    expect(sanitizeCsvCell('@mention')).toBe(`"'@mention"`);
    expect(sanitizeCsvCell('Alex "Midas" Mercer')).toBe(`"Alex ""Midas"" Mercer"`);
  });
});

describe('API Keys & Publishable Origin Pinning', () => {
  it('generates and verifies secret and publishable keys cleanly', () => {
    const { plaintextKey, keyHash } = generateApiKey('midas');
    expect(plaintextKey.startsWith('midas_live_')).toBe(true);
    expect(verifyApiKey(plaintextKey, keyHash)).toBe(true);
    expect(verifyApiKey(`${plaintextKey}tamper`, keyHash)).toBe(false);

    const pk = generatePublishableKey();
    expect(pk.startsWith('midas_pk_')).toBe(true);
  });

  it('rejects missing Origin/Referer when allowedOrigins is configured', () => {
    const reqNoOrigin = { headers: {} } as any;
    expect(isOriginAllowed(reqNoOrigin, [])).toBe(true);
    expect(isOriginAllowed(reqNoOrigin, ['https://app.acme.com'])).toBe(false);

    const reqAllowed = { headers: { origin: 'https://sub.webflow.io' } } as any;
    expect(isOriginAllowed(reqAllowed, ['https://*.webflow.io'])).toBe(true);

    const reqBlocked = { headers: { origin: 'https://evil.com' } } as any;
    expect(isOriginAllowed(reqBlocked, ['https://app.acme.com'])).toBe(false);
  });
});

describe('Cryptographic Webhook Signature Verifiers', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it('verifies outbound MidasClient HMAC signatures and rejects stale/tampered payloads', () => {
    const secret = 'whsec_test_secret_123';
    const rawBody = JSON.stringify({ event: 'gong.subscribed', data: { email: 'a@b.com' } });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

    expect(MidasClient.verifyWebhookSignature(rawBody, `t=${ts},v1=${sig}`, secret)).toBe(true);
    expect(MidasClient.verifyWebhookSignature(`${rawBody} `, `t=${ts},v1=${sig}`, secret)).toBe(false);
    expect(MidasClient.verifyWebhookSignature(rawBody, `t=${ts - 600},v1=${sig}`, secret)).toBe(false);
  });

  it('verifies Dodo Payments Standard Webhooks signatures', () => {
    const rawSecretBytes = Buffer.from('super-secret-dodo-key-32-bytes!!');
    const whsec = `whsec_${rawSecretBytes.toString('base64')}`;
    process.env.DODO_PAYMENTS_WEBHOOK_SECRET = whsec;

    const dodo = new DodoService();
    const msgId = 'msg_123';
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ type: 'subscription.active' });
    const expectedB64 = crypto
      .createHmac('sha256', rawSecretBytes)
      .update(`${msgId}.${ts}.${body}`)
      .digest('base64');

    expect(
      dodo.verifyWebhookSignature(body, {
        webhookId: msgId,
        webhookTimestamp: ts,
        webhookSignature: `v1,${expectedB64}`,
      })
    ).toBe(true);
    expect(
      dodo.verifyWebhookSignature(body, {
        webhookId: msgId,
        webhookTimestamp: ts,
        webhookSignature: 'v1,invalidSignature',
      })
    ).toBe(false);
  });

  it('verifies Supabase Auth Email Hook Standard Webhooks signatures', () => {
    const secretBytes = Buffer.from('supabase-hook-secret-bytes-12345');
    process.env.SUPABASE_SEND_EMAIL_HOOK_SECRET = `v1,whsec_${secretBytes.toString('base64')}`;

    const hook = new AuthEmailHookService();
    const id = 'hook_evt_1';
    const ts = String(Math.floor(Date.now() / 1000));
    const raw = JSON.stringify({ user: { email: 'test@example.com' } });
    const sig = crypto.createHmac('sha256', secretBytes).update(`${id}.${ts}.${raw}`).digest('base64');

    expect(
      hook.verifySignature(raw, {
        'webhook-id': id,
        'webhook-timestamp': ts,
        'webhook-signature': `v1,${sig}`,
      })
    ).toBe(true);
  });

  it('verifies Mailgun HMAC-SHA256 webhook signatures with global and custom signing keys', () => {
    process.env.MAILGUN_WEBHOOK_KEY = 'mg-global-key';
    const wh = new WebhooksService();
    const ts = String(Math.floor(Date.now() / 1000));
    const token = 'randomtoken';

    const globalSig = crypto.createHmac('sha256', 'mg-global-key').update(ts + token).digest('hex');
    expect(wh.verifyMailgunSignature(ts, token, globalSig)).toBe(true);
    expect(wh.verifyMailgunSignature(ts, token, 'bad')).toBe(false);

    const staleTs = String(Math.floor(Date.now() / 1000) - 16 * 60);
    const staleSig = crypto.createHmac('sha256', 'mg-global-key').update(staleTs + token).digest('hex');
    expect(wh.verifyMailgunSignature(staleTs, token, staleSig)).toBe(false);

    const customKey = 'mg-byo-custom-key';
    const customSig = crypto.createHmac('sha256', customKey).update(ts + token).digest('hex');
    expect(wh.verifyMailgunSignature(ts, token, customSig, customKey)).toBe(true);
  });
});