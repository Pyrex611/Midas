import crypto from 'crypto';
import prisma from '../lib/prisma';
import { isEmailBlocked } from '../lib/blocklist';
import { emailService } from './email.service';
import { personalisationService } from './personalisation.service';
import { senderService } from './sender.service';
import { artifactService } from './artifact.service';
import { planGuardService } from './billing/planGuard.service';
import { reconcileCampaignQueue } from './queueReconciliation.service';
import { webhookDispatchService } from './webhookDispatch.service';
import { logger } from '../config/logger';
import { sequenceService } from './sequence.service';

export class EventTriggerService {
  private matchesConditions(properties: Record<string, any> | undefined, conditions: any): boolean {
    if (!conditions || typeof conditions !== 'object' || Object.keys(conditions).length === 0) {
      return true;
    }
    const props = properties || {};
    for (const [key, expected] of Object.entries(conditions)) {
      if (props[key] !== expected) return false;
    }
    return true;
  }

  private interpolateEventProperties(template: string, properties?: Record<string, any>): string {
    if (!properties) return template;
    return template.replace(/\{\{event\.([a-zA-Z0-9_]+)\}\}/g, (_m, propName) => {
      const val = properties[propName];
      return val !== undefined && val !== null ? String(val) : '';
    });
  }

  private async resolveEventSender(userId: string, preferredSenderId?: string | null): Promise<any | null> {
    if (preferredSenderId) {
      const s = await prisma.sender.findFirst({
        where: { id: preferredSenderId, userId, status: 'active', domain: { status: 'active' } },
        include: { domain: true },
      });
      if (s) return senderService.ensureSenderDailyReset(s.id);
    }

    const userSettings = await prisma.userSettings.findUnique({
      where: { userId },
      include: { dedicatedNewsletterSender: { include: { domain: true } } },
    });

    if (
      userSettings?.dedicatedNewsletterSender?.status === 'active' &&
      userSettings.dedicatedNewsletterSender.domain?.status === 'active'
    ) {
      return senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
    }

    const fallback = await prisma.sender.findFirst({
      where: { userId, status: 'active', domain: { status: 'active' } },
      include: { domain: true },
    });
    return fallback ? senderService.ensureSenderDailyReset(fallback.id) : null;
  }

