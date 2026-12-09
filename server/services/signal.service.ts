import prisma from '../lib/prisma';
import { eventTriggerService } from './eventTrigger.service';
import { reconcileCampaignQueue } from './queueReconciliation.service';
import { logger } from '../config/logger';

export interface IngestSignalInput {
  email: string;
  source?: string;
  eventName: string;
  summary?: string;
  properties?: Record<string, any>;
  idempotencyKey?: string;
  campaignId?: string;
  upsertsLead?: boolean;
}

export class SignalService {
  public async ingestSignal(userId: string, input: IngestSignalInput) {
    const cleanEmail = (input.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid email address is required');
    }

    const eventName = (input.eventName || '').trim();
    if (!eventName) {
      throw new Error('eventName is required');
    }

    const props = input.properties && typeof input.properties === 'object' ? input.properties : {};
    const signalPayload = {
      source: (input.source || props.source || 'webhook').toString().trim(),
      eventName,
      summary: input.summary?.trim() || props.summary || props.signal_summary || null,
      properties: props,
      receivedAt: new Date().toISOString(),
    };

    const existingLead = await prisma.lead.findUnique({
      where: { userId_email: { userId, email: cleanEmail } },
    });

    let targetCampaignId = existingLead?.campaignId || null;
    if (input.campaignId) {
      const ownedCampaign = await prisma.campaign.findFirst({
        where: { id: input.campaignId, userId },
        select: { id: true },
      });
      if (ownedCampaign) targetCampaignId = ownedCampaign.id;
    }

    let lead = existingLead;
    if (existingLead) {
      const prevCustom =
        existingLead.customAttributes && typeof existingLead.customAttributes === 'object'
          ? (existingLead.customAttributes as Record<string, any>)
          : {};

      lead = await prisma.lead.update({
        where: { id: existingLead.id },
        data: {
          signalData: signalPayload,
          customAttributes: { ...prevCustom, ...props },
          lastSignalAt: new Date(),
          ...(props.company && !existingLead.company ? { company: String(props.company) } : {}),
          ...(props.position || props.jobTitle || props.role
            ? { position: String(props.position || props.jobTitle || props.role) }
            : {}),
          ...(targetCampaignId && !existingLead.campaignId
            ? { campaignId: targetCampaignId, outreachStatus: 'PENDING' }
            : {}),
        },
      });
    } else if (input.upsertsLead !== false) {
      const resolvedName =
        (typeof props.name === 'string' && props.name.trim()) ||
        (props.firstName ? `${props.firstName} ${props.lastName || ''}`.trim() : cleanEmail.split('@')[0]);

      lead = await prisma.lead.create({
        data: {
          userId,
          email: cleanEmail,
          name: resolvedName,
          company: props.company ? String(props.company) : null,
          position: props.position || props.jobTitle || props.role ? String(props.position || props.jobTitle || props.role) : null,
          signalData: signalPayload,
          customAttributes: props,
          lastSignalAt: new Date(),
          campaignId: targetCampaignId,
          outreachStatus: targetCampaignId ? 'PENDING' : null,
        },
      });
    }

    if (lead && targetCampaignId) {
      reconcileCampaignQueue(targetCampaignId, userId).catch((err) => {
        logger.warn({ err: err?.message }, '[SIGNALS] Queue reconciliation after signal ingest failed');
      });
    }

    const eventOutcome = await eventTriggerService.trackEvent(userId, {
      email: cleanEmail,
      eventName,
      properties: { ...props, source: signalPayload.source, ...(signalPayload.summary ? { signal_summary: signalPayload.summary } : {}) },
      idempotencyKey: input.idempotencyKey,
    });

    return {
      success: true,
      leadId: lead?.id || null,
      signal: signalPayload,
      ...eventOutcome,
    };
  }
}

export const signalService = new SignalService();