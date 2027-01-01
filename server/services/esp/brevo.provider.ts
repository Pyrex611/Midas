import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { tryDecrypt } from '../../lib/encryption';
import { safePublicFetch } from '../../lib/ssrfGuard';

export interface BrevoSender {
  id: number | string;
  name?: string;
  email: string;
  active?: boolean;
}

export class BrevoApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function mapBrevoError(status: number, body: string): { code: string; message: string } {
  let providerMessage = body;
  try {
    const parsed = JSON.parse(body);
    providerMessage = parsed?.message || parsed?.error || body;
  } catch {}
  const safeMessage = String(providerMessage || '').slice(0, 300);
  if (status === 401 || status === 403) return { code: 'auth_failed', message: 'Brevo rejected the API key or it lacks permission' };
  if (status === 429) return { code: 'rate_limited', message: 'Brevo rate limit reached' };
  if (status === 400 && /sender|from/i.test(safeMessage)) return { code: 'sender_not_verified', message: `Brevo sender is not verified: ${safeMessage}` };
  if (status === 400 || status === 422) return { code: 'recipient_rejected', message: `Brevo rejected the request: ${safeMessage}` };
  return { code: 'provider_error', message: `Brevo error (${status}): ${safeMessage}` };
}

export async function brevoApiRequest<T = any>(
  apiKey: string,
  method: string,
  path: string,
  body?: unknown,
  timeoutMs = 10_000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.brevo.com/v3${path}`, {
      method,
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      const mapped = mapBrevoError(res.status, text);
      throw new BrevoApiError(mapped.code, res.status, mapped.message);
    }
    if (!text) return {} as T;
    return JSON.parse(text) as T;
  } catch (err: any) {
    if (err instanceof BrevoApiError) throw err;
    if (err?.name === 'AbortError') {
      throw new BrevoApiError('timeout', 504, 'Brevo request timed out');
    }
    throw new BrevoApiError('provider_error', 502, err?.message ? String(err.message).slice(0, 200) : 'Brevo request failed');
  } finally {
    clearTimeout(timer);
  }
}

export class BrevoProvider implements ESPProvider {
  readonly name = 'brevo';

  async send(payload: EspSendPayload): Promise<EspSendResult> {
    const apiKey = payload.rawApiKey || tryDecrypt(payload.domain?.brevoApiKeyEncrypted);
    if (!apiKey) return { success: false, error: 'auth_failed: Brevo API key is not configured for this domain' };

    let brevoAttachments: Array<{ content: string; name: string }> | undefined;
    if (payload.attachments?.length) {
      try {
        brevoAttachments = await Promise.all(
          payload.attachments.map(async (att) => {
            const fileRes = await safePublicFetch(att.url, { allowRedirects: true, maxRedirects: 2, timeoutMs: 8_000, maxBytes: 5 * 1024 * 1024 });
            if (!fileRes.ok) {
              throw new Error(`Attachment "${att.filename}" could not be downloaded (HTTP ${fileRes.status})`);
            }
            const buf = Buffer.from(await fileRes.arrayBuffer());
            if (buf.length > 5 * 1024 * 1024) {
              throw new Error(`Attachment "${att.filename}" exceeds the 5 MB limit`);
            }
            return { content: buf.toString('base64'), name: att.filename };
          })
        );
      } catch (err: any) {
        return { success: false, error: `provider_error: ${String(err?.message || 'Attachment download failed').slice(0, 200)}` };
      }
    }

    const requestBody: Record<string, any> = {
      sender: {
        email: payload.fromEmail,
        name: payload.senderName || payload.fromHeader || payload.fromEmail,
      },
      to: [{ email: payload.to }],
      subject: payload.subject,
      htmlContent: payload.html,
      textContent: payload.text,
      tags: payload.tags && payload.tags.length ? payload.tags : undefined,
      replyTo: payload.replyTo ? { email: payload.replyTo } : undefined,
      attachment: brevoAttachments,
      headers: {
        ...(payload.headers || {}),
        ...(payload.idempotencyKey ? { 'X-Midas-Idempotency-Key': payload.idempotencyKey } : {}),
        ...(payload.disableTracking ? { 'X-Mailin-custom': 'midas_transactional' } : {}),
      },
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      let res: Response;
      try {
        res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const text = await res.text();
      if (!res.ok) {
        const mapped = mapBrevoError(res.status, text);
        return { success: false, error: `${mapped.code}: ${mapped.message}` };
      }
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {}
      const messageId = data?.messageId ? String(data.messageId) : undefined;
      return { success: true, messageId };
    } catch (err: any) {
      if (err?.name === 'AbortError') return { success: false, error: 'timeout: Brevo request timed out' };
      return { success: false, error: `provider_error: ${String(err?.message || 'Brevo request failed').slice(0, 200)}` };
    }
  }
}
