import prisma from './prisma';
import { releaseSenderDailySlot } from './senderQuota';
import { emailService } from '../services/email.service';
import { planGuardService } from '../services/billing/planGuard.service';

export interface OutboundDispatchInput {
  userId: string;
  sender: { id: string; localPart: string; [key: string]: any };
  domain: any;
  to: string;
  subject: string;
  body: string;
  outboundEmailId: string;
  fromName?: string | null;
  inReplyTo?: string | null;
  unsubscribeUrl?: string | null;
  trackingContext?: Record<string, any>;
  branding?: Record<string, any>;
  attachments?: any[];
}

export type OutboundDispatchResult = { success: true; messageId?: string } | { success: false; error: string };

/** Sends through the ESP router and settles sender quota, outbound status and plan counters. */
export async function dispatchOutboundEmail(input: OutboundDispatchInput): Promise<OutboundDispatchResult> {
  const result = await emailService.sendEmailNow(
    { ...input.domain, senderLocalPart: input.sender.localPart },
    input.to,
    input.subject,
    input.body.replace(/\n/g, '<br>'),
    input.body,
    input.outboundEmailId,
    input.fromName ?? null,
    input.inReplyTo ?? null,
    input.unsubscribeUrl ?? null,
    input.trackingContext,
    input.branding,
    input.attachments
  );

  if (!result.success) {
    await releaseSenderDailySlot(input.sender.id);
    await prisma.outboundEmail
      .update({ where: { id: input.outboundEmailId }, data: { status: 'FAILED', error: result.error } })
      .catch(() => {});
    return { success: false, error: result.error || 'Failed to dispatch email' };
  }

  await prisma.outboundEmail.update({
    where: { id: input.outboundEmailId },
    data: { status: 'SENT', messageId: result.messageId, sentAt: new Date() },
  });
  await planGuardService.recordEmailSent(input.userId, 1);
  return { success: true, messageId: result.messageId };
}
