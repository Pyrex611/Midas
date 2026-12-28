import { Response, NextFunction } from 'express';
import prisma from '../../lib/prisma';
import { personalisationService } from '../../services/personalisation.service';
import { senderService } from '../../services/sender.service';
import { artifactService } from '../../services/artifact.service';
import { planGuardService } from '../../services/billing/planGuard.service';
import { AuthRequest } from '../../middleware/auth.middleware';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';
import { ensureUnsubscribeToken, buildUnsubscribeUrl } from '../../lib/unsubscribe';
import { checkColdSendPreflight } from '../../services/compliance.service';
import { acquireCronLock, releaseCronLock } from '../../lib/cronLock';
import { claimSenderDailySlot, releaseSenderDailySlot } from '../../lib/senderQuota';
import { dispatchOutboundEmail } from '../../lib/outboundDispatch';

export const getLeadEmailThread = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;

    const lead = await prisma.lead.findFirst({
      where: { id: leadId, campaignId },
    });
    if (!lead) {
      return res.status(404).json({ error: 'Lead not found in this campaign' });
    }

    const [campaign, emails, scheduled, activities] = await Promise.all([
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { senderLinks: { include: { sender: true } } },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId, leadId: lead.id },
        orderBy: { sentAt: 'asc' },
      }),
      prisma.pendingEmail.findMany({
        where: { campaignId, leadId: lead.id, status: { in: ['PENDING', 'PROCESSING'] } },
        include: { draft: true },
        orderBy: { scheduledAt: 'asc' },
      }),
      prisma.leadActivityEvent.findMany({
        where: { leadId: lead.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const activeSender = campaign?.senderLinks.map(l => l.sender).find(s => s.status === 'active');
    const senderName = activeSender?.displayName || activeSender?.localPart || campaign?.senderName || 'The Team';
    const artifacts = campaign ? await artifactService.getArtifactMapForUser(campaign.userId) : undefined;

    const parsedEmails = emails.map(email => ({
      ...email,
      analysis: email.analysis ? (typeof email.analysis === 'string' ? JSON.parse(email.analysis) : email.analysis) : null,
    }));

    const resolvedScheduled = scheduled.map(item => {
      const { subject, body } = personalisationService.personalise(
        lead,
        item.subject,
        item.body,
        campaign?.reference,
        senderName,
        undefined,
        { artifacts }
      );

      return {
        id: item.id,
        isScheduled: true,
        priority: item.priority,
        rawSubject: item.subject,
        rawBody: item.body,
        resolvedSubject: subject,
        resolvedBody: body,
        scheduledAt: item.scheduledAt,
        status: item.status,
      };
    });

    const parsedActivities = activities.map((event) => ({
      id: event.id,
      eventType: event.eventType,
      metadata: event.metadata,
      createdAt: event.createdAt,
    }));

    res.json({
      emails: parsedEmails,
      scheduled: resolvedScheduled,
      activities: parsedActivities,
      activity: parsedActivities,
    });
  } catch (error) {
    next(error);
  }
};

export const updateScheduledEmail = async (req: CampaignRequest, res: Response) => {
  try {
    const campaignId = req.params.campaignId as string;
    const pendingId = req.params.pendingId as string;
    const { subject, body } = req.body;

    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json({ error: 'Subject and body are required' });
    }

    const result = await prisma.pendingEmail.updateMany({
      where: { id: pendingId, campaignId },
      data: { subject: subject.trim(), body: body.trim() },
    });

    if (result.count === 0) {
      return res.status(404).json({ error: 'Scheduled email not found on this campaign' });
    }

    const updated = await prisma.pendingEmail.findUnique({ where: { id: pendingId } });
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to update scheduled email' });
  }
};

