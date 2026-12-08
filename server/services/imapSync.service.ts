import prisma from '../lib/prisma';
import { tryDecrypt } from '../lib/encryption';
import { webhooksService } from './webhooks.service';
import { logger } from '../config/logger';

interface ImapCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export class ImapSyncService {
  private loadImapFlow(): any {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      return require('imapflow');
    } catch {
      return null;
    }
  }

  public async pollDomains(): Promise<{ domainsChecked: number; messagesIngested: number }> {
    const summary = { domainsChecked: 0, messagesIngested: 0 };
    const mod = this.loadImapFlow();
    if (!mod?.ImapFlow) {
      logger.warn('[IMAP-SYNC] imapflow package not installed — skipping IMAP polling tick');
      return summary;
    }

    const { ImapFlow } = mod;
    const domains = await prisma.domain.findMany({
      where: { status: 'active', imapConfigEncrypted: { not: null } },
      orderBy: { imapLastPolledAt: { sort: 'asc', nulls: 'first' } },
      take: 5,
    });

    for (const domain of domains) {
      summary.domainsChecked++;
      let client: any = null;
      try {
        const raw = tryDecrypt(domain.imapConfigEncrypted);
        if (!raw) continue;
        const creds: ImapCredentials = JSON.parse(raw);

        client = new ImapFlow({
          host: creds.host,
          port: Number(creds.port) || 993,
          secure: creds.secure !== false,
          auth: { user: creds.user, pass: creds.pass },
          logger: false,
          connectionTimeout: 8_000,
        });

        await client.connect();
        const lock = await client.getMailboxLock('INBOX');
        try {
          const sinceDate = domain.imapLastPolledAt
            ? new Date(domain.imapLastPolledAt.getTime() - 2 * 60 * 1000)
            : new Date(Date.now() - 24 * 60 * 60 * 1000);

          const uids: number[] = (await client.search({ since: sinceDate }, { uid: true })) || [];
          const recentUids = uids.slice(-15);

          for (const uid of recentUids) {
            const msg = await client.fetchOne(
              String(uid),
              { envelope: true, source: true, headers: ['in-reply-to', 'references', 'message-id'] },
              { uid: true }
            );
            if (!msg?.envelope) continue;

            const fromAddr = msg.envelope.from?.[0]?.address || '';
            const toAddr = msg.envelope.to?.[0]?.address || creds.user;
            const rawSource = msg.source ? msg.source.toString('utf8') : '';
            const textBody = rawSource
              .replace(/\r\n/g, '\n')
              .split('\n\n')
              .slice(1)
              .join('\n\n')
              .replace(/<[^>]+>/g, ' ')
              .slice(0, 8000);

            await webhooksService.processInboundEmail({
              'Message-Id': msg.envelope.messageId,
              'In-Reply-To': msg.envelope.inReplyTo,
              from: fromAddr,
              to: toAddr,
              subject: msg.envelope.subject || 'Re: Outreach',
              'stripped-text': textBody,
              timestamp: Math.floor((msg.envelope.date ? new Date(msg.envelope.date).getTime() : Date.now()) / 1000),
            });
            summary.messagesIngested++;
          }
        } finally {
          lock.release();
        }

        await prisma.domain.update({
          where: { id: domain.id },
          data: { imapLastPolledAt: new Date() },
        });
      } catch (err: any) {
        logger.warn({ err: err?.message, domain: domain.domainName }, '[IMAP-SYNC] Failed polling domain inbox');
      } finally {
        if (client) {
          await client.logout().catch(() => {});
        }
      }
    }

    return summary;
  }
}

export const imapSyncService = new ImapSyncService();