import { describe, it, expect, vi, afterEach } from 'vitest';
import { BrevoProvider, mapBrevoError } from '../server/services/esp/brevo.provider';

vi.mock('../server/lib/ssrfGuard', () => ({
  safePublicFetch: vi.fn(async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => Uint8Array.from(Buffer.from('pdf-bytes')).buffer,
  })),
}));

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function payload(overrides: any = {}) {
  return {
    domain: null,
    fromEmail: 'alerts@mail.jays.test',
    fromHeader: "Jay's Bistro",
    senderName: "Jay's Bistro",
    to: 'alex@example.test',
    subject: 'Order alert',
    html: '<p>Hello</p>',
    text: 'Hello',
    outboundEmailId: 'txm_1',
    isColdOutreach: false,
    disableTracking: true,
    rawApiKey: 'xkeysib-test-key',
    idempotencyKey: 'idem-1',
    replyTo: 'ops@jays.test',
    tags: ['midas_transactional', 'operational'],
    ...overrides,
  };
}

describe('Brevo ESP provider', () => {
  it('posts the transactional payload to Brevo with api-key auth and returns messageId', async () => {
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url, init });
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: '<brevo-123@mail>', messageIds: ['<brevo-123@mail>'] }) } as any;
    }) as any;
    const provider = new BrevoProvider();
    const res = await provider.send(payload());
    expect(res).toEqual({ success: true, messageId: '<brevo-123@mail>' });
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers['api-key']).toBe('xkeysib-test-key');
    const body = JSON.parse(calls[0].init.body);
    expect(body).toMatchObject({
      sender: { email: 'alerts@mail.jays.test', name: "Jay's Bistro" },
      to: [{ email: 'alex@example.test' }],
      subject: 'Order alert',
      htmlContent: '<p>Hello</p>',
      textContent: 'Hello',
      replyTo: { email: 'ops@jays.test' },
      tags: ['midas_transactional', 'operational'],
    });
    expect(body.headers['X-Midas-Idempotency-Key']).toBe('idem-1');
  });

  it('maps Brevo failures to the stable error taxonomy', async () => {
    const provider = new BrevoProvider();
    global.fetch = vi.fn(async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ message: 'Key not found' }) })) as any;
    await expect(provider.send(payload())).resolves.toMatchObject({ success: false, error: expect.stringMatching(/^auth_failed:/) });

    global.fetch = vi.fn(async () => ({ ok: false, status: 429, text: async () => 'rate limited' })) as any;
    await expect(provider.send(payload())).resolves.toMatchObject({ success: false, error: expect.stringMatching(/^rate_limited:/) });

    global.fetch = vi.fn(async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ message: 'Sender not valid' }) })) as any;
    await expect(provider.send(payload())).resolves.toMatchObject({ success: false, error: expect.stringMatching(/^sender_not_verified:/) });

    expect(mapBrevoError(422, '{"message":"bad recipient"}').code).toBe('recipient_rejected');
    expect(mapBrevoError(500, 'boom').code).toBe('provider_error');
  });

  it('fails fast without an API key and reports timeouts', async () => {
    const provider = new BrevoProvider();
    const noKey = await provider.send(payload({ rawApiKey: undefined }));
    expect(noKey).toMatchObject({ success: false, error: expect.stringMatching(/^auth_failed:/) });

    global.fetch = vi.fn(async () => {
      const err: any = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }) as any;
    await expect(provider.send(payload())).resolves.toMatchObject({ success: false, error: expect.stringMatching(/^timeout:/) });
  });

  it('downloads URL attachments through the SSRF guard and sends them base64-encoded', async () => {
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url, init });
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: '<brevo-att@mail>' }) } as any;
    }) as any;
    const provider = new BrevoProvider();
    const res = await provider.send(payload({ attachments: [{ filename: 'invoice.pdf', url: 'https://files.example.test/invoice.pdf', contentType: 'application/pdf' }] }));
    expect(res).toEqual({ success: true, messageId: '<brevo-att@mail>' });
    const body = JSON.parse(calls[0].init.body);
    expect(body.attachment).toEqual([{ content: Buffer.from('pdf-bytes').toString('base64'), name: 'invoice.pdf' }]);
  });
});
