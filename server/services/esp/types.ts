export interface EspAttachment {
  filename: string;
  url: string;
  contentType?: string;
}

export interface EspSendPayload {
  domain: any;
  fromEmail: string;
  fromHeader: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  outboundEmailId: string;
  inReplyTo?: string | null;
  unsubscribeUrl?: string | null;
  isColdOutreach: boolean;
  attachments?: EspAttachment[];
  /** Disable ESP link/open tracking (essential for OTP & auth verification links). */
  disableTracking?: boolean;
  /** Optional direct Mailgun key override for platform transactional dispatches. */
  rawApiKey?: string;
  /** Stable per-message key so provider-side retries cannot deliver the same email twice. */
  idempotencyKey?: string;
  /** Optional Reply-To address (transactional API). */
  replyTo?: string | null;
  /** Optional provider tags (Brevo). */
  tags?: string[];
  /** Optional custom headers (already CRLF-sanitised by caller). */
  headers?: Record<string, string>;
  /** Optional sender display name override (transactional API). */
  senderName?: string;
  /** Optional per-message attachment size cap in bytes (defaults to 10 MB). */
  maxAttachmentBytes?: number;
}

export interface EspSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface ESPProvider {
  readonly name: string;
  send(payload: EspSendPayload): Promise<EspSendResult>;
}