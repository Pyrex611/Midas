import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRequire } from 'node:module';

const mocks = vi.hoisted(() => ({
  safePublicFetch: vi.fn(),
  tryDecrypt: vi.fn(),
}));

vi.mock('../server/lib/ssrfGuard', () => ({ safePublicFetch: mocks.safePublicFetch }));
vi.mock('../server/lib/encryption', () => ({ tryDecrypt: mocks.tryDecrypt }));

import { MailgunProvider } from '../server/services/esp/mailgun.provider';
import { ResendProvider } from '../server/services/esp/resend.provider';
import { SmtpProvider } from '../server/services/esp/smtp.provider';

const attachment = { filename: 'brochure.pdf', url: 'https://cdn.example.com/brochure.pdf', contentType: 'application/pdf' };

describe('email attachments never fail silently or bypass the SSRF guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tryDecrypt.mockReturnValue(JSON.stringify({ host: 'smtp.example.com', port: 587, secure: false, user: 'u', pass: 'p' }));
  });

  it('fails a Mailgun send when an attachment cannot be downloaded', async () => {
    mocks.safePublicFetch.mockResolvedValue({ ok: false, status: 404, headers: {}, arrayBuffer: async () => new ArrayBuffer(0) });
    const provider = new MailgunProvider();
    await expect(
      provider.send({
        domain: { domainName: 'a.io' },
        fromEmail: 'x@a.io',
        fromHeader: 'x@a.io',
        to: 'lead@example.com',
        subject: 'Hi',
        html: '<p>Hi</p>',
        text: 'Hi',
        outboundEmailId: 'oe_1',
        rawApiKey: 'key-test',
        attachments: [attachment],
      } as any)
    ).rejects.toThrow(/Attachment "brochure\.pdf" could not be downloaded/);
  });

  it('fails a Resend send when an attachment cannot be downloaded', async () => {
    mocks.tryDecrypt.mockReturnValue('re_key');
    mocks.safePublicFetch.mockResolvedValue({ ok: false, status: 403, headers: {}, arrayBuffer: async () => new ArrayBuffer(0), buffer: async () => Buffer.alloc(0) });
    const provider = new ResendProvider();
    await expect(
      provider.send({
        domain: { domainName: 'a.io', mailgunApiKeyEncrypted: 'enc' },
        fromEmail: 'x@a.io',
        fromHeader: 'x@a.io',
        to: 'lead@example.com',
        subject: 'Hi',
        html: '<p>Hi</p>',
        text: 'Hi',
        outboundEmailId: 'oe_1',
        attachments: [attachment],
      } as any)
    ).rejects.toThrow(/Attachment "brochure\.pdf" could not be downloaded/);
  });

  it('downloads SMTP attachments through safePublicFetch and passes the bytes, not a URL', async () => {
    const nodemailer = createRequire(import.meta.url)('nodemailer');
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<m1@a.io>' });
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    mocks.safePublicFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: {},
      arrayBuffer: async () => Buffer.from('file-bytes'),
    });

    try {
      const provider = new SmtpProvider();
      await provider.send({
        domain: { domainName: 'a.io', smtpConfigEncrypted: 'enc' },
        fromEmail: 'x@a.io',
        fromHeader: 'x@a.io',
        to: 'lead@example.com',
        subject: 'Hi',
        html: '<p>Hi</p>',
        text: 'Hi',
        attachments: [attachment],
      } as any);

      expect(mocks.safePublicFetch).toHaveBeenCalledWith(attachment.url, expect.objectContaining({ maxBytes: 10 * 1024 * 1024 }));
      const sent = sendMail.mock.calls[0][0];
      expect(sent.attachments).toHaveLength(1);
      expect(Buffer.isBuffer(sent.attachments[0].content)).toBe(true);
      expect(sent.attachments[0].content.toString()).toBe('file-bytes');
      expect(sent.attachments[0].path).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  it('fails an SMTP send when an attachment fetch is rejected', async () => {
    const nodemailer = createRequire(import.meta.url)('nodemailer');
    const sendMail = vi.fn();
    const spy = vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail });
    mocks.safePublicFetch.mockResolvedValue({ ok: false, status: 500, headers: {}, arrayBuffer: async () => new ArrayBuffer(0) });

    try {
      const provider = new SmtpProvider();
      await expect(
        provider.send({
          domain: { domainName: 'a.io', smtpConfigEncrypted: 'enc' },
          fromEmail: 'x@a.io',
          fromHeader: 'x@a.io',
          to: 'lead@example.com',
          subject: 'Hi',
          html: '<p>Hi</p>',
          text: 'Hi',
          attachments: [attachment],
        } as any)
      ).rejects.toThrow(/Attachment "brochure\.pdf" could not be downloaded/);
      expect(sendMail).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