export const sendScheduledEmailNow = async (req: CampaignRequest, res: Response) => {
  try {
    const campaignId = req.params.campaignId as string;
    const pendingId = req.params.pendingId as string;
    const userId = req.campaign?.userId || req.user!.id;

    const pending = await prisma.pendingEmail.findFirst({
      where: { id: pendingId, campaignId },
      include: {
        lead: true,
        campaign: {
          include: {
            senderLinks: { include: { sender: { include: { domain: true } } } },
          },
        },
      },
    });

    if (!pending) return res.status(404).json({ error: 'Scheduled email not found on this campaign' });
    if (pending.lead.status === 'UNSUBSCRIBED') {
      await prisma.pendingEmail.delete({ where: { id: pending.id } });
      return res.status(400).json({ error: 'Lead has unsubscribed and cannot be emailed.' });
    }

    // Atomic claim: concurrent clicks or the queue sweeper can never send this row twice.
    const claim = await prisma.pendingEmail.updateMany({
      where: { id: pending.id, campaignId, status: 'PENDING' },
      data: { status: 'PROCESSING', idempotencyKey: pending.id },
    });
    if (claim.count === 0) {
      return res.status(409).json({ error: 'This scheduled email is already being sent or has already been sent.' });
    }

    let claimedSenderId: string | null = null;
    let dispatchStarted = false;
    const releasePending = async (onlyFrom: 'PROCESSING' | 'DISPATCHING') => {
      await prisma.pendingEmail.updateMany({
        where: { id: pending.id, status: onlyFrom },
        data: { status: 'PENDING' },
      }).catch(() => {});
    };
    const releaseSender = async () => {
      if (!claimedSenderId) return;
      const senderId = claimedSenderId;
      claimedSenderId = null;
      await releaseSenderDailySlot(senderId);
    };
    const abort = async (status: number, error: string) => {
      await releaseSender();
      await releasePending('PROCESSING');
      return res.status(status).json({ error });
    };

    try {
      if (await planGuardService.isOverMonthlyEmailLimit(userId)) {
        return await abort(429, 'Monthly workspace email limit reached. Upgrade your plan in Profile -> Billing.');
      }

      const activeSenders = pending.campaign.senderLinks
        .map(l => l.sender)
        .filter(s => s.status === 'active' && s.domain?.status === 'active');

      if (activeSenders.length === 0) {
        return await abort(400, 'No active sending mailboxes attached to this campaign.');
      }

      let sender = activeSenders[0];
      const userSettings = await prisma.userSettings.findUnique({ where: { userId } });
      const gate = checkColdSendPreflight({
        providers: [sender?.domain?.espProvider],
        physicalAddress: userSettings?.physicalAddress,
        hasOptOut: true,
      });
      if (gate.ok === false) return await abort(400, gate.error);

      sender = await senderService.ensureSenderDailyReset(sender.id);

      const claimed = await claimSenderDailySlot(sender.id);
      if (!claimed) {
        return await abort(429, 'Assigned sender mailbox has reached its daily quota limit.');
      }
      claimedSenderId = sender.id;

      const unsubscribeToken = await ensureUnsubscribeToken(pending.lead.id, pending.lead.unsubscribeToken);
      const unsubscribeUrl = buildUnsubscribeUrl(unsubscribeToken);
      const artifacts = await artifactService.getArtifactMapForUser(userId);

      const { subject, body, unresolved } = personalisationService.personalise(
        pending.lead,
        pending.subject,
        pending.body,
        pending.campaign.reference,
        sender.displayName || pending.campaign.senderName,
        unsubscribeUrl,
        {
          companyName: userSettings?.companyName,
          physicalAddress: userSettings?.physicalAddress,
          customOptOutText: userSettings?.customOptOutText,
          artifacts,
        }
      );
      if (unresolved.length > 0) {
        return await abort(
          400,
          `Held for review: no value for ${unresolved.join(', ')}. Add it to the lead, or use a fallback such as {{${unresolved[0]}|your team}}.`
        );
      }

      const fromEmail = `${sender.localPart}@${sender.domain.domainName}`;

      // Point of no return: the recovery sweep never requeues DISPATCHING rows.
      const dispatchMark = await prisma.pendingEmail.updateMany({
        where: { id: pending.id, status: 'PROCESSING' },
        data: { status: 'DISPATCHING', idempotencyKey: pending.id },
      });
      if (dispatchMark.count === 0) {
        return await abort(409, 'This scheduled email is already being sent or has already been sent.');
      }
      dispatchStarted = true;

      const outboundRecord = await prisma.outboundEmail.create({
        data: {
          userId,
          domainId: sender.domainId,
          senderId: sender.id,
          fromAddress: fromEmail,
          toAddress: pending.lead.email,
          leadId: pending.leadId,
          campaignId: pending.campaignId,
          draftId: pending.draftId,
          subject,
          body,
          status: 'PROCESSING',
          idempotencyKey: pending.id,
        },
      });

      const result = await dispatchOutboundEmail({
        userId,
        sender,
        domain: sender.domain,
        to: pending.lead.email,
        subject,
        body,
        outboundEmailId: outboundRecord.id,
        fromName: sender.displayName || pending.campaign.senderName,
        inReplyTo: pending.inReplyTo,
        unsubscribeUrl,
        trackingContext: { leadId: pending.leadId, campaignId: pending.campaignId, idempotencyKey: pending.id },
        branding: {
          brandName: userSettings?.companyName,
          brandInitials: userSettings?.brandInitials,
          brandColorHex: userSettings?.brandColorHex,
          logoUrl: userSettings?.logoUrl,
          brandingEnabled: userSettings?.brandingEnabled,
        },
      });
      claimedSenderId = null;

      if (!result.success) {
        await releasePending('DISPATCHING');
        return res.status(400).json({ error: result.error || 'Failed to dispatch email via ESP' });
      }

      await prisma.lead.update({
        where: { id: pending.leadId },
        data: { outreachStatus: 'SENT', status: 'CONTACTED' },
      });

      await prisma.leadActivityEvent.create({
        data: {
          leadId: pending.leadId,
          campaignId: pending.campaignId,
          eventType: 'EMAIL_SENT',
          metadata: {
            outboundEmailId: outboundRecord.id,
            senderId: sender.id,
            sender: fromEmail,
            isManualOverride: true,
          },
        },
      });

      if (pending.draftId) {
        await prisma.draft.update({ where: { id: pending.draftId }, data: { sentCount: { increment: 1 } } });
      }

      await prisma.pendingEmail.delete({ where: { id: pending.id } });

      res.json({ success: true, message: 'Scheduled email dispatched immediately.' });
    } catch (error: any) {
      await releaseSender();
      if (!dispatchStarted) await releasePending('PROCESSING');
      return res.status(400).json({ error: error.message || 'Failed to dispatch email' });
    }
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to dispatch email' });
  }
};

