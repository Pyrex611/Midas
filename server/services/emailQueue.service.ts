import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { emailService } from './email.service';
import { personalisationService } from './personalisation.service';
import { senderService } from './sender.service';
import { artifactService } from './artifact.service';
import { planGuardService } from './billing/planGuard.service';
import { eventTriggerService } from './eventTrigger.service';
import { inferTimezoneFromEmailOrMeta } from '../utils/timezone';
import { ensureUnsubscribeToken, buildUnsubscribeUrl } from '../lib/unsubscribe';
import { contextResolverService } from './contextResolver.service';
import { env } from '../config/env';
import { checkColdSendPreflight, checkColdSendProvider } from './compliance.service';
import { isEmailBlocked } from '../lib/blocklist';

export class EmailQueueService {
  private checkTimezone(timezone: string | null, startHour: number | null, endHour: number | null): boolean {
    if (startHour === null || startHour === undefined || endHour === null || endHour === undefined) return true;
    const tz = timezone || 'UTC';
    try {
      const formatter = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: tz });
      let currentHour = parseInt(formatter.format(new Date()), 10);
      if (currentHour === 24) currentHour = 0;

      return startHour <= endHour
        ? currentHour >= startHour && currentHour < endHour
        : currentHour >= startHour || currentHour < endHour;
    } catch {
      return true;
    }
  }

  private async getRemainingUserSendQuota(userId: string): Promise<number> {
    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    if (!settings?.sendLimit || !settings?.sendPeriod) return Number.MAX_SAFE_INTEGER;

    const periodStart = new Date();
    if (settings.sendPeriod === 'hour') {
      periodStart.setUTCMinutes(0, 0, 0);
    } else {
      periodStart.setUTCHours(0, 0, 0, 0);
    }

    const sentInPeriod = await prisma.outboundEmail.count({
      where: { userId, isIncoming: false, sentAt: { gte: periodStart } },
    });

    return Math.max(0, settings.sendLimit - sentInPeriod);
  }

  async processQueue(): Promise<{
    claimed: number;
    sent: number;
    deferred: number;
    failed: number;
    skippedUnsubscribed: number;
    eventsDispatched?: { claimed: number; sent: number; failed: number };
  }> {
    const summary: {
      claimed: number;
      sent: number;
      deferred: number;
      failed: number;
      skippedUnsubscribed: number;
      eventsDispatched?: { claimed: number; sent: number; failed: number };
    } = { claimed: 0, sent: 0, deferred: 0, failed: 0, skippedUnsubscribed: 0 };

    const userRemainingLimitCache = new Map<string, number>();
    const planLimitCache = new Map<string, boolean>();
    const blocklistCache = new Map<string, Array<{ pattern: string; scope?: string | null }>>();
    const userSettingsCache = new Map<string, any>();
    const artifactMapCache = new Map<string, Record<string, { id?: string; url: string; type: string; title: string }>>();
    const campaignIndexMap = new Map<string, number>();
    const senderResetCache = new Map<string, any>();

    const batchSize = env.SEND_SWEEP_BATCH_SIZE || 5;
    const cooldownSeconds = env.SENDER_COOLDOWN_SECONDS || 20;

    try {
      // Claimed but never handed to a provider: safe to return to the queue.
      await prisma.$executeRaw`
        UPDATE "PendingEmail"
        SET status = 'PENDING'
        WHERE status = 'PROCESSING'
        AND updated_at < NOW() - INTERVAL '10 minutes'
      `;

      // Reached the provider call: the provider may already have accepted it. Never auto-resend;
      // surface it for review instead so a worker crash cannot cause a duplicate email.
      await prisma.$executeRaw`
        UPDATE "PendingEmail"
        SET status = 'FAILED',
            error = 'Held for review: delivery outcome unknown after a worker restart. Check the sender mailbox before re-queuing.'
        WHERE status = 'DISPATCHING'
        AND updated_at < NOW() - INTERVAL '10 minutes'
      `;

      let emailIds: string[] = [];
      try {
        emailIds = await prisma.$transaction(async (tx) => {
          const lockedEmails = await tx.$queryRaw<{ id: string }[]>`
            SELECT p.id FROM "PendingEmail" p
            JOIN "Campaign" c ON p.campaign_id = c.id
            WHERE p.status = 'PENDING'
            AND c.status = 'ACTIVE'
            AND (p.scheduled_at IS NULL OR p.scheduled_at <= NOW())
            ORDER BY p.priority ASC, p.created_at ASC
            LIMIT ${batchSize}
            FOR UPDATE OF p SKIP LOCKED
          `;

          if (lockedEmails.length === 0) return [];
          const ids = lockedEmails.map(e => e.id);

          // A stable key per queued row lets ESPs dedupe retries of the same dispatch.
          for (const id of ids) {
            await tx.pendingEmail.update({
              where: { id },
              data: { status: 'PROCESSING', idempotencyKey: id },
            });
          }

          return ids;
        }, { maxWait: 5000, timeout: 8000 });
      } catch (txErr: any) {
        logger.warn({ err: txErr?.message }, 'Queue claim transaction rolled back or timed out');
      }

      if (emailIds.length > 0) {
        summary.claimed = emailIds.length;

        const emailsToProcess = await prisma.pendingEmail.findMany({
          where: { id: { in: emailIds } },
          include: {
            campaign: {
              include: {
                senderLinks: { include: { sender: { include: { domain: true } } } },
                drafts: { where: { isActive: true, useCase: 'initial' } },
              },
            },
            lead: true,
            draft: true,
            preferredSender: { include: { domain: true } },
          },
        });

        const getFreshSender = async (senderId: string) => {
          if (!senderResetCache.has(senderId)) {
            const resetSender = await senderService.ensureSenderDailyReset(senderId);
            senderResetCache.set(senderId, resetSender);
          }
          return senderResetCache.get(senderId);
        };

        for (const pending of emailsToProcess) {
          let claimedSenderId: string | null = null;
          const releaseClaimedSender = async () => {
            if (!claimedSenderId) return;
            const senderId = claimedSenderId;
            claimedSenderId = null;
            try {
              await prisma.sender.update({ where: { id: senderId }, data: { sentCountToday: { decrement: 1 } } });
            } catch {}
          };
          try {
            const campaign = pending.campaign;
            const lead = pending.lead;

            if (campaign.status !== 'ACTIVE') {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING' },
              });
              summary.deferred++;
              continue;
            }

            if (lead.status === 'UNSUBSCRIBED' || lead.status === 'BOUNCED') {
              await prisma.pendingEmail.delete({ where: { id: pending.id } });
              summary.skippedUnsubscribed++;
              continue;
            }

            if (!blocklistCache.has(pending.userId)) {
              blocklistCache.set(pending.userId, await prisma.blocklist.findMany({ where: { userId: pending.userId } }));
            }
            if (isEmailBlocked(lead.email, blocklistCache.get(pending.userId) || [], 'cold_outreach')) {
              await prisma.pendingEmail.delete({ where: { id: pending.id } });
              summary.skippedUnsubscribed++;
              continue;
            }

            let effectiveTz = campaign.timezone;
            let effectiveStartHour = campaign.activeStartHour;
            let effectiveEndHour = campaign.activeEndHour;

            if (campaign.useRecipientTimezone) {
              const inferred = lead.timezone || inferTimezoneFromEmailOrMeta(lead.email, lead.enrichedData);
              if (inferred) {
                effectiveTz = inferred;
                if (!lead.timezone) {
                  prisma.lead.update({ where: { id: lead.id }, data: { timezone: inferred } }).catch(() => {});
                }
              }
              effectiveStartHour = campaign.activeStartHour ?? 7;
              effectiveEndHour = campaign.activeEndHour ?? 18;
            }

            if (!this.checkTimezone(effectiveTz, effectiveStartHour, effectiveEndHour)) {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 60 * 60 * 1000) },
              });
              summary.deferred++;
              continue;
            }

            if (!planLimitCache.has(pending.userId)) {
              planLimitCache.set(pending.userId, await planGuardService.isOverMonthlyEmailLimit(pending.userId));
            }
            if (planLimitCache.get(pending.userId)) {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 60 * 60 * 1000) },
              });
              summary.deferred++;
              continue;
            }

            if (!userRemainingLimitCache.has(pending.userId)) {
              userRemainingLimitCache.set(pending.userId, await this.getRemainingUserSendQuota(pending.userId));
            }
            if ((userRemainingLimitCache.get(pending.userId) ?? 0) <= 0) {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 60 * 60 * 1000) },
              });
              summary.deferred++;
              continue;
            }

            if (!userSettingsCache.has(pending.userId)) {
              userSettingsCache.set(
                pending.userId,
                await prisma.userSettings.findUnique({ where: { userId: pending.userId } })
              );
            }
            const userSettings = userSettingsCache.get(pending.userId);

            const activeSenders = campaign.senderLinks
              .map(l => l.sender)
              .filter(s => s.status === 'active' && s.domain.status === 'active');

            if (activeSenders.length === 0) throw new Error('No active senders linked to this campaign');

            const providerGate = checkColdSendPreflight({
              providers: [
                ...activeSenders.map((s: any) => s.domain?.espProvider),
                ...(pending.preferredSender?.domain ? [pending.preferredSender.domain.espProvider] : []),
              ],
              physicalAddress: userSettings?.physicalAddress,
              hasOptOut: true,
            });
            if (providerGate.ok === false) throw new Error(providerGate.error);

            const allowedSenders = activeSenders.filter((s: any) => checkColdSendProvider(s.domain?.espProvider).ok);
            if (allowedSenders.length === 0) {
              const check = checkColdSendProvider(activeSenders[0]?.domain?.espProvider);
              throw new Error(check.ok === false ? check.error : 'No cold-eligible senders are linked to this campaign');
            }
            activeSenders.splice(0, activeSenders.length, ...allowedSenders);

            if (!campaignIndexMap.has(campaign.id)) {
              campaignIndexMap.set(campaign.id, campaign.lastDomainIndex);
            }

            let selectedSender: any = null;
            let selectedOffset = 0;
            let hadCapacityAvailable = false;

            const isCooledDown = (sender: any) => {
              const msSinceLast = sender.lastDispatchedAt
                ? Date.now() - new Date(sender.lastDispatchedAt).getTime()
                : Infinity;
              return msSinceLast >= cooldownSeconds * 1000;
            };

            // Preferred sender first; when it is full or cooling down, fall through to the rotation loop.
            if (
              pending.preferredSender &&
              pending.preferredSender.status === 'active' &&
              pending.preferredSender.domain.status === 'active'
            ) {
              const preferred = await getFreshSender(pending.preferredSender.id);
              if (preferred && preferred.sentCountToday < preferred.dailyLimit) {
                hadCapacityAvailable = true;
                if (isCooledDown(preferred)) selectedSender = preferred;
              }
            }

            if (!selectedSender) {
              const baseIdx = campaignIndexMap.get(campaign.id) || 0;
              for (let offset = 0; offset < activeSenders.length; offset++) {
                const candidateRaw = activeSenders[(baseIdx + offset) % activeSenders.length];
                const candidate = await getFreshSender(candidateRaw.id);
                if (!candidate) continue;

                if (candidate.sentCountToday < candidate.dailyLimit) {
                  hadCapacityAvailable = true;
                  if (isCooledDown(candidate)) {
                    selectedSender = candidate;
                    selectedOffset = offset;
                    break;
                  }
                }
              }
            }

            if (!selectedSender) {
              if (hadCapacityAvailable) {
                await prisma.pendingEmail.update({
                  where: { id: pending.id },
                  data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 25_000) },
                });
              } else {
                const tomorrow = new Date();
                tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
                tomorrow.setUTCHours(campaign.sendHourUTC || 9, 0, 0, 0);

                await prisma.pendingEmail.update({
                  where: { id: pending.id },
                  data: { status: 'PENDING', scheduledAt: tomorrow },
                });
              }
              summary.deferred++;
              continue;
            }

            const claimResult = await prisma.$queryRaw<{ id: string }[]>`
              UPDATE "Sender"
              SET "sent_count_today" = "sent_count_today" + 1,
                  "last_dispatched_at" = NOW()
              WHERE id = ${selectedSender.id} AND "sent_count_today" < "daily_limit"
              RETURNING id
            `;

            if (claimResult.length === 0) {
              selectedSender.sentCountToday = selectedSender.dailyLimit;
              const tomorrow = new Date();
              tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
              tomorrow.setUTCHours(campaign.sendHourUTC || 9, 0, 0, 0);

              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: tomorrow },
              });
              summary.deferred++;
              continue;
            }

            selectedSender.sentCountToday += 1;
            selectedSender.lastDispatchedAt = new Date();
            claimedSenderId = selectedSender.id;
            campaignIndexMap.set(campaign.id, (campaignIndexMap.get(campaign.id) || 0) + selectedOffset + 1);

            if (!artifactMapCache.has(pending.userId)) {
              artifactMapCache.set(
                pending.userId,
                await artifactService.getArtifactMapForUser(pending.userId)
              );
            }

            const rawArtifacts = artifactMapCache.get(pending.userId) || {};
            const artifacts = typeof artifactService.trackArtifactMap === 'function'
              ? artifactService.trackArtifactMap(rawArtifacts, { leadId: lead.id })
              : rawArtifacts;

            const unsubscribeToken = await ensureUnsubscribeToken(lead.id, lead.unsubscribeToken);
            const unsubscribeUrl = buildUnsubscribeUrl(unsubscribeToken);

            // Adaptive draft routing: if this is an initial step and multi-tier drafts exist, pick the best tier for this lead
            let effectiveDraftId = pending.draftId;
            let rawSubject = pending.subject;
            let rawBody = pending.body;

            if (pending.priority === 1 && campaign.drafts && campaign.drafts.length > 1) {
              const prospectCtx = contextResolverService.resolve({
                lead,
                senderName: selectedSender.displayName || campaign.senderName,
                companyName: userSettings?.companyName,
              });
              const chosenDraft = contextResolverService.selectBestDraftForLead(campaign.drafts, prospectCtx);
              if (chosenDraft) {
                effectiveDraftId = chosenDraft.id;
                rawSubject = chosenDraft.subject;
                rawBody = chosenDraft.body;
              }
            }

            const { subject, body, unresolved } = personalisationService.personalise(
              lead,
              rawSubject,
              rawBody,
              campaign.reference,
              selectedSender.displayName || campaign.senderName,
              unsubscribeUrl,
              {
                companyName: userSettings?.companyName,
                physicalAddress: userSettings?.physicalAddress,
                customOptOutText: userSettings?.customOptOutText,
                artifacts,
              }
            );

            // Never send an email with a missing value. Release the sender's slot and hold it for the user to fix.
            if (unresolved.length > 0) {
              selectedSender.sentCountToday = Math.max(0, selectedSender.sentCountToday - 1);
              await releaseClaimedSender();
              throw new Error(`Held for review: no value for ${unresolved.join(', ')}. Add it to the lead, or use a fallback such as {{${unresolved[0]}|your team}}.`);
            }

            const fromEmail = `${selectedSender.localPart}@${selectedSender.domain.domainName}`;
            const dispatchKey = pending.id;

            // Moving to DISPATCHING is the point of no return: the recovery sweep never requeues it.
            const dispatchMark = await prisma.pendingEmail.updateMany({
              where: { id: pending.id, status: 'PROCESSING' },
              data: { status: 'DISPATCHING', idempotencyKey: dispatchKey },
            });
            if (dispatchMark.count === 0) {
              await releaseClaimedSender();
              continue;
            }

            const outboundRecord = await prisma.outboundEmail.create({
              data: {
                userId: pending.userId,
                domainId: selectedSender.domainId,
                senderId: selectedSender.id,
                fromAddress: fromEmail,
                toAddress: lead.email,
                leadId: pending.leadId,
                campaignId: pending.campaignId,
                draftId: effectiveDraftId,
                subject,
                body,
                status: 'PROCESSING',
                idempotencyKey: dispatchKey,
              },
            });

            const result = await emailService.sendEmailNow(
              { ...selectedSender.domain, senderLocalPart: selectedSender.localPart },
              lead.email,
              subject,
              body.replace(/\n/g, '<br>'),
              body,
              outboundRecord.id,
              selectedSender.displayName || campaign.senderName,
              pending.inReplyTo,
              unsubscribeUrl,
              { leadId: pending.leadId, campaignId: pending.campaignId, idempotencyKey: dispatchKey },
              {
                brandName: userSettings?.companyName,
                brandInitials: userSettings?.brandInitials,
                brandColorHex: userSettings?.brandColorHex,
                logoUrl: userSettings?.logoUrl,
                brandingEnabled: userSettings?.brandingEnabled,
              }
            );

            if (result.success) {
              // The provider has accepted the message; finish every bookkeeping write atomically
              // so a partial write can never leave a sent email looking unsent (or vice versa).
              await prisma.$transaction([
                prisma.outboundEmail.update({
                  where: { id: outboundRecord.id },
                  data: { status: 'SENT', messageId: result.messageId, sentAt: new Date() },
                }),
                prisma.campaign.update({
                  where: { id: campaign.id },
                  data: { lastDomainIndex: campaignIndexMap.get(campaign.id) },
                }),
                prisma.lead.update({
                  where: { id: pending.leadId },
                  data: { outreachStatus: 'SENT', status: 'CONTACTED' },
                }),
                prisma.leadActivityEvent.create({
                  data: {
                    leadId: pending.leadId,
                    campaignId: pending.campaignId,
                    eventType: 'EMAIL_SENT',
                    metadata: {
                      outboundEmailId: outboundRecord.id,
                      senderId: selectedSender.id,
                      sender: fromEmail,
                    },
                  },
                }),
                ...(effectiveDraftId
                  ? [prisma.draft.update({ where: { id: effectiveDraftId }, data: { sentCount: { increment: 1 } } })]
                  : []),
                prisma.pendingEmail.delete({ where: { id: pending.id } }),
              ]);
              // The provider accepted the message, so the sender's daily slot is now permanently consumed.
              claimedSenderId = null;

              await planGuardService.recordEmailSent(pending.userId, 1);
              void import('../lib/track').then(({ trackFirstEvent }) => trackFirstEvent({ userId: pending.userId, event: 'first_email_sent', source: 'campaign_queue' })).catch(() => {});

              userRemainingLimitCache.set(
                pending.userId,
                Math.max(0, (userRemainingLimitCache.get(pending.userId) ?? 1) - 1)
              );
              summary.sent++;
              logger.info({ leadId: pending.leadId, sender: fromEmail }, 'Email Sent Successfully');
            } else {
              selectedSender.sentCountToday = Math.max(0, selectedSender.sentCountToday - 1);
              await prisma.outboundEmail.update({
                where: { id: outboundRecord.id },
                data: { status: 'FAILED', error: result.error },
              });
              throw new Error(result.error);
            }
          } catch (error: any) {
            await releaseClaimedSender();
            const errMsg = error?.message || 'Unknown send failure';
            const isTransient = /\b429\b|ECONNREFUSED|ENOTFOUND|EAI_AGAIN/i.test(errMsg);
            const match = String(pending.error || '').match(/^\[retry:(\d+)\]/);
            const prevRetries = match ? parseInt(match[1], 10) : 0;

            if (isTransient && prevRetries < 2) {
              const nextRetry = prevRetries + 1;
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: {
                  status: 'PENDING',
                  scheduledAt: new Date(Date.now() + nextRetry * 5 * 60 * 1000),
                  error: `[retry:${nextRetry}] ${errMsg}`,
                },
              });
              summary.deferred++;
              logger.warn({ error: errMsg, pendingId: pending.id, nextRetry }, 'Transient send error — scheduled retry');
            } else {
              summary.failed++;
              logger.error({ error: errMsg, pendingId: pending.id }, 'Queue processing failed for email');
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'FAILED', error: errMsg },
              });
            }
          }
        }
      }

      summary.eventsDispatched = await eventTriggerService.processDueEventDispatches();
    } catch (error) {
      logger.error({ error }, 'Fatal Queue Processing Error');
    }
    return summary;
  }
}

export const emailQueueService = new EmailQueueService();