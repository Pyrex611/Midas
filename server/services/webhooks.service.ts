import crypto from 'crypto';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { tryDecrypt } from '../lib/encryption';
import { sequenceAgentService } from './sequenceAgent.service';
import { notificationService } from './notification.service';
import { webhookDispatchService } from './webhookDispatch.service';
import { transactionalService } from './transactional.service';

export class WebhooksService {
  verifyMailgunSignature(
    timestamp: string,
    token: string,
    signature: string,
    explicitSigningKey?: string
  ): boolean {
    const webhookKey = (explicitSigningKey ?? process.env.MAILGUN_WEBHOOK_KEY ?? '').trim();
    if (!webhookKey || !timestamp || !token || !signature) return false;

    const timestampNumber = Number(timestamp);
    if (!Number.isFinite(timestampNumber) || Math.abs(Math.floor(Date.now() / 1000) - timestampNumber) > 15 * 60) {
      return false;
    }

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

    if (candidateDomains.length === 0 && outboundIdHint && !outboundIdHint.startsWith('tc_')) {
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
    let domainId: string | undefined;
    if (tags && typeof tags === 'object' && !Array.isArray(tags)) {
      outboundEmailId = tags.outbound_email_id;
      domainId = tags.domain_id;
    } else if (Array.isArray(tags)) {
      outboundEmailId = tags.find((t: any) => t.name === 'outbound_email_id')?.value;
      domainId = tags.find((t: any) => t.name === 'domain_id')?.value;
    }

    const eventMap: Record<string, string> = {
      'email.delivered': 'delivered',
      'email.opened': 'opened',
      'email.clicked': 'clicked',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.delivery_delayed': 'failed',
    };

    const rawTo = Array.isArray(data.to) ? data.to[0] : data.to;
    const recipient = rawTo ? (String(rawTo).match(/<(.+)>/)?.[1] || String(rawTo)).trim().toLowerCase() : undefined;
    const txEvent =
      eventType === 'email.delivered'
        ? 'delivered'
        : eventType === 'email.bounced'
          ? 'bounced'
          : eventType === 'email.complained'
            ? 'complained'
            : eventType === 'email.failed'
              ? 'failed'
              : null;
    if (txEvent) {
      const handled = await transactionalService
        .handleProviderDeliveryEvent({
          provider: 'resend',
          event: txEvent,
          outboundId: outboundEmailId,
          messageId: data.email_id || data.id || null,
          recipient,
          error: data.bounce?.message || data.reason || null,
          occurredAt: payload.created_at ? new Date(payload.created_at) : undefined,
        })
        .catch((err: any) => {
          logger.warn({ err: err?.message }, '[RESEND] Transactional status update failed');
          return false;
        });
      if (handled) return;
    }

    if (!outboundEmailId) return;

    const mapped = eventMap[eventType];
    if (!mapped) return;

    const fromStr = String(data.from || '');
    const fromDomain = fromStr.includes('@') ? (fromStr.match(/@([a-z0-9.-]+)/i)?.[1] || '').toLowerCase() : undefined;

    await this.processDeliverabilityEvent({
      'event-data': {
        event: mapped,
        recipient,
        domain: fromDomain,
        timestamp: Math.floor(new Date(payload.created_at || Date.now()).getTime() / 1000),
        'user-variables': { outbound_email_id: outboundEmailId, ...(domainId ? { domain_id: domainId } : {}) },
        'delivery-status': { message: data.bounce?.message || data.reason || eventType },
      },
    });
  }

  private async dispatchEmailDelivered(outboundEmailId: string, eventData: any, deliveredAt: Date) {
    const recipient = String(eventData.recipient || eventData['recipient-email'] || '').trim().toLowerCase() || null;
    const payload: Record<string, any> = {
      outboundEmailId,
      recipient,
      deliveredAt: deliveredAt.toISOString(),
      messageType: 'outbound',
    };
    let userId: string | undefined;

    if (outboundEmailId.startsWith('tc_seq_')) {
      if (outboundEmailId.startsWith('tc_seq_test_')) return;
      const delivery = await prisma.sequenceDelivery
        .findUnique({
          where: { id: outboundEmailId.slice('tc_seq_'.length) },
          select: { id: true, userId: true, recipientId: true, stepId: true, subscriptionId: true },
        })
        .catch(() => null);
      if (!delivery) return;
      userId = delivery.userId;
      payload.messageType = 'sequence';
      payload.recipientId = delivery.recipientId;
      payload.sequenceDeliveryId = delivery.id;
      payload.stepId = delivery.stepId;
      payload.subscriptionId = delivery.subscriptionId;
    } else if (outboundEmailId.startsWith('tc_welcome_') || outboundEmailId.startsWith('tc_doi_')) {
      const isDoi = outboundEmailId.startsWith('tc_doi_');
      const recipientId = outboundEmailId.slice(isDoi ? 'tc_doi_'.length : 'tc_welcome_'.length);
      const rec = await prisma.newsletterRecipient
        .findUnique({
          where: { id: recipientId },
          select: { id: true, userId: true, email: true, gongId: true },
        })
        .catch(() => null);
      if (!rec) return;
      userId = rec.userId;
      payload.messageType = isDoi ? 'double_opt_in' : 'welcome';
      payload.recipientId = rec.id;
      payload.gongId = rec.gongId;
      if (!payload.recipient) payload.recipient = rec.email;
    } else if (outboundEmailId.startsWith('tc_recover_')) {
      const session = await prisma.captureSession
        .findUnique({
          where: { id: outboundEmailId.slice('tc_recover_'.length) },
          select: { id: true, userId: true, email: true, gongId: true },
        })
        .catch(() => null);
      if (!session) return;
      userId = session.userId;
      payload.messageType = 'cart_recovery';
      payload.captureSessionId = session.id;
      payload.gongId = session.gongId;
      if (!payload.recipient) payload.recipient = session.email;
    } else if (
      outboundEmailId.startsWith('tc_evt_') ||
      outboundEmailId.startsWith('tc_digest_') ||
      outboundEmailId.startsWith('tc_preview_') ||
      outboundEmailId.startsWith('tc_cprev_')
    ) {
      return;
    } else if (outboundEmailId.startsWith('tc_')) {
      const item = await prisma.newsletterQueueItem
        .findUnique({
          where: { id: outboundEmailId.slice('tc_'.length) },
          select: { id: true, userId: true, recipientId: true, broadcastId: true },
        })
        .catch(() => null);
      if (!item) return;
      userId = item.userId;
      payload.messageType = 'newsletter';
      payload.recipientId = item.recipientId;
      payload.broadcastId = item.broadcastId;
    } else {
      const email = await prisma.outboundEmail
        .findUnique({
          where: { id: outboundEmailId },
          select: { userId: true, leadId: true, campaignId: true, toAddress: true },
        })
        .catch(() => null);
      if (!email) return;
      userId = email.userId;
      payload.leadId = email.leadId;
      payload.campaignId = email.campaignId;
      if (!payload.recipient) payload.recipient = email.toAddress;
    }

    if (!userId) return;
    await webhookDispatchService.dispatch({ userId, event: 'email.delivered', payload }).catch(() => {});
  }

  async processDeliverabilityEvent(payload: any) {
    const eventData = payload['event-data'];
    if (!eventData) return;

    const outboundEmailId = eventData['user-variables']?.outbound_email_id;
    const eventType = eventData.event;
    const now = new Date((eventData.timestamp || Math.floor(Date.now() / 1000)) * 1000);
    const messageIdHeader = String(
      eventData?.message?.headers?.['message-id'] ||
        eventData?.message?.headers?.['Message-Id'] ||
        eventData?.['message-id'] ||
        eventData?.messageId ||
        ''
    ).trim();
    const txRecipientRaw = eventData.recipient || eventData['recipient-email'];
    const txEvent =
      eventType === 'delivered'
        ? 'delivered'
        : eventType === 'bounced' || (eventType === 'failed' && eventData.severity !== 'temporary')
          ? 'bounced'
          : eventType === 'complained'
            ? 'complained'
            : null;
    if (txEvent) {
      const handled = await transactionalService
        .handleProviderDeliveryEvent({
          provider: 'mailgun',
          event: txEvent,
          outboundId: outboundEmailId || null,
          messageId: messageIdHeader || null,
          recipient: txRecipientRaw ? String(txRecipientRaw).trim().toLowerCase() : null,
          error: eventData['delivery-status']?.message || eventData['delivery-status']?.description || eventData.reject?.reason || null,
          occurredAt: now,
        })
        .catch((err: any) => {
          logger.warn({ err: err?.message }, '[MAILGUN] Transactional status update failed');
          return false;
        });
      if (handled) return;
    }

    if (!outboundEmailId) return;

    // Delivery confirmation: the receiving server accepted the message (shown as double ticks in the inbox).
    if (eventType === 'delivered') {
      try {
        if (!outboundEmailId.startsWith('tc_')) {
          await prisma.outboundEmail.updateMany({ where: { id: outboundEmailId, deliveredAt: null }, data: { deliveredAt: now } }).catch(() => undefined);
        }
        await this.dispatchEmailDelivered(outboundEmailId, eventData, now);
      } catch (err: any) {
        logger.warn({ err: err?.message, outboundEmailId }, 'Failed to record delivered webhook');
      }
      return;
    }

    try {
      if (outboundEmailId.startsWith('tc_')) {
        const isBounceOrFail = eventType === 'bounced' || eventType === 'failed';
        const isComplaint = eventType === 'complained';
        if (!isBounceOrFail && !isComplaint) return;

        let resolvedDomainId: string | undefined = eventData['user-variables']?.domain_id;
        let resolvedUserId: string | undefined;

        if (!resolvedDomainId && eventData.domain) {
          const dom = await prisma.domain.findFirst({
            where: { domainName: String(eventData.domain).toLowerCase().trim() },
            select: { id: true, userId: true },
          });
          resolvedDomainId = dom?.id;
          resolvedUserId = dom?.userId;
        } else if (resolvedDomainId) {
          const dom = await prisma.domain.findUnique({
            where: { id: resolvedDomainId },
            select: { userId: true },
          });
          resolvedUserId = dom?.userId;
        }

        const recipientEmail = String(eventData.recipient || eventData['recipient-email'] || '').trim().toLowerCase();
        const nextStatus = isBounceOrFail ? 'BOUNCED' : 'UNSUBSCRIBED';
        let targetRecipientId: string | null = null;

        if (outboundEmailId.startsWith('tc_welcome_')) {
          targetRecipientId = outboundEmailId.replace(/^tc_welcome_/, '');
        } else if (outboundEmailId.startsWith('tc_recover_')) {
          const sessionId = outboundEmailId.replace(/^tc_recover_/, '');
          const sess = await prisma.captureSession.findUnique({
            where: { id: sessionId },
            select: { userId: true, email: true },
          });
          if (sess) {
            resolvedUserId = resolvedUserId || sess.userId;
            await prisma.captureSession.update({ where: { id: sessionId }, data: { status: 'SUPPRESSED' } });
            await prisma.newsletterRecipient.updateMany({
              where: { userId: sess.userId, email: sess.email },
              data: { status: nextStatus },
            });
          }
        } else if (
          !outboundEmailId.startsWith('tc_evt_') &&
          !outboundEmailId.startsWith('tc_digest_') &&
          !outboundEmailId.startsWith('tc_preview_') &&
          !outboundEmailId.startsWith('tc_cprev_')
        ) {
          const queueItemId = outboundEmailId.replace(/^tc_/, '');
          const queueItem = await prisma.newsletterQueueItem.findUnique({
            where: { id: queueItemId },
            include: { broadcast: { include: { gong: { include: { dedicatedSender: true } } } } },
          });
          if (queueItem) {
            targetRecipientId = queueItem.recipientId;
            resolvedUserId = resolvedUserId || queueItem.userId;
            resolvedDomainId = resolvedDomainId || queueItem.broadcast?.gong?.dedicatedSender?.domainId || undefined;
            if (isBounceOrFail) {
              await prisma.newsletterQueueItem.update({
                where: { id: queueItemId },
                data: { status: 'FAILED', error: eventData['delivery-status']?.message || 'Bounced' },
              });
            }
          }
        }

        if (targetRecipientId) {
          await prisma.newsletterRecipient.updateMany({
            where: { id: targetRecipientId },
            data: { status: nextStatus },
          });
          await prisma.gongSubscription.updateMany({
            where: { recipientId: targetRecipientId },
            data: { status: 'UNSUBSCRIBED' },
          });
          await prisma.newsletterQueueItem.deleteMany({
            where: { recipientId: targetRecipientId, status: 'PENDING' },
          });
        } else if (
          resolvedUserId &&
          recipientEmail &&
          !outboundEmailId.startsWith('tc_preview_') &&
          !outboundEmailId.startsWith('tc_cprev_') &&
          !outboundEmailId.startsWith('tc_digest_')
        ) {
          const recs = await prisma.newsletterRecipient.findMany({
            where: { userId: resolvedUserId, email: recipientEmail },
            select: { id: true },
          });
          if (recs.length > 0) {
            const recIds = recs.map((r) => r.id);
            await prisma.newsletterRecipient.updateMany({
              where: { id: { in: recIds } },
              data: { status: nextStatus },
            });
            await prisma.gongSubscription.updateMany({
              where: { recipientId: { in: recIds } },
              data: { status: 'UNSUBSCRIBED' },
            });
            await prisma.newsletterQueueItem.deleteMany({
              where: { recipientId: { in: recIds }, status: 'PENDING' },
            });
          }
          await prisma.lead.updateMany({
            where: { userId: resolvedUserId, email: recipientEmail },
            data: { status: nextStatus, outreachStatus: nextStatus },
          });
        }

        if (resolvedDomainId) {
          await this.updateDomainHealth(resolvedDomainId, isBounceOrFail ? 'bounce' : 'complaint', true);
        }
        return;
      }

      const email = await prisma.outboundEmail.findUnique({
        where: { id: outboundEmailId },
        include: { domain: true },
      });
      if (!email) return;

      if (eventType === 'opened' && !email.openedAt) {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { openedAt: now } });
      } else if (eventType === 'clicked' && !email.clickedAt) {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { clickedAt: now } });
      } else if (eventType === 'bounced' || eventType === 'failed') {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { bouncedAt: now, status: 'BOUNCED' } });
        await prisma.lead.update({ where: { id: email.leadId }, data: { outreachStatus: 'BOUNCED', status: 'BOUNCED' } });
        await prisma.pendingEmail.deleteMany({ where: { leadId: email.leadId } });
        const bouncedLead = await prisma.lead.findUnique({ where: { id: email.leadId }, select: { customAttributes: true } }).catch(() => null);
        webhookDispatchService.dispatch({
          userId: email.userId,
          event: 'lead.bounced',
          payload: {
            leadId: email.leadId,
            email: email.toAddress,
            campaignId: email.campaignId,
            bouncedAt: now.toISOString(),
            externalId: (bouncedLead?.customAttributes as any)?.externalId ?? null,
            customAttributes: bouncedLead?.customAttributes ?? null,
          },
        }).catch(() => {});
        if (email.domainId) await this.updateDomainHealth(email.domainId, 'bounce');
      } else if (eventType === 'complained') {
        await prisma.outboundEmail.update({ where: { id: outboundEmailId }, data: { spamComplaint: true } });
        await prisma.lead.update({ where: { id: email.leadId }, data: { status: 'UNSUBSCRIBED', outreachStatus: 'UNSUBSCRIBED' } });
        await prisma.pendingEmail.deleteMany({ where: { leadId: email.leadId } });
        const unsubLead = await prisma.lead.findUnique({ where: { id: email.leadId }, select: { customAttributes: true } }).catch(() => null);
        webhookDispatchService.dispatch({
          userId: email.userId,
          event: 'lead.unsubscribed',
          payload: {
            leadId: email.leadId,
            email: email.toAddress,
            reason: 'spam_complaint',
            externalId: (unsubLead?.customAttributes as any)?.externalId ?? null,
            customAttributes: unsubLead?.customAttributes ?? null,
          },
        }).catch(() => {});
        if (email.domainId) await this.updateDomainHealth(email.domainId, 'complaint');
      }
    } catch (error) {
      logger.error({ error }, 'Deliverability webhook processing error');
    }
  }

  private async updateDomainHealth(domainId: string, type: 'bounce' | 'complaint', isTc: boolean = false) {
    const domain = await prisma.domain.findUnique({ where: { id: domainId } });
    if (!domain) return;

    const [totalSentRaw, bouncedCount, complaintCount, tcSentCount] = await Promise.all([
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: { in: ['SENT', 'BOUNCED'] } } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: 'BOUNCED' } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, spamComplaint: true } }),
      isTc ? prisma.newsletterQueueItem.count({ where: { userId: domain.userId, status: { in: ['SENT', 'FAILED'] } } }) : Promise.resolve(0),
    ]);

    const effectiveBounced = isTc
      ? Math.max(bouncedCount, domain.bounceCount + (type === 'bounce' ? 1 : 0))
      : bouncedCount;
    const effectiveComplaints = isTc && type === 'complaint'
      ? Math.max(1, complaintCount + 1)
      : complaintCount;

    const totalSent = Math.max(1, totalSentRaw + (isTc ? tcSentCount : 0));
    const newBounceRate = Number((effectiveBounced / totalSent).toFixed(4));
    const newComplaintRate = Number((effectiveComplaints / totalSent).toFixed(4));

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
        bounceCount: effectiveBounced,
        status,
      },
    });
  }

  async processInboundEmail(payload: any) {
    try {
      const messageId = payload['Message-Id'] || payload['message-id'];
      const rawInReplyTo = payload['In-Reply-To'] || payload['in-reply-to'] || payload['References'] || payload['references'];
      const from = payload.sender || payload.from;
      const to = payload.recipient || payload.to;
      const subject = payload.subject || 'Re: Outreach';
      const body = payload['stripped-text'] || payload['body-plain'] || payload['stripped-html'] || '';

      const refTokens = String(rawInReplyTo || '')
        .split(/[\s,]+/)
        .map((s) => s.replace(/^<|>$/g, '').trim())
        .filter(Boolean);
      const cleanInReplyTo = refTokens[0] || null;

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
      if (refTokens.length > 0) {
        const msgIdCandidates = Array.from(new Set([...refTokens, ...refTokens.map((t) => `<${t}>`)]));
        originalEmail = await prisma.outboundEmail.findFirst({
          where: { isIncoming: false, messageId: { in: msgIdCandidates } },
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
        logger.debug({ rawInReplyTo, from }, 'Could not map inbound email to outbound campaign');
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
      void import('../lib/track').then(({ trackFirstEvent }) => trackFirstEvent({ userId: originalEmail.userId, event: 'first_reply_received', source: 'inbound' })).catch(() => {});

      let detectedIntent: string | null = null;
      if (originalEmail.campaignId) {
        await sequenceAgentService
          .processInboundTransition(originalEmail.leadId, originalEmail.campaignId, inboundEmail.id, body)
          .catch((err) => {
            logger.error({ err: err?.message }, '[STATE-GRAPH] Transition execution failure');
          });
        const refreshed = await prisma.outboundEmail.findUnique({
          where: { id: inboundEmail.id },
          select: { intent: true },
        });
        detectedIntent = refreshed?.intent || null;
      }

      if (detectedIntent === 'OUT_OF_OFFICE') {
        const oooLead = await prisma.lead.findUnique({ where: { id: originalEmail.leadId } });
        if (oooLead) {
          notificationService.create({
            userId: originalEmail.userId,
            title: `Out-of-Office Auto-Freeze: ${oooLead.name}`,
            message: `Sequence paused automatically until prospect returns.`,
            type: 'INFO',
            link: '/inbox',
            metadata: { leadId: oooLead.id, emailId: inboundEmail.id, intent: 'OUT_OF_OFFICE' },
          }).catch(() => {});
        }
        return;
      }

      if (originalEmail.draftId) {
        await prisma.draft.update({ where: { id: originalEmail.draftId }, data: { replyCount: { increment: 1 } } }).catch(() => {});
      }

      const lead =
        detectedIntent === 'UNSUBSCRIBE_REQUEST'
          ? await prisma.lead.findUnique({ where: { id: originalEmail.leadId } })
          : await prisma.lead.update({
              where: { id: originalEmail.leadId },
              data: { outreachStatus: 'REPLIED', status: 'REPLIED' },
            });

      if (!lead) return;

      if (!originalEmail.campaignId) {
        await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
      }

      await prisma.leadActivityEvent.create({
        data: {
          leadId: lead.id,
          campaignId: originalEmail.campaignId || null,
          eventType: 'EMAIL_REPLIED',
          metadata: { inboundEmailId: inboundEmail.id, subject, fromAddress: from, intent: detectedIntent },
        },
      }).catch(() => {});

      await Promise.allSettled([
        notificationService.notifyCampaignTeam((lead as any).campaignId, originalEmail.userId, {
          title: `New Reply from ${lead.name}`,
          message: `${subject}: "${body.slice(0, 90).replace(/\s+/g, ' ')}..."`,
          type: 'INBOUND_REPLY',
          link: `/inbox`,
          metadata: { leadId: lead.id, emailId: inboundEmail.id },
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
            intent: detectedIntent,
            snippet: body.slice(0, 240),
            repliedAt: inboundEmail.sentAt.toISOString(),
            externalId: (lead.customAttributes as any)?.externalId ?? null,
            customAttributes: lead.customAttributes ?? null,
          },
        }),
      ]);
    } catch (error) {
      logger.error({ error }, 'Failed to process inbound email');
    }
  }
}

export const webhooksService = new WebhooksService();