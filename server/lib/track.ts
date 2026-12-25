import prisma from './prisma';
import { logger } from '../config/logger';

export type ProductEventName =
  | 'signup_completed'
  | 'campaign_created'
  | 'leads_added'
  | 'mailbox_connected'
  | 'first_email_sent'
  | 'first_reply_received'
  | 'plan_upgraded';

export interface TrackEventInput {
  userId: string;
  event: ProductEventName;
  source?: string;
  properties?: Record<string, unknown>;
}

/** Best-effort funnel event write. Analytics must never break the action that triggered it. */
export async function trackEvent(input: TrackEventInput): Promise<void> {
  try {
    if (!input?.userId || !input?.event) return;
    await prisma.productEvent.create({
      data: {
        userId: input.userId,
        event: input.event,
        source: input.source ? String(input.source).slice(0, 80) : null,
        properties: (input.properties || undefined) as any,
      },
    });
  } catch (err: any) {
    logger.warn({ err: err?.message, event: input?.event }, '[TRACK] Failed to record product event');
  }
}

/** Records an activation event at most once per user (best effort). */
export async function trackFirstEvent(input: TrackEventInput): Promise<void> {
  try {
    if (!input?.userId || !input?.event) return;
    const existing = await prisma.productEvent.findFirst({
      where: { userId: input.userId, event: input.event },
      select: { id: true },
    });
    if (existing) return;
    await trackEvent(input);
  } catch (err: any) {
    logger.warn({ err: err?.message, event: input?.event }, '[TRACK] Failed to record first product event');
  }
}