  private async executeTransactionalSend(
    userId: string,
    rule: any,
    email: string,
    properties?: Record<string, any>
  ) {
    if (!rule.templateSubject || !rule.templateBody) {
      throw new Error('Transactional trigger rule is missing templateSubject or templateBody');
    }

    if (await planGuardService.isOverMonthlyEmailLimit(userId)) {
      throw new Error('Monthly email plan limit reached');
    }

    const sender = await this.resolveEventSender(userId, rule.senderId);
    if (!sender) {
      throw new Error('No active sending mailbox available for transactional event dispatch');
    }

    const claim = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE "Sender"
      SET "sent_count_today" = "sent_count_today" + 1,
          "last_dispatched_at" = NOW()
      WHERE id = ${sender.id} AND "sent_count_today" < "daily_limit"
      RETURNING id
    `;
    if (claim.length === 0) {
      throw new Error('Assigned sender mailbox reached daily quota');
    }

    const [userSettings, artifacts] = await Promise.all([
      prisma.userSettings.findUnique({ where: { userId } }),
      artifactService.getArtifactMapForUser(userId),
    ]);

    const rawSubj = this.interpolateEventProperties(rule.templateSubject, properties);
    const rawBody = this.interpolateEventProperties(rule.templateBody, properties);
    const pseudoLead = {
      email,
      name: typeof properties?.name === 'string' ? properties.name : email.split('@')[0],
      company: typeof properties?.company === 'string' ? properties.company : null,
      position: typeof properties?.position === 'string' ? properties.position : null,
    };

    const { subject, body } = personalisationService.personalise(
      pseudoLead,
      rawSubj,
      rawBody,
      null,
      sender.displayName || userSettings?.companyName || 'The Team',
      undefined,
      {
        companyName: userSettings?.companyName,
        physicalAddress: userSettings?.physicalAddress,
        artifacts,
      }
    );

    const res = await emailService.sendEmailNow(
      { ...sender.domain, senderLocalPart: sender.localPart },
      email,
      subject,
      body.replace(/\n/g, '<br>'),
      body,
      `tc_evt_${Date.now()}`,
      sender.displayName || userSettings?.companyName || null,
      undefined,
      undefined,
      undefined,
      {
        brandName: userSettings?.companyName,
        brandInitials: userSettings?.brandInitials,
        brandColorHex: userSettings?.brandColorHex,
        logoUrl: userSettings?.logoUrl,
        brandingEnabled: userSettings?.brandingEnabled ?? true,
        templateStyle: rule.templateStyle || 'card',
      }
    );

    if (!res.success) {
      await prisma.sender.update({
        where: { id: sender.id },
        data: { sentCountToday: { decrement: 1 } },
      });
      throw new Error(res.error || 'ESP rejected transactional event email');
    }

    await planGuardService.recordEmailSent(userId, 1);
  }

  async trackEvent(
    userId: string,
    input: { email: string; eventName: string; properties?: Record<string, any>; idempotencyKey?: string }
  ) {
    const cleanEmail = (input.email || '').trim().toLowerCase();
    const cleanEventName = (input.eventName || '').trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid recipient email address is required');
    }
    if (!cleanEventName) {
      throw new Error('eventName is required');
    }

    if (input.idempotencyKey?.trim()) {
      const existing = await prisma.behavioralEvent.findUnique({
        where: {
          userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey.trim() },
        },
      });
      if (existing) {
        return { duplicate: true, event: existing, actionsTriggered: 0 };
      }
    }

    const eventRecord = await prisma.behavioralEvent.create({
      data: {
        userId,
        email: cleanEmail,
        eventName: cleanEventName,
        properties: input.properties || {},
        idempotencyKey: input.idempotencyKey?.trim() || null,
        status: 'PROCESSED',
        processedAt: new Date(),
      },
    });

    const [blocklist, unsubLead, unsubRec, rules] = await Promise.all([
      prisma.blocklist.findMany({ where: { userId } }),
      prisma.lead.findUnique({ where: { userId_email: { userId, email: cleanEmail } }, select: { status: true } }),
      prisma.newsletterRecipient.findUnique({ where: { userId_email: { userId, email: cleanEmail } }, select: { status: true } }),
      prisma.eventTriggerRule.findMany({
        where: { userId, eventName: cleanEventName, isActive: true },
      }),
    ]);

    if (
      isEmailBlocked(cleanEmail, blocklist, 'all') ||
      unsubLead?.status === 'UNSUBSCRIBED' ||
      unsubLead?.status === 'BOUNCED' ||
      unsubRec?.status === 'UNSUBSCRIBED' ||
      unsubRec?.status === 'BOUNCED'
    ) {
      return { duplicate: false, suppressed: true, event: eventRecord, actionsTriggered: 0 };
    }

    let actionsTriggered = 0;

    for (const rule of rules) {
      if (!this.matchesConditions(input.properties, rule.conditionsJson)) continue;

      if (rule.actionType === 'ENROLL_CAMPAIGN' && rule.targetCampaignId) {
        if (isEmailBlocked(cleanEmail, blocklist, 'cold_outreach')) continue;
        const ownedCampaign = await prisma.campaign.findFirst({
          where: { id: rule.targetCampaignId, userId },
          select: { id: true },
        });
        if (!ownedCampaign) continue;
        await prisma.lead.upsert({
          where: { userId_email: { userId, email: cleanEmail } },
          update: { campaignId: rule.targetCampaignId, outreachStatus: 'PENDING' },
          create: {
            userId,
            email: cleanEmail,
            name: typeof input.properties?.name === 'string' ? input.properties.name : cleanEmail.split('@')[0],
            company: typeof input.properties?.company === 'string' ? input.properties.company : null,
            campaignId: rule.targetCampaignId,
            outreachStatus: 'PENDING',
          },
        });
        reconcileCampaignQueue(rule.targetCampaignId, userId).catch(() => {});
        actionsTriggered++;
      } else if (rule.actionType === 'SUBSCRIBE_GONG' && rule.targetGongId) {
        if (isEmailBlocked(cleanEmail, blocklist, 'newsletter')) continue;
        const ownedGong = await prisma.gong.findFirst({
          where: { id: rule.targetGongId, userId },
          select: { id: true },
        });
        if (!ownedGong) continue;
        const existingSub = await prisma.newsletterRecipient.findUnique({
          where: { userId_email: { userId, email: cleanEmail } },
          select: { id: true },
        });
        if (existingSub || !(await planGuardService.assertSubscriberCapacity(userId, 1).then(() => false).catch(() => true))) {
          const rec = await prisma.newsletterRecipient.upsert({
            where: { userId_email: { userId, email: cleanEmail } },
            update: { gongId: rule.targetGongId, status: 'SUBSCRIBED' },
            create: {
              userId,
              email: cleanEmail,
              name: typeof input.properties?.name === 'string' ? input.properties.name : null,
              gongId: rule.targetGongId,
              source: 'behavioral_event',
              status: 'SUBSCRIBED',
              unsubscribeToken: crypto.randomBytes(16).toString('hex'),
            },
          });
          await prisma.gongSubscription.upsert({
            where: { gongId_recipientId: { gongId: rule.targetGongId, recipientId: rec.id } },
            update: { status: 'SUBSCRIBED' },
            create: { gongId: rule.targetGongId, recipientId: rec.id, status: 'SUBSCRIBED' },
          });
          await sequenceService
            .enrolForGongRecipient(userId, rule.targetGongId, rec.id)
            .catch((err) => logger.warn({ err: err?.message, gongId: rule.targetGongId, recipientId: rec.id }, '[SEQUENCES] Enrolment on event trigger failed'));
          actionsTriggered++;
        }
      } else if (rule.actionType === 'SEND_TRANSACTIONAL') {
        if ((rule.delayMinutes || 0) > 0) {
          await prisma.pendingEventDispatch.create({
            data: {
              userId,
              ruleId: rule.id,
              behavioralEventId: eventRecord.id,
              email: cleanEmail,
              scheduledAt: new Date(Date.now() + rule.delayMinutes * 60 * 1000),
              status: 'PENDING',
            },
          });
          actionsTriggered++;
        } else {
          await this.executeTransactionalSend(userId, rule, cleanEmail, input.properties);
          actionsTriggered++;
        }
      }
    }

    webhookDispatchService.dispatch({
      userId,
      event: 'event.tracked',
      payload: {
        eventId: eventRecord.id,
        email: cleanEmail,
        eventName: cleanEventName,
        properties: input.properties || {},
        actionsTriggered,
      },
    }).catch(() => {});

    return { duplicate: false, event: eventRecord, actionsTriggered };
  }

  async processDueEventDispatches(): Promise<{ claimed: number; sent: number; failed: number }> {
    const summary = { claimed: 0, sent: 0, failed: 0 };
    try {
      const ids = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "PendingEventDispatch"
          WHERE status = 'PENDING' AND "scheduled_at" <= NOW()
          ORDER BY "scheduled_at" ASC
          LIMIT 5
          FOR UPDATE SKIP LOCKED
        `;
        if (rows.length === 0) return [];
        const picked = rows.map((r) => r.id);
        await tx.pendingEventDispatch.updateMany({
          where: { id: { in: picked } },
          data: { status: 'PROCESSING' },
        });
        return picked;
      });

      if (ids.length === 0) return summary;
      summary.claimed = ids.length;

      const items = await prisma.pendingEventDispatch.findMany({
        where: { id: { in: ids } },
        include: { rule: true, behavioralEvent: true },
      });

      for (const item of items) {
        try {
          await this.executeTransactionalSend(
            item.userId,
            item.rule,
            item.email,
            (item.behavioralEvent.properties as Record<string, any>) || {}
          );
          await prisma.pendingEventDispatch.update({ where: { id: item.id }, data: { status: 'SENT' } });
          summary.sent++;
        } catch (err: any) {
          await prisma.pendingEventDispatch.update({
            where: { id: item.id },
            data: { status: 'FAILED', error: err?.message || 'Dispatch failed' },
          });
          summary.failed++;
        }
      }
    } catch (err: any) {
      logger.error({ err: err?.message }, '[EVENT-TRIGGER] Delayed event sweep failed');
    }
    return summary;
  }
}

export const eventTriggerService = new EventTriggerService();