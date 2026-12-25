import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import prisma from '../lib/prisma';
import { encrypt } from '../lib/encryption';
import { planGuardService } from './billing/planGuard.service';
import { senderService } from './sender.service';
import { trackFirstEvent } from '../lib/track';
import { logger } from '../config/logger';

export interface MailboxCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export interface ConnectMailboxInput {
  email: string;
  mode: 'gmail' | 'custom';
  appPassword?: string;
  smtp?: Partial<MailboxCredentials>;
  imap?: Partial<MailboxCredentials>;
  testRecipientEmail?: string;
  displayName?: string;
}

const GMAIL_SMTP = { host: 'smtp.gmail.com', port: 587, secure: false };
const GMAIL_IMAP = { host: 'imap.gmail.com', port: 993, secure: true };

export function explainMailError(err: any, step: 'smtp' | 'imap' | 'send'): string {
  const code = String(err?.code || '').toUpperCase();
  const message = String(err?.message || '');
  const where = step === 'imap' ? 'incoming mail (IMAP)' : step === 'send' ? 'test send' : 'outgoing mail (SMTP)';
  if (code === 'EAUTH' || /auth|credentials|invalid login|535|534/i.test(message)) {
    return `Your email provider rejected the login for ${where}. Check the email address and password. For Gmail, you must turn on 2-Step Verification and use a 16-character App Password (not your normal password).`;
  }
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'ENOTFOUND' || /timeout|timed out|connect/i.test(message)) {
    return `MIDAS could not reach your mail server for ${where}. Check the server address and port, and confirm your host allows SMTP/IMAP connections.`;
  }
  if (/self signed|certificate|tls|ssl/i.test(message)) {
    return `The secure connection for ${where} failed. Try port 587 with TLS off for SMTP, or port 993 with TLS on for IMAP.`;
  }
  return `Could not connect ${where}: ${message || 'the mail server refused the request'}`;
}

function normalizeCreds(raw: Partial<MailboxCredentials> | undefined, fallback: { host: string; port: number; secure: boolean }, user: string, pass: string): MailboxCredentials {
  return {
    host: String(raw?.host || fallback.host).trim(),
    port: Number(raw?.port ?? fallback.port) || fallback.port,
    secure: raw?.secure !== undefined ? Boolean(raw.secure) : fallback.secure,
    user: String(raw?.user || user).trim(),
    pass: String(raw?.pass || pass),
  };
}

async function verifySmtp(creds: MailboxCredentials) {
  const transporter = nodemailer.createTransport({
    host: creds.host,
    port: creds.port,
    secure: creds.secure,
    auth: { user: creds.user, pass: creds.pass },
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 8_000,
  });
  await transporter.verify();
  return transporter;
}

async function verifyImap(creds: MailboxCredentials) {
  const client = new ImapFlow({
    host: creds.host,
    port: creds.port,
    secure: creds.secure,
    auth: { user: creds.user, pass: creds.pass },
    logger: false,
    connectionTimeout: 8_000,
  });
  try {
    await client.connect();
  } finally {
    await client.logout().catch(() => {});
  }
}

