import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { domainService } from '../domain.service';
import { safePublicFetch } from '../../lib/ssrfGuard';

export class MailgunProvider implements ESPProvider {
  readonly name = 'mailgun';

  async send(payload: EspSendPayload): Promise<EspSendResult> {
    if (payload.isColdOutreach) {
      throw new Error(
        'Mailgun does not allow unscheduled cold outreach. ' +
        'Cold campaigns can only send through a mailbox connected by Custom SMTP. Assign an SMTP mailbox to this campaign, then try again.'
      );
    }

    const {
      domain,
      fromEmail,
      fromHeader,
      to,
      subject,
      html,
      text,
      outboundEmailId,
      inReplyTo,
      unsubscribeUrl,
      attachments,
      disableTracking,
      rawApiKey,
      idempotencyKey,
    } = payload;

    let authHeader: string;
    let baseUrl: string;

    if (rawApiKey) {
      authHeader = `Basic ${Buffer.from(`api:${rawApiKey.trim()}`).toString('base64')}`;
      baseUrl = domain.mailgunRegion === 'eu' ? 'https://api.eu.mailgun.net/v3' : 'https://api.mailgun.net/v3';
    } else {
      const ctx = domainService.getMailgunContextForDomain(domain);
      authHeader = ctx.authHeader;
      baseUrl = ctx.baseUrl;
    }

    const trackingFlag = disableTracking ? 'no' : 'yes';
    const hasAttachments = Boolean(attachments && attachments.length > 0);
    let bodyPayload: string | FormData;
    const headers: Record<string, string> = { Authorization: authHeader };

    if (hasAttachments) {
      const form = new FormData();
      form.append('from', fromHeader);
      form.append('to', to);
      form.append('subject', subject);
      form.append('text', text);
      form.append('html', html);
      form.append('v:outbound_email_id', outboundEmailId);
      if (idempotencyKey) {
        form.append('v:idempotency_key', idempotencyKey);
        form.append('h:Message-ID', `<${idempotencyKey}@${domain.domainName}>`);
      }
      if (domain.id) form.append('v:domain_id', domain.id);
      form.append('o:tracking', trackingFlag);
      form.append('o:tracking-clicks', trackingFlag);
      form.append('o:tracking-opens', trackingFlag);
      form.append('h:Reply-To', fromEmail);

      if (unsubscribeUrl) {
        form.append('h:List-Unsubscribe', `<${unsubscribeUrl}>`);
        form.append('h:List-Unsubscribe-Post', 'List-Unsubscribe=One-Click');
      }
      if (inReplyTo) {
        const cleanReplyId = inReplyTo.replace(/^<|>$/g, '').trim();
        form.append('h:In-Reply-To', `<${cleanReplyId}>`);
        form.append('h:References', `<${cleanReplyId}>`);
      }

      for (const att of attachments!) {
        const fileRes = await safePublicFetch(att.url, { allowRedirects: true, maxRedirects: 2, timeoutMs: 8_000, maxBytes: 10 * 1024 * 1024 });
        if (!fileRes.ok) {
          throw new Error(`Attachment "${att.filename}" could not be downloaded (HTTP ${fileRes.status}). Email not sent.`);
        }
        const buf = await fileRes.arrayBuffer();
        const ctHeader = fileRes.headers['content-type'];
        const resolvedType = att.contentType || (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader) || 'application/octet-stream';
        form.append('attachment', new Blob([buf], { type: resolvedType }), att.filename);
      }

      bodyPayload = form;
    } else {
      const formData = new URLSearchParams();
      formData.append('from', fromHeader);
      formData.append('to', to);
      formData.append('subject', subject);
      formData.append('text', text);
      formData.append('html', html);
      formData.append('v:outbound_email_id', outboundEmailId);
      if (idempotencyKey) {
        formData.append('v:idempotency_key', idempotencyKey);
        formData.append('h:Message-ID', `<${idempotencyKey}@${domain.domainName}>`);
      }
      if (domain.id) formData.append('v:domain_id', domain.id);
      formData.append('o:tracking', trackingFlag);
      formData.append('o:tracking-clicks', trackingFlag);
      formData.append('o:tracking-opens', trackingFlag);
      formData.append('h:Reply-To', fromEmail);

      if (unsubscribeUrl) {
        formData.append('h:List-Unsubscribe', `<${unsubscribeUrl}>`);
        formData.append('h:List-Unsubscribe-Post', 'List-Unsubscribe=One-Click');
      }
      if (inReplyTo) {
        const cleanReplyId = inReplyTo.replace(/^<|>$/g, '').trim();
        formData.append('h:In-Reply-To', `<${cleanReplyId}>`);
        formData.append('h:References', `<${cleanReplyId}>`);
      }

      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      bodyPayload = formData.toString();
    }

    const res = await fetch(`${baseUrl}/${domain.domainName}/messages`, {
      method: 'POST',
      headers,
      body: bodyPayload,
      signal: AbortSignal.timeout(disableTracking ? 4_000 : 8_000),
    });

    const rawText = await res.text();
    let data: any = {};
    try { data = JSON.parse(rawText); } catch { data = { message: rawText }; }

    if (!res.ok) {
      throw new Error(data.message || `Mailgun rejected sending (HTTP ${res.status})`);
    }

    const cleanMessageId = (data.id || '').replace(/^<|>$/g, '').trim();
    return { success: true, messageId: cleanMessageId };
  }
}