export const previewLeadWithDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const draftId = req.params.draftId as string;

    const [lead, campaign, draft] = await Promise.all([
      prisma.lead.findFirst({ where: { id: leadId, campaignId } }),
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { senderLinks: { include: { sender: true } } },
      }),
      prisma.draft.findFirst({ where: { id: draftId, campaignId } }),
    ]);

    if (!lead || !campaign || !draft) {
      return res.status(404).json({ error: 'Lead, Campaign, or Draft not found on this campaign' });
    }

    const activeSender = campaign.senderLinks.map(l => l.sender).find(s => s.status === 'active');
    const senderName = activeSender?.displayName || activeSender?.localPart || campaign.senderName || 'The Team';
    const artifacts = await artifactService.getArtifactMapForUser(campaign.userId);

    const { subject, body } = personalisationService.personalise(
      lead,
      draft.subject,
      draft.body,
      campaign.reference,
      senderName,
      undefined,
      { artifacts }
    );

    res.json({ leadId, campaignId, draftId, subject, body });
  } catch (error) {
    next(error);
  }
};

export const sendLeadEmail = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  const campaignId = req.params.campaignId as string;
  const leadId = req.params.leadId as string;
  const lockName = `send:${campaignId}:${leadId}` as const;
  const locked = await acquireCronLock(lockName);
  if (!locked) {
    return res.status(409).json({ error: 'An email to this lead is already being sent. Wait a moment and try again.' });
  }

  try {
    const userId = req.campaign?.userId || req.user!.id;

    const [lead, campaign] = await Promise.all([
      prisma.lead.findFirst({ where: { id: leadId, campaignId } }),
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: {
          drafts: { where: { isActive: true }, orderBy: { createdAt: 'desc' }, take: 1 },
          senderLinks: { include: { sender: { include: { domain: true } } } },
        },
      }),
    ]);

    if (!lead || !campaign) return res.status(404).json({ error: 'Lead or Campaign not found on this campaign' });
    if (lead.status === 'UNSUBSCRIBED') return res.status(400).json({ error: 'This lead has unsubscribed' });

    if (await planGuardService.isOverMonthlyEmailLimit(userId)) {
      return res.status(429).json({ error: 'Monthly workspace email limit reached. Upgrade your plan in Profile -> Billing.' });
    }

    const draft = campaign.drafts[0];
    if (!draft) return res.status(400).json({ error: 'No active draft found' });

    const candidateSender = campaign.senderLinks.map(l => l.sender).find(s => s.status === 'active' && s.domain.status === 'active');
    if (!candidateSender) return res.status(400).json({ error: 'No active sender attached to this campaign' });

    const userSettings = await prisma.userSettings.findUnique({ where: { userId } });
    const gate = checkColdSendPreflight({
      providers: [candidateSender.domain?.espProvider],
      physicalAddress: userSettings?.physicalAddress,
      hasOptOut: true,
    });
    if (gate.ok === false) return res.status(400).json({ error: gate.error });

    const activeSender = await senderService.ensureSenderDailyReset(candidateSender.id);

    const claimed = await claimSenderDailySlot(activeSender.id);
    if (!claimed) {
      return res.status(429).json({ error: 'Assigned sender mailbox has reached its daily quota limit.' });
    }

    const releaseSender = async () => {
      await releaseSenderDailySlot(activeSender.id);
    };

    const unsubscribeToken = await ensureUnsubscribeToken(lead.id, lead.unsubscribeToken);
    const unsubscribeUrl = buildUnsubscribeUrl(unsubscribeToken);
    const artifacts = await artifactService.getArtifactMapForUser(userId);

    const { subject, body, unresolved } = personalisationService.personalise(
      lead,
      draft.subject,
      draft.body,
      campaign.reference,
      activeSender.displayName || campaign.senderName,
      unsubscribeUrl,
      {
        companyName: userSettings?.companyName,
        physicalAddress: userSettings?.physicalAddress,
        customOptOutText: userSettings?.customOptOutText,
        artifacts,
      }
    );
    if (unresolved.length > 0) {
      await releaseSender();
      return res.status(400).json({
        error: `Held for review: no value for ${unresolved.join(', ')}. Add it to the lead, or use a fallback such as {{${unresolved[0]}|your team}}.`,
      });
    }

    const fromEmail = `${activeSender.localPart}@${activeSender.domain.domainName}`;

    const outboundRecord = await prisma.outboundEmail.create({
      data: {
        userId,
        domainId: activeSender.domainId,
        senderId: activeSender.id,
        fromAddress: fromEmail,
        toAddress: lead.email,
        leadId: lead.id,
        campaignId,
        draftId: draft.id,
        subject,
        body,
        status: 'PROCESSING',
      },
    });

    const result = await dispatchOutboundEmail({
      userId,
      sender: activeSender,
      domain: activeSender.domain,
      to: lead.email,
      subject,
      body,
      outboundEmailId: outboundRecord.id,
      fromName: activeSender.displayName || campaign.senderName,
      unsubscribeUrl,
      trackingContext: { leadId: lead.id, campaignId: campaign.id },
      branding: {
        brandName: userSettings?.companyName,
        brandInitials: userSettings?.brandInitials,
        brandColorHex: userSettings?.brandColorHex,
        logoUrl: userSettings?.logoUrl,
        brandingEnabled: userSettings?.brandingEnabled,
      },
    });

    if (!result.success) {
      throw new Error(result.error);
    }

    await prisma.lead.update({
      where: { id: lead.id },
      data: { outreachStatus: 'SENT', status: 'CONTACTED' },
    });

    await prisma.leadActivityEvent.create({
      data: {
        leadId: lead.id,
        campaignId: campaign.id,
        eventType: 'EMAIL_SENT',
        metadata: {
          outboundEmailId: outboundRecord.id,
          senderId: activeSender.id,
          sender: fromEmail,
          isDirectCampaignSend: true,
        },
      },
    });

    // A direct send supersedes any queued copy of the same draft so the sweeper cannot send it twice.
    await prisma.pendingEmail.deleteMany({
      where: { leadId: lead.id, campaignId, draftId: draft.id, status: 'PENDING' },
    });

    res.json({ success: true, message: 'Email sent directly' });
  } catch (error) {
    next(error);
  } finally {
    await releaseCronLock(lockName);
  }
};