export class MailboxService {
  async connectMailbox(userId: string, input: ConnectMailboxInput) {
    const email = String(input.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter the full mailbox email address, for example you@yourdomain.com.');
    const [localPartRaw, domainName] = email.split('@');
    const localPart = localPartRaw.replace(/[^a-z0-9._-]/g, '') || 'hello';

    const mode = input.mode === 'gmail' ? 'gmail' : 'custom';
    let smtp: MailboxCredentials;
    let imap: MailboxCredentials;

    if (mode === 'gmail') {
      if (!input.appPassword?.trim()) {
        throw new Error('A Gmail App Password is required. Turn on 2-Step Verification, then create a 16-character App Password in your Google Account.');
      }
      const appPassword = input.appPassword.replace(/\s+/g, '');
      smtp = normalizeCreds({ ...GMAIL_SMTP, user: email, pass: appPassword }, GMAIL_SMTP, email, appPassword);
      imap = normalizeCreds({ ...GMAIL_IMAP, user: email, pass: appPassword }, GMAIL_IMAP, email, appPassword);
    } else {
      if (!input.smtp?.host || !input.smtp?.user || !input.smtp?.pass) {
        throw new Error('Outgoing mail needs an SMTP server address, username and password.');
      }
      if (!input.imap?.host || !input.imap?.user || !input.imap?.pass) {
        throw new Error('Incoming mail needs an IMAP server address, username and password.');
      }
      smtp = normalizeCreds(input.smtp, { host: '', port: 587, secure: false }, input.smtp.user, input.smtp.pass);
      imap = normalizeCreds(input.imap, { host: '', port: 993, secure: true }, input.imap.user, input.imap.pass);
    }

    const existingAny = await prisma.domain.findUnique({ where: { domainName } });
    if (existingAny && existingAny.userId !== userId) {
      throw new Error('This domain is already connected to another MIDAS workspace.');
    }
    if (!existingAny) await planGuardService.assertDomainCapacity(userId);

    let transporter: any;
    try {
      transporter = await verifySmtp(smtp);
    } catch (err: any) {
      logger.warn({ err: err?.message, userId, step: 'smtp' }, '[MAILBOX] SMTP verification failed');
      throw new Error(explainMailError(err, 'smtp'));
    }

    try {
      await verifyImap(imap);
    } catch (err: any) {
      if (/not available in this build/i.test(String(err?.message))) throw err;
      logger.warn({ err: err?.message, userId, step: 'imap' }, '[MAILBOX] IMAP verification failed');
      throw new Error(explainMailError(err, 'imap'));
    }

    const testRecipient = String(input.testRecipientEmail || email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testRecipient)) {
      throw new Error('Enter a valid email address for the test message.');
    }

    try {
      await transporter.sendMail({
        from: email,
        to: testRecipient,
        subject: 'MIDAS test email — your mailbox is connected',
        text: `Your mailbox ${email} is connected to MIDAS. Outgoing mail and reply sync both passed their checks.`,
        html: `<p>Your mailbox <strong>${email}</strong> is connected to MIDAS.</p><p>Outgoing mail and reply sync both passed their checks.</p>`,
      });
    } catch (err: any) {
      logger.warn({ err: err?.message, userId, step: 'send' }, '[MAILBOX] Test send failed');
      throw new Error(explainMailError(err, 'send'));
    }

    let domain: any;
    if (existingAny) {
      domain = await prisma.domain.update({
        where: { id: existingAny.id },
        data: {
          espProvider: 'smtp',
          smtpConfigEncrypted: encrypt(JSON.stringify(smtp)),
          imapConfigEncrypted: encrypt(JSON.stringify(imap)),
          status: 'active',
          sendTestPassedAt: new Date(),
        },
      });
    } else {
      domain = await prisma.domain.create({
        data: {
          userId,
          domainName,
          espProvider: 'smtp',
          status: 'active',
          sendTestPassedAt: new Date(),
          smtpConfigEncrypted: encrypt(JSON.stringify(smtp)),
          imapConfigEncrypted: encrypt(JSON.stringify(imap)),
        },
      });
    }

    let sender: any = null;
    let senderWarning: string | null = null;
    try {
      const existingSender = await prisma.sender.findUnique({ where: { domainId_localPart: { domainId: domain.id, localPart } } });
      if (existingSender) {
        sender = await prisma.sender.update({ where: { id: existingSender.id }, data: { status: 'active', ...(input.displayName ? { displayName: input.displayName } : {}) } });
      } else {
        sender = await senderService.createSender(userId, domain.id, localPart, input.displayName || null);
      }
    } catch (err: any) {
      senderWarning = err?.message || 'Mailbox connected, but the default sender could not be added.';
      logger.warn({ err: senderWarning, userId, domainId: domain.id }, '[MAILBOX] Sender setup skipped');
    }

    void trackFirstEvent({ userId, event: 'mailbox_connected', source: mode === 'gmail' ? 'gmail_wizard' : 'smtp_wizard', properties: { domain: domainName } });

    const { smtpConfigEncrypted, imapConfigEncrypted, mailgunApiKeyEncrypted, mailgunWebhookKeyEncrypted, resendWebhookSecretEncrypted, ...safeDomain } = domain;
    return {
      success: true,
      domain: {
        ...safeDomain,
        hasSmtpConfig: true,
        hasImapConfig: true,
      },
      sender,
      senderWarning,
      testRecipientEmail: testRecipient,
      message: `We sent a test email to ${testRecipient}. Check that inbox to confirm delivery.`,
    };
  }
}

export const mailboxService = new MailboxService();
