import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { tryDecrypt } from '../../lib/encryption';
import { safePublicFetch } from '../../lib/ssrfGuard';

export class ResendProvider implements ESPProvider {
  readonly name = 'resend';

  async send(payload: EspSendPayload): Promise<EspSendResult> {
    if (payload.isColdOutreach) {
      throw new Error(
        'Resend does not allow unscheduled cold outreach. ' +
        'Cold campaigns can only send through a mailbox connected by Custom SMTP. Assign an SMTP mailbox to this campaign, then try again.'
      );
    }

    const { domain, fromEmail, fromHeader, to, subject, html, text, outboundEmailId, inReplyTo, unsubscribeUrl, attachments, idempotencyKey } = payload;
    const apiKey = tryDecrypt(domain.mailgunApiKeyEncrypted);
    if (!apiKey) {
      throw new Error('Resend API key missing or could not be decrypted for this domain');
    }

    const headers: Record<string, string> = {};
    if (unsubscribeUrl) {
      headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
      headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }
    if (inReplyTo) {
      const cleanReplyId = inReplyTo.replace(/^<|>$/g, '').trim();
      headers['In-Reply-To'] = `<${cleanReplyId}>`;
      headers['References'] = `<${cleanReplyId}>`;
    }

    const resendAttachments: Array<{ filename: string; content: string }> = [];
    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        const fileRes = await safePublicFetch(att.url, { allowRedirects: true, maxRedirects: 2, timeoutMs: 8_000, maxBytes: 10 * 1024 * 1024 });
        if (!fileRes.ok) {
          throw new Error(`Attachment "${att.filename}" could not be downloaded (HTTP ${fileRes.status}). Email not sent.`);
        }
        const buf = await fileRes.buffer();
        resendAttachments.push({ filename: att.filename, content: buf.toString('base64') });
      }
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [to],
        reply_to: fromEmail,
        subject,
        html,
        text,
        headers: Object.keys(headers).length ? headers : undefined,
        attachments: resendAttachments.length ? resendAttachments : undefined,
        tags: [
          { name: 'outbound_email_id', value: outboundEmailId },
          ...(domain.id ? [{ name: 'domain_id', value: domain.id }] : []),
        ],
      }),
      signal: AbortSignal.timeout(8_000),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.message || `Resend rejected email (HTTP ${res.status})`);
    }

    return { success: true, messageId: data.id || undefined };
  }
}