export const sendReplyDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const { subject, body } = req.body;
    const userId = req.campaign?.userId || req.user!.id;

    const [lead, campaign] = await Promise.all([
      prisma.lead.findFirst({ where: { id: leadId, campaignId } }),
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { senderLinks: { include: { sender: { include: { domain: true } } } } },
      }),
    ]);

    if (!lead || !campaign) return res.status(404).json({ error: 'Lead or Campaign not found on this campaign' });

    if (await planGuardService.isOverMonthlyEmailLimit(userId)) {
      return res.status(429).json({ error: 'Monthly workspace email limit reached. Upgrade your plan in Profile -> Billing.' });
    }

    const latestIncoming = await prisma.outboundEmail.findFirst({
      where: { leadId: lead.id, campaignId, isIncoming: true },
      orderBy: { sentAt: 'desc' },
    });

    const activeSenders = campaign.senderLinks.map(l => l.sender).filter(s => s.status === 'active' && s.domain.status === 'active');
    if (activeSenders.length === 0) return res.status(400).json({ error: 'No active sender found' });
    const chosen = activeSenders.find(s => s.domainId === latestIncoming?.domainId) || activeSenders[0];
    const activeSender = await senderService.ensureSenderDailyReset(chosen.id);

    const claimed = await claimSenderDailySlot(activeSender.id);
    if (!claimed) {
      return res.status(429).json({ error: 'Assigned sender mailbox has reached its daily quota limit.' });
    }

    const [userSettings, artifacts] = await Promise.all([
      prisma.userSettings.findUnique({ where: { userId } }),
      artifactService.getArtifactMapForUser(userId),
    ]);

    const { subject: pSubject, body: pBody } = personalisationService.personalise(
      lead,
      subject,
      body,
      campaign.reference,
      activeSender.displayName || campaign.senderName,
      undefined,
      { artifacts }
    );

    const fromEmail = `${activeSender.localPart}@${activeSender.domain.domainName}`;

    const outboundRecord = await prisma.outboundEmail.create({
      data: {
        userId,
        domainId: activeSender.domainId,
        senderId: activeSender.id,
        fromAddress: fromEmail,
        toAddress: lead.email,
        leadId: lead.id,
        campaignId,
        subject: pSubject,
        body: pBody,
        isIncoming: false,
        status: 'PROCESSING',
        replyToId: latestIncoming?.id,
      },
    });

    const result = await dispatchOutboundEmail({
      userId,
      sender: activeSender,
      domain: activeSender.domain,
      to: lead.email,
      subject: pSubject,
      body: pBody,
      outboundEmailId: outboundRecord.id,
      fromName: activeSender.displayName || campaign.senderName,
      inReplyTo: latestIncoming?.messageId,
      trackingContext: { leadId: lead.id, campaignId: campaign.id, isReply: true },
      branding: {
        brandName: userSettings?.companyName,
        brandInitials: userSettings?.brandInitials,
        brandColorHex: userSettings?.brandColorHex,
        logoUrl: userSettings?.logoUrl,
        brandingEnabled: userSettings?.brandingEnabled,
      },
    });

    if (!result.success) {
      throw new Error(result.error);
    }

    await prisma.leadActivityEvent.create({
      data: {
        leadId: lead.id,
        campaignId: campaign.id,
        eventType: 'EMAIL_SENT',
        metadata: {
          outboundEmailId: outboundRecord.id,
          senderId: activeSender.id,
          sender: fromEmail,
          isReplyDraft: true,
        },
      },
    });

    await prisma.draft.deleteMany({ where: { leadId: lead.id, campaignId, isReplyDraft: true } });

    res.json({ success: true, message: 'Reply sent' });
  } catch (error) {
    next(error);
  }
};