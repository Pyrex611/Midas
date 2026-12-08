import crypto from 'crypto';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { tryDecrypt } from '../lib/encryption';
import { sequenceAgentService } from './sequenceAgent.service';
import { notificationService } from './notification.service';
import { webhookDispatchService } from './webhookDispatch.service';

export class WebhooksService {
  verifyMailgunSignature(
    timestamp: string,
    token: string,
    signature: string,
    explicitSigningKey?: string
  ): boolean {
    const webhookKey = (explicitSigningKey ?? process.env.MAILGUN_WEBHOOK_KEY ?? '').trim();
    if (!webhookKey || !timestamp || !token || !signature) return false;

    const encodedToken = crypto
      .createHmac('sha256', webhookKey)
      .update(String(timestamp).concat(String(token)))
      .digest('hex');

    const a = Buffer.from(encodedToken, 'utf8');
    const b = Buffer.from(String(signature).trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async verifyMailgunSignatureForPayload(
    timestamp: string,
    token: string,
    signature: string,
    payload: any
  ): Promise<boolean> {
    if (this.verifyMailgunSignature(timestamp, token, signature)) {
      return true;
    }

    const eventData = payload?.['event-data'];
    const domainIdHint = eventData?.['user-variables']?.domain_id as string | undefined;
    const outboundIdHint = eventData?.['user-variables']?.outbound_email_id as string | undefined;
    const rawRecipient = (payload?.recipient || payload?.to || '') as string;
    const extractedAddr = (rawRecipient.match(/<(.+)>/)?.[1] || rawRecipient).trim().toLowerCase();
    const recipientDomain = extractedAddr.includes('@') ? extractedAddr.split('@')[1] : undefined;
    const eventDomain =
      (eventData?.['recipient-domain'] as string | undefined) ||
      (eventData?.domain as string | undefined) ||
      recipientDomain;

    const candidateDomains: Array<{ mailgunWebhookKeyEncrypted: string | null }> = [];

    if (domainIdHint) {
      const byId = await prisma.domain.findUnique({
        where: { id: domainIdHint },
        select: { mailgunWebhookKeyEncrypted: true },
      });
      if (byId) candidateDomains.push(byId);
    }

    if (eventDomain) {
      const byName = await prisma.domain.findUnique({
        where: { domainName: eventDomain.toLowerCase().trim() },
        select: { mailgunWebhookKeyEncrypted: true },
      });
      if (byName) candidateDomains.push(byName);
    }

    if (
      candidateDomains.length === 0 &&
      outboundIdHint &&
      !this.isTownCrierTaggedId(outboundIdHint)
    ) {
      const emailRow = await prisma.outboundEmail.findUnique({
        where: { id: outboundIdHint },
        select: { domain: { select: { mailgunWebhookKeyEncrypted: true } } },
      });
      if (emailRow?.domain) candidateDomains.push(emailRow.domain);
    }

    for (const dom of candidateDomains) {
      const decrypted = tryDecrypt(dom.mailgunWebhookKeyEncrypted);
      if (decrypted && this.verifyMailgunSignature(timestamp, token, signature, decrypted)) {
        return true;
      }
    }

    return false;
  }

  private isTownCrierTaggedId(outboundEmailId: string): boolean {
    return (
      outboundEmailId.startsWith('tc_') ||
      outboundEmailId.startsWith('tcq_') ||
      outboundEmailId.startsWith('tcw_') ||
      outboundEmailId.startsWith('tcr_') ||
      outboundEmailId.startsWith('tce_') ||
      outboundEmailId.startsWith('tcd_') ||
      outboundEmailId.startsWith('tcp_')
    );
  }

  verifyCustomInboundToken(domainId: string, providedToken?: string): boolean {
    if (!providedToken) return false;
    const secret = process.env.ENCRYPTION_KEY || process.env.CRON_SECRET || '';
    if (!secret) return false;
    const expected = crypto.createHmac('sha256', secret).update(`inbound:${domainId}`).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(providedToken.trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async processResendWebhook(payload: any) {
    const eventType: string = payload?.type || '';
    const data = payload?.data || {};

    if (eventType === 'email.received') {
      const toList: string[] = Array.isArray(data.to) ? data.to : data.to ? [String(data.to)] : [];
      const firstTo = toList[0] || '';
      const recipientAddr = (firstTo.match(/<(.+)>/)?.[1] || firstTo).trim().toLowerCase();
      const recipientDomainName = recipientAddr.split('@')[1];

      let fetchedBodyText = '';
      let fetchedBodyHtml = '';
      let inReplyTo: string | null = null;
      let references: string | null = null;
      let messageId: string | null = data.message_id || null;

      if (recipientDomainName && data.email_id) {
        const domain = await prisma.domain.findFirst({
          where: { domainName: recipientDomainName, espProvider: 'resend' },
          select: { mailgunApiKeyEncrypted: true },
        });
        const resendKey = tryDecrypt(domain?.mailgunApiKeyEncrypted);

        if (resendKey) {
          try {
            const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(data.email_id)}`, {
              headers: { Authorization: `Bearer ${resendKey}` },
              signal: AbortSignal.timeout(8_000),
            });
            if (res.ok) {
              const fullEmail: any = await res.json();
              fetchedBodyText = fullEmail.text || '';
              fetchedBodyHtml = fullEmail.html || '';
              const hdrs = fullEmail.headers || {};
              inReplyTo = hdrs['in-reply-to'] || hdrs['In-Reply-To'] || null;
              references = hdrs['references'] || hdrs['References'] || null;
              messageId = fullEmail.message_id || messageId;
            }
          } catch (err: any) {
            logger.warn({ err: err?.message, emailId: data.email_id }, '[RESEND-INBOUND] Failed to fetch receiving body');
          }
        }
      }

      await this.processInboundEmail({
        'Message-Id': messageId,
        'In-Reply-To': inReplyTo,
        References: references,
        from: data.from,
        to: firstTo,
        subject: data.subject || 'Re: Outreach',
        'stripped-text': fetchedBodyText,
        'stripped-html': fetchedBodyHtml,
        timestamp: Math.floor(new Date(payload.created_at || Date.now()).getTime() / 1000),
      });
      return;
    }

    const tags = data.tags;
    let outboundEmailId: string | undefined;
    if (tags && typeof tags === 'object' && !Array.isArray(tags)) {
      outboundEmailId = tags.outbound_email_id;
    } else if (Array.isArray(tags)) {
      outboundEmailId = tags.find((t: any) => t.name === 'outbound_email_id')?.value;
    }

    const domainId: string | undefined = Array.isArray(tags)
      ? tags.find((t: any) => t.name === 'domain_id')?.value
      : tags?.domain_id;

    if (!outboundEmailId) return;

    const eventMap: Record<string, string> = {
      'email.opened': 'opened',
      'email.clicked': 'clicked',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.delivery_delayed': 'failed',
    };

    const mapped = eventMap[eventType];
    if (!mapped) return;

    const toArr = Array.isArray(data.to) ? data.to : data.to ? [String(data.to)] : [];
    const recipientEmail = toArr[0] ? String(toArr[0]).trim().toLowerCase() : undefined;
    const fromEmail = data.from ? String(data.from) : '';
    const senderDomain = fromEmail.includes('@') ? fromEmail.split('@')[1].replace(/[>\s]/g, '').toLowerCase() : undefined;

    await this.processDeliverabilityEvent({
      'event-data': {
        event: mapped,
        recipient: recipientEmail,
        domain: senderDomain,
        timestamp: Math.floor(new Date(payload.created_at || Date.now()).getTime() / 1000),
        'user-variables': { outbound_email_id: outboundEmailId, ...(domainId ? { domain_id: domainId } : {}) },
        'delivery-status': { message: data.bounce?.message || data.reason || eventType },
      },
    });
  }

  private async resolveDomainOwnerForEvent(eventData: any): Promise<{ domainId?: string; userId?: string }> {
    let resolvedDomainId: string | undefined = eventData['user-variables']?.domain_id || undefined;
    let resolvedUserId: string | undefined;

    if (resolvedDomainId) {
      const dom = await prisma.domain.findUnique({
        where: { id: resolvedDomainId },
        select: { id: true, userId: true },
      });
      if (dom) {
        resolvedDomainId = dom.id;
        resolvedUserId = dom.userId;
      }
    }

    if (!resolvedUserId && eventData.domain) {
      const dom = await prisma.domain.findFirst({
        where: { domainName: String(eventData.domain).toLowerCase().trim() },
        select: { id: true, userId: true },
      });
      if (dom) {
        resolvedDomainId = dom.id;
        resolvedUserId = dom.userId;
      }
    }

    return { domainId: resolvedDomainId, userId: resolvedUserId };
  }

  private async suppressTenantRecipient(
    userId: string,
    email: string,
    kind: 'bounce' | 'complaint'
  ) {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return;

    const nextRecipientStatus = kind === 'complaint' ? 'UNSUBSCRIBED' : 'BOUNCED';
    const recipient = await prisma.newsletterRecipient.findUnique({
      where: { userId_email: { userId, email: cleanEmail } },
      select: { id: true },
    });

    if (recipient) {
      await prisma.newsletterRecipient.update({
        where: { id: recipient.id },
        data: { status: nextRecipientStatus },
      });
      await prisma.gongSubscription.updateMany({
        where: { recipientId: recipient.id },
        data: { status: nextRecipientStatus },
      });
      await prisma.newsletterQueueItem.deleteMany({
        where: { recipientId: recipient.id, status: 'PENDING' },
      });
    }

    const lead = await prisma.lead.findUnique({
      where: { userId_email: { userId, email: cleanEmail } },
      select: { id: true },
    });

    if (lead) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          status: kind === 'complaint' ? 'UNSUBSCRIBED' : 'BOUNCED',
          outreachStatus: kind === 'complaint' ? 'UNSUBSCRIBED' : 'BOUNCED',
        },
      });
      await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
    }
  }

  async processDeliverabilityEvent(payload: any) {
    const eventData = payload['event-data'];
    if (!eventData) return;

    const outboundEmailId = eventData['user-variables']?.outbound_email_id;
    if (!outboundEmailId || typeof outboundEmailId !== 'string') return;

    const eventType = eventData.event;
    const now = new Date((eventData.timestamp || Math.floor(Date.now() / 1000)) * 1000);
    const kind: 'bounce' | 'complaint' | null =
      eventType === 'complained'
        ? 'complaint'
        : eventType === 'bounced' || eventType === 'failed'
        ? 'bounce'
        : null;

    try {
      if (this.isTownCrierTaggedId(outboundEmailId)) {
        if (!kind) return;

        const { domainId: resolvedDomainId, userId: resolvedUserId } =
          await this.resolveDomainOwnerForEvent(eventData);
        const eventRecipient =
          typeof eventData.recipient === 'string' ? eventData.recipient.trim().toLowerCase() : null;

        // 1. Broadcast queue item (tcq_<id> or legacy tc_<id>)
        const isBroadcastQueueId =
          outboundEmailId.startsWith('tcq_') ||
          (outboundEmailId.startsWith('tc_') &&
            !outboundEmailId.startsWith('tc_welcome_') &&
            !outboundEmailId.startsWith('tc_recover_') &&
            !outboundEmailId.startsWith('tc_evt_') &&
            !outboundEmailId.startsWith('tc_digest_') &&
            !outboundEmailId.startsWith('tc_preview_') &&
            !outboundEmailId.startsWith('tc_cprev_'));

        if (isBroadcastQueueId) {
          const queueItemId = outboundEmailId.replace(/^tcq?_/, '');
          const queueItem = await prisma.newsletterQueueItem.findUnique({ where: { id: queueItemId } });
          if (queueItem) {
            if (kind === 'bounce') {
              await prisma.newsletterQueueItem.update({
                where: { id: queueItemId },
                data: { status: 'FAILED', error: eventData['delivery-status']?.message || 'Bounced' },
              });
            }
            await prisma.newsletterRecipient.update({
              where: { id: queueItem.recipientId },
              data: { status: kind === 'complaint' ? 'UNSUBSCRIBED' : 'BOUNCED' },
            });
            await prisma.gongSubscription.updateMany({
              where: { recipientId: queueItem.recipientId },
              data: { status: kind === 'complaint' ? 'UNSUBSCRIBED' : 'BOUNCED' },
            });
            await prisma.newsletterQueueItem.deleteMany({
              where: { recipientId: queueItem.recipientId, status: 'PENDING' },
            });
            if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, kind);
            return;
          }
        }

        // 2. Welcome autoresponder (tcw_<recipientId> or legacy tc_welcome_<recipientId>)
        if (outboundEmailId.startsWith('tcw_') || outboundEmailId.startsWith('tc_welcome_')) {
          const recipientId = outboundEmailId.replace(/^tc(?:w|_welcome)_/, '');
          const rec = await prisma.newsletterRecipient.findUnique({
            where: { id: recipientId },
            select: { id: true, userId: true, email: true },
          });
          if (rec) {
            await this.suppressTenantRecipient(rec.userId, rec.email, kind);
          } else if (resolvedUserId && eventRecipient) {
            await this.suppressTenantRecipient(resolvedUserId, eventRecipient, kind);
          }
          if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, kind);
          return;
        }

        // 3. Cart recovery nudge (tcr_<sessionId> or legacy tc_recover_<sessionId>)
        if (outboundEmailId.startsWith('tcr_') || outboundEmailId.startsWith('tc_recover_')) {
          const sessionId = outboundEmailId.replace(/^tc(?:r|_recover)_/, '');
          const sess = await prisma.captureSession.findUnique({
            where: { id: sessionId },
            select: { id: true, userId: true, email: true },
          });
          if (sess) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'SUPPRESSED' },
            });
            await this.suppressTenantRecipient(sess.userId, sess.email, kind);
          } else if (resolvedUserId && eventRecipient) {
            await this.suppressTenantRecipient(resolvedUserId, eventRecipient, kind);
          }
          if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, kind);
          return;
        }

        // 4. Behavioral event, digest, preview, or sandbox transactional dispatch
        if (resolvedUserId && eventRecipient) {
          await this.suppressTenantRecipient(resolvedUserId, eventRecipient, kind);
        }
        if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, kind);
        return;
      }

      const email = await prisma.outboundEmail.findUnique({
        where: { id: outboundEmailId },
        include: { domain: true },
      });
      if (!email) {
        if (kind) {
          const { domainId: fallbackDomainId, userId: fallbackUserId } =
            await this.resolveDomainOwnerForEvent(eventData);
          const eventRecipient =
            typeof eventData.recipient === 'string' ? eventData.recipient.trim().toLowerCase() : null;
          if (fallbackUserId && eventRecipient) {
            await this.suppressTenantRecipient(fallbackUserId, eventRecipient, kind);
          }
          if (fallbackDomainId) await this.updateDomainHealth(fallbackDomainId, kind);
        }
        return;
      }

      if (eventType === 'opened' && !email.openedAt) {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { openedAt: now } });
      } else if (eventType === 'clicked' && !email.clickedAt) {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { clickedAt: now } });
      } else if (eventType === 'bounced' || eventType === 'failed') {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { bouncedAt: now, status: 'BOUNCED' } });
        await prisma.lead.update({ where: { id: email.leadId }, data: { outreachStatus: 'BOUNCED', status: 'BOUNCED' } });
        await prisma.pendingEmail.deleteMany({ where: { leadId: email.leadId } });
        webhookDispatchService.dispatch({
          userId: email.userId,
          event: 'lead.bounced',
          payload: { leadId: email.leadId, email: email.toAddress, campaignId: email.campaignId, bouncedAt: now.toISOString() },
        }).catch(() => {});
        if (email.domainId) await this.updateDomainHealth(email.domainId, 'bounce');
      } else if (eventType === 'complained') {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { spamComplaint: true } });
        await prisma.lead.update({ where: { id: email.leadId }, data: { status: 'UNSUBSCRIBED', outreachStatus: 'UNSUBSCRIBED' } });
        await prisma.pendingEmail.deleteMany({ where: { leadId: email.leadId } });
        webhookDispatchService.dispatch({
          userId: email.userId,
          event: 'lead.unsubscribed',
          payload: { leadId: email.leadId, email: email.toAddress, reason: 'spam_complaint' },
        }).catch(() => {});
        if (email.domainId) await this.updateDomainHealth(email.domainId, 'complaint');
      }
    } catch (error) {
      logger.error({ error }, 'Deliverability webhook processing error');
    }
  }

  async updateDomainHealth(domainId: string, _type: 'bounce' | 'complaint') {
    const domain = await prisma.domain.findUnique({ where: { id: domainId } });
    if (!domain) return;

    const [totalSentRaw, bouncedCount, complaintCount] = await Promise.all([
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: { in: ['SENT', 'BOUNCED'] } } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: 'BOUNCED' } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, spamComplaint: true } }),
    ]);

    const totalSent = Math.max(1, totalSentRaw);
    const newBounceRate = Number((bouncedCount / totalSent).toFixed(4));
    const newComplaintRate = Number((complaintCount / totalSent).toFixed(4));

    let status = domain.status;
    if (newBounceRate >= 0.05 || newComplaintRate >= 0.003) {
      status = 'paused_health_risk';
      logger.warn({ domainId, newBounceRate, newComplaintRate }, 'AUTO-PAUSE KILLSWITCH ACTIVATED FOR DOMAIN');

      notificationService.create({
        userId: domain.userId,
        title: `Deliverability Circuit Breaker Tripped: ${domain.domainName}`,
        message: `Sending halted. Bounce rate ${(newBounceRate * 100).toFixed(1)}% or complaint rate ${(newComplaintRate * 100).toFixed(2)}%.`,
        type: 'URGENT',
        link: '/domains',
        metadata: { domainId, newBounceRate, newComplaintRate },
      }).catch(() => {});

      webhookDispatchService.dispatch({
        userId: domain.userId,
        event: 'deliverability.circuit_tripped',
        payload: {
          domainId: domain.id,
          domainName: domain.domainName,
          bounceRate: newBounceRate,
          complaintRate: newComplaintRate,
          status,
          trippedAt: new Date().toISOString(),
        },
      }).catch(() => {});
    }

    await prisma.domain.update({
      where: { id: domainId },
      data: {
        bounceRate: newBounceRate,
        complaintRate: newComplaintRate,
        bounceCount: bouncedCount,
        status,
      },
    });
  }

  private extractCandidateMessageIds(rawInReplyTo?: string | null, rawReferences?: string | null): string[] {
    const combined = `${rawInReplyTo || ''} ${rawReferences || ''}`.trim();
    if (!combined) return [];
    const tokens = combined.split(/\s+/).filter(Boolean);
    const candidates: string[] = [];
    for (const tok of tokens) {
      const bare = tok.replace(/^<|>$/g, '').trim();
      if (!bare || !bare.includes('@')) continue;
      candidates.push(bare, `<${bare}>`);
    }
    return Array.from(new Set<string>(candidates));
  }

  async processInboundEmail(payload: any) {
    try {
      const messageId = payload['Message-Id'] || payload['message-id'];
      const rawInReplyTo = payload['In-Reply-To'] || payload['in-reply-to'];
      const rawReferences = payload['References'] || payload['references'];
      const from = payload.sender || payload.from;
      const to = payload.recipient || payload.to;
      const subject = payload.subject || 'Re: Outreach';
      const body = payload['stripped-text'] || payload['body-plain'] || payload['stripped-html'] || '';

      const candidateIds = this.extractCandidateMessageIds(rawInReplyTo, rawReferences);
      const cleanInReplyTo = candidateIds[0] || null;

      if (to) {
        const recipientAddress = (String(to).match(/<(.+)>/)?.[1] || String(to)).trim().toLowerCase();
        if (recipientAddress.startsWith('connectivity@')) {
          const recipientDomainName = recipientAddress.split('@')[1];
          const domain = await prisma.domain.findFirst({
            where: { domainName: recipientDomainName, receivingTestCode: { not: null } },
          });
          if (domain && domain.receivingTestCode && body.includes(domain.receivingTestCode)) {
            await prisma.domain.update({ where: { id: domain.id }, data: { receivingConfirmedAt: new Date() } });
            notificationService.create({
              userId: domain.userId,
              title: `Domain Receiving Confirmed: ${domain.domainName}`,
              message: `Inbound route verified successfully. Prospects can now reply directly to your mailboxes.`,
              type: 'SUCCESS',
              link: '/domains',
            }).catch(() => {});
          }
          return;
        }
      }

      let originalEmail: any = null;
      if (candidateIds.length > 0) {
        originalEmail = await prisma.outboundEmail.findFirst({
          where: { isIncoming: false, messageId: { in: candidateIds } },
          orderBy: { sentAt: 'desc' },
          select: { id: true, leadId: true, campaignId: true, userId: true, domainId: true, senderId: true, draftId: true },
        });
      }

      if (!originalEmail && from && to) {
        const senderEmailMatch = String(from).match(/<(.+)>/)?.[1]?.trim().toLowerCase() || String(from).trim().toLowerCase();
        const recipientAddress = String(to).match(/<(.+)>/)?.[1]?.trim().toLowerCase() || String(to).trim().toLowerCase();
        const recipientDomainName = recipientAddress.split('@')[1];

        const owningDomain = recipientDomainName
          ? await prisma.domain.findFirst({ where: { domainName: recipientDomainName }, select: { userId: true } })
          : null;

        if (owningDomain) {
          const matchedLead = await prisma.lead.findFirst({
            where: { email: senderEmailMatch, userId: owningDomain.userId },
            include: { sentEmails: { where: { isIncoming: false }, orderBy: { sentAt: 'desc' }, take: 1 } },
          });
          if (matchedLead && matchedLead.sentEmails.length > 0) {
            const latestSent = matchedLead.sentEmails[0];
            originalEmail = {
              id: latestSent.id,
              leadId: matchedLead.id,
              campaignId: latestSent.campaignId,
              userId: latestSent.userId,
              domainId: latestSent.domainId,
              senderId: latestSent.senderId,
              draftId: latestSent.draftId,
            };
          }
        }
      }

      if (!originalEmail) {
        logger.debug({ rawInReplyTo, rawReferences, from }, 'Could not map inbound email to outbound campaign');
        return;
      }

      const inboundEmail = await prisma.outboundEmail.create({
        data: {
          userId: originalEmail.userId,
          domainId: originalEmail.domainId,
          senderId: originalEmail.senderId || null,
          leadId: originalEmail.leadId,
          campaignId: originalEmail.campaignId,
          subject,
          body,
          isIncoming: true,
          messageId: messageId ? String(messageId).replace(/^<|>$/g, '').trim() : null,
          inReplyTo: cleanInReplyTo,
          fromAddress: from,
          toAddress: to,
          replyToId: originalEmail.id,
          sentAt: new Date(payload.timestamp ? parseInt(payload.timestamp, 10) * 1000 : Date.now()),
          status: 'DELIVERED',
        },
      });

      await prisma.outboundEmail.update({ where: { id: originalEmail.id }, data: { repliedAt: new Date() } });

      const lead = await prisma.lead.update({
        where: { id: originalEmail.leadId },
        data: { outreachStatus: 'REPLIED', status: 'REPLIED' },
      });

      await prisma.leadActivityEvent.create({
        data: {
          leadId: lead.id,
          campaignId: originalEmail.campaignId || null,
          eventType: 'EMAIL_REPLIED',
          metadata: { inboundEmailId: inboundEmail.id, subject, fromAddress: from },
        },
      }).catch(() => {});

      if (originalEmail.campaignId) {
        await sequenceAgentService
          .processInboundTransition(originalEmail.leadId, originalEmail.campaignId, inboundEmail.id, body)
          .catch((err) => {
            logger.error({ err: err?.message }, '[STATE-GRAPH] Transition execution failure');
          });
      } else {
        await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
      }

      const updatedInbound = await prisma.outboundEmail.findUnique({
        where: { id: inboundEmail.id },
        select: { intent: true, sentiment: true },
      });
      const isOooAutoReply = updatedInbound?.intent === 'OUT_OF_OFFICE';

      if (originalEmail.draftId && !isOooAutoReply) {
        await prisma.draft.update({ where: { id: originalEmail.draftId }, data: { replyCount: { increment: 1 } } }).catch(() => {});
      }

      if (!isOooAutoReply) {
        await Promise.allSettled([
          notificationService.create({
            userId: originalEmail.userId,
            title: `New Reply from ${lead.name}`,
            message: `${subject}: "${body.slice(0, 90).replace(/\s+/g, ' ')}..."`,
            type: 'INBOUND_REPLY',
            link: `/inbox`,
            metadata: { leadId: lead.id, emailId: inboundEmail.id, intent: updatedInbound?.intent || null },
          }),
          webhookDispatchService.dispatch({
            userId: originalEmail.userId,
            event: 'lead.replied',
            payload: {
              leadId: lead.id,
              leadEmail: lead.email,
              leadName: lead.name,
              campaignId: originalEmail.campaignId || null,
              emailId: inboundEmail.id,
              subject,
              intent: updatedInbound?.intent || null,
              sentiment: updatedInbound?.sentiment || null,
              snippet: body.slice(0, 240),
              repliedAt: inboundEmail.sentAt.toISOString(),
            },
          }),
        ]);
      }
    } catch (error) {
      logger.error({ error }, 'Failed to process inbound email');
    }
  }
}

export const webhooksService = new WebhooksService();