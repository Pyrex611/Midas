import crypto from 'crypto';
import { Request } from 'express';
import prisma from '../lib/prisma';
import { isEmailBlocked } from '../lib/blocklist';
import { getInfraOrigin, getPublicOrigin } from '../lib/urls';
import { emailService } from './email.service';
import { personalisationService } from './personalisation.service';
import { senderService } from './sender.service';
import { artifactService } from './artifact.service';
import { planGuardService } from './billing/planGuard.service';
import { webhookDispatchService } from './webhookDispatch.service';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { sequenceService } from './sequence.service';

const RECOVERY_COOLDOWN_DAYS = 14;

export function extractEnrichedContext(req: Request, rawMetadata: any): Record<string, any> {
  const ua = String(req.headers['user-agent'] || '');
  const lowerUa = ua.toLowerCase();

  let deviceType = 'Desktop';
  if (/ipad|tablet|playbook|silk/i.test(lowerUa)) deviceType = 'Tablet';
  else if (/mobi|android|iphone|ipod/i.test(lowerUa)) deviceType = 'Mobile';

  const country =
    (req.headers['x-vercel-ip-country'] as string) ||
    (req.headers['cf-ipcountry'] as string) ||
    null;

  const baseMeta =
    rawMetadata && typeof rawMetadata === 'object' && !Array.isArray(rawMetadata)
      ? { ...rawMetadata }
      : {};

  return {
    ...baseMeta,
    ...(country ? { country: country.toUpperCase() } : {}),
    deviceType,
  };
}

export class CaptureRecoveryService {
  public async capturePartial(options: {
    userId: string;
    gongId: string;
    clientToken: string;
    email: string;
    partialData?: Record<string, any>;
  }) {
    const cleanEmail = options.email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid email address is required');
    }

    const cleanClientToken = options.clientToken.trim().slice(0, 120) || crypto.randomUUID();

    const [blocklist, existingRecipient] = await Promise.all([
      prisma.blocklist.findMany({ where: { userId: options.userId } }),
      prisma.newsletterRecipient.findUnique({
        where: { userId_email: { userId: options.userId, email: cleanEmail } },
        include: {
          gongSubscriptions: { where: { gongId: options.gongId } },
        },
      }),
    ]);

    if (isEmailBlocked(cleanEmail, blocklist, 'newsletter')) {
      return { status: 'SUPPRESSED' };
    }

    if (existingRecipient) {
      if (existingRecipient.status === 'UNSUBSCRIBED' || existingRecipient.status === 'BOUNCED') {
        return { status: 'SUPPRESSED' };
      }

      const subForGong = existingRecipient.gongSubscriptions?.[0];
      if (
        (subForGong && subForGong.status === 'SUBSCRIBED') ||
        (existingRecipient.gongId === options.gongId && existingRecipient.status === 'SUBSCRIBED')
      ) {
        return { status: 'ALREADY_SUBSCRIBED' };
      }
    }

    const existingSession = await prisma.captureSession.findUnique({
      where: {
        gongId_clientToken: {
          gongId: options.gongId,
          clientToken: cleanClientToken,
        },
      },
    });

    if (
      existingSession &&
      (existingSession.status === 'COMPLETED' || existingSession.status === 'RECOVERED')
    ) {
      return { status: existingSession.status, sessionId: existingSession.id };
    }

    const mergedPartialData = {
      ...((existingSession?.partialData as Record<string, any>) || {}),
      ...(options.partialData || {}),
    };

    const session = await prisma.captureSession.upsert({
      where: {
        gongId_clientToken: {
          gongId: options.gongId,
          clientToken: cleanClientToken,
        },
      },
      update: {
        email: cleanEmail,
        partialData: mergedPartialData,
        lastTouchedAt: new Date(),
        ...(existingSession?.status === 'SUPPRESSED' ? { status: 'INCOMPLETE' } : {}),
      },
      create: {
        userId: options.userId,
        gongId: options.gongId,
        clientToken: cleanClientToken,
        email: cleanEmail,
        partialData: mergedPartialData,
        status: 'INCOMPLETE',
        resumeToken: crypto.randomBytes(16).toString('hex'),
        lastTouchedAt: new Date(),
      },
    });

    webhookDispatchService
      .dispatch({
        userId: options.userId,
        event: 'magnet.captured',
        payload: {
          captureSessionId: session.id,
          email: cleanEmail,
          gongId: options.gongId,
          status: session.status,
          partialData: mergedPartialData,
          capturedAt: new Date().toISOString(),
        },
      })
      .catch(() => {});

    return {
      status: session.status,
      sessionId: session.id,
      clientToken: session.clientToken,
    };
  }

  public async markCompletedForSubscription(
    gongId: string,
    userId: string,
    email: string,
    clientToken?: string
  ) {
    const cleanEmail = email.trim().toLowerCase();
    const candidates = await prisma.captureSession.findMany({
      where: {
        userId,
        gongId,
        status: { in: ['INCOMPLETE', 'PROCESSING', 'RECOVERY_SENT'] },
        OR: [
          { email: cleanEmail },
          ...(clientToken ? [{ clientToken: clientToken.trim() }] : []),
        ],
      },
    });

    for (const sess of candidates) {
      await prisma.captureSession.update({
        where: { id: sess.id },
        data: {
          status: sess.status === 'RECOVERY_SENT' ? 'RECOVERED' : 'COMPLETED',
          completedAt: new Date(),
        },
      });
    }
  }

  public async recoverByToken(resumeToken: string) {
    const session = await prisma.captureSession.findUnique({
      where: { resumeToken },
      include: {
        gong: {
          include: {
            dedicatedSender: { include: { domain: true } },
          },
        },
      },
    });

    if (!session) return null;

    return {
      completed: false,
      session,
      gong: session.gong,
    };
  }

  public async completeRecoveryByToken(resumeToken: string, opts?: { name?: string }) {
    const session = await prisma.captureSession.findUnique({
      where: { resumeToken },
      include: {
        gong: {
          include: {
            dedicatedSender: { include: { domain: true } },
          },
        },
      },
    });

    if (!session) return null;

    if (
      session.status === 'RECOVERED' ||
      session.status === 'COMPLETED' ||
      session.status === 'COMPLETING'
    ) {
      return { completed: true, alreadyCompleted: true, session, gong: session.gong };
    }

    const cleanEmail = session.email.trim().toLowerCase();
    const partial = (session.partialData as Record<string, any>) || {};
    const providedName = typeof opts?.name === 'string' ? opts.name.trim() : '';
    const name = providedName || (typeof partial.name === 'string' && partial.name.trim() ? partial.name.trim() : null);
    const cadence = typeof partial.cadence === 'string' ? partial.cadence : session.gong.cadence || 'weekly';

    const [blocklist, existingSub, lead] = await Promise.all([
      prisma.blocklist.findMany({ where: { userId: session.userId } }),
      prisma.newsletterRecipient.findUnique({
        where: { userId_email: { userId: session.userId, email: cleanEmail } },
        select: { id: true, unsubscribeToken: true, status: true, tags: true },
      }),
      prisma.lead.findUnique({
        where: { userId_email: { userId: session.userId, email: cleanEmail } },
        select: { status: true },
      }),
    ]);

    // Reuse the normal subscribe suppression rules: recovery must never revive opted-out or blocked addresses.
    const suppressed =
      isEmailBlocked(cleanEmail, blocklist, 'newsletter') ||
      existingSub?.status === 'UNSUBSCRIBED' ||
      existingSub?.status === 'BOUNCED' ||
      lead?.status === 'UNSUBSCRIBED' ||
      lead?.status === 'BOUNCED';
    if (suppressed) {
      return { completed: false, suppressed: true, session, gong: session.gong };
    }

    if (!existingSub) {
      await planGuardService.assertSubscriberCapacity(session.userId, 1);
    }

    // Atomic claim: only one completion request may apply side effects or send welcome/DOI mail.
    const claimed = await prisma.captureSession.updateMany({
      where: { id: session.id, status: session.status },
      data: { status: 'COMPLETING', lastTouchedAt: new Date() },
    });
    if (claimed.count === 0) {
      return { completed: true, alreadyCompleted: true, session, gong: session.gong };
    }

    try {
      const gongTags = Array.isArray(session.gong.tags) ? session.gong.tags : [];
      const cleanTags = Array.from(
        new Set<string>([
          ...(existingSub?.tags || []),
          ...gongTags,
          `gong:${session.gong.slug}`,
          'cart_recovered',
        ])
      );

      const needsDoi = Boolean(session.gong.doubleOptInEnabled);
      const confirmToken = needsDoi ? crypto.randomBytes(16).toString('hex') : null;
      const initialStatus = needsDoi ? 'PENDING_CONFIRMATION' : 'SUBSCRIBED';

      const unsubToken = existingSub?.unsubscribeToken || crypto.randomBytes(16).toString('hex');

      const recipient = await prisma.newsletterRecipient.upsert({
        where: { userId_email: { userId: session.userId, email: cleanEmail } },
        update: {
          ...(name ? { name } : {}),
          cadence,
          status: initialStatus,
          ...(confirmToken ? { confirmationToken: confirmToken } : {}),
          gongId: session.gongId,
          tags: cleanTags,
          metadata: partial,
        },
        create: {
          userId: session.userId,
          email: cleanEmail,
          name,
          cadence,
          gongId: session.gongId,
          source: 'cart_recovery',
          status: initialStatus,
          tags: cleanTags,
          metadata: partial,
          unsubscribeToken: unsubToken,
          confirmationToken: confirmToken,
        },
      });

      await prisma.gongSubscription.upsert({
        where: {
          gongId_recipientId: { gongId: session.gongId, recipientId: recipient.id },
        },
        update: { cadence, status: 'SUBSCRIBED' },
        create: {
          gongId: session.gongId,
          recipientId: recipient.id,
          cadence,
          status: 'SUBSCRIBED',
        },
      });
      if (!needsDoi) {
        await sequenceService
          .enrolForGongRecipient(session.userId, session.gongId, recipient.id)
          .catch((err) => logger.warn({ err: err?.message, gongId: session.gongId, recipientId: recipient.id }, '[SEQUENCES] Enrolment on recovery failed'));
      }

      await prisma.captureSession.update({
        where: { id: session.id },
        data: {
          status: 'RECOVERED',
          completedAt: new Date(),
        },
      });

      if (needsDoi && confirmToken) {
        const confirmUrl = `${getInfraOrigin()}/api/public/town-crier/confirm/${confirmToken}`;
        const doiBody = `Hi ${recipient.name || 'there'},\n\nPlease confirm your subscription to ${session.gong.name} by clicking below:\n\n${confirmUrl}`;
        const activeDoiSender =
          session.gong.dedicatedSender?.status === 'active'
            ? session.gong.dedicatedSender
            : await prisma.sender.findFirst({ where: { userId: session.userId, status: 'active', domain: { status: 'active' } }, include: { domain: true } });
        if (activeDoiSender) {
          await emailService
            .sendEmailNow(
              { ...activeDoiSender.domain, senderLocalPart: activeDoiSender.localPart },
              cleanEmail,
              `Confirm your subscription to ${session.gong.name}`,
              doiBody.replace(/\n/g, '<br>'),
              doiBody,
              `tc_doi_${recipient.id}`,
              activeDoiSender.displayName || session.gong.name
            )
            .catch((err) => logger.warn({ err: err?.message }, '[CART-RECOVERY] DOI confirmation dispatch failed'));
        }
      }

      return {
        completed: true,
        needsConfirmation: needsDoi,
        session,
        gong: session.gong,
        recipient,
      };
    } catch (err) {
      await prisma.captureSession
        .updateMany({
          where: { id: session.id, status: 'COMPLETING' },
          data: { status: session.status },
        })
        .catch(() => {});
      throw err;
    }
  }

  private async resolveEligibleSender(userId: string, gong: any): Promise<any | null> {
    if (gong?.dedicatedSender && gong.dedicatedSender.status === 'active' && gong.dedicatedSender.domain?.status === 'active') {
      return senderService.ensureSenderDailyReset(gong.dedicatedSender.id);
    }

    const userSettings = await prisma.userSettings.findUnique({
      where: { userId },
      include: { dedicatedNewsletterSender: { include: { domain: true } } },
    });

    if (
      userSettings?.dedicatedNewsletterSender &&
      userSettings.dedicatedNewsletterSender.status === 'active' &&
      userSettings.dedicatedNewsletterSender.domain?.status === 'active'
    ) {
      return senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
    }

    const rawSenders = await prisma.sender.findMany({
      where: { userId, status: 'active', domain: { status: 'active' } },
      include: { domain: true },
    });

    for (const raw of rawSenders) {
      const s = await senderService.ensureSenderDailyReset(raw.id);
      if (s && s.sentCountToday < Math.max(5, Math.floor(s.dailyLimit * 0.5))) {
        return s;
      }
    }

    return null;
  }

  public async processDueRecoveries(): Promise<{ claimed: number; sent: number; suppressed: number; deferred: number }> {
    const summary = { claimed: 0, sent: 0, suppressed: 0, deferred: 0 };
    const cooldownSeconds = env.SENDER_COOLDOWN_SECONDS || 20;

    try {
      await prisma.$executeRaw`
        UPDATE "CaptureSession"
        SET status = 'INCOMPLETE'
        WHERE status IN ('PROCESSING', 'COMPLETING')
        AND last_touched_at < NOW() - INTERVAL '10 minutes'
      `;

      let sessionIds: string[] = [];
      try {
        sessionIds = await prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT cs.id FROM "CaptureSession" cs
            JOIN "Gong" g ON cs.gong_id = g.id
            WHERE cs.status = 'INCOMPLETE'
            AND g.cart_recovery_enabled = true
            AND cs.last_touched_at <= NOW() - (GREATEST(1, g.cart_recovery_delay_minutes) * INTERVAL '1 minute')
            ORDER BY cs.last_touched_at ASC
            LIMIT 5
            FOR UPDATE OF cs SKIP LOCKED
          `;

          if (locked.length === 0) return [];
          const ids = locked.map((r) => r.id);

          await tx.captureSession.updateMany({
            where: { id: { in: ids } },
            data: { status: 'PROCESSING' },
          });

          return ids;
        }, { maxWait: 5000, timeout: 8000 });
      } catch (txErr: any) {
        logger.warn({ err: txErr?.message }, '[CART-RECOVERY] Claim transaction rolled back');
        return summary;
      }

      if (sessionIds.length === 0) return summary;
      summary.claimed = sessionIds.length;

      const sessions = await prisma.captureSession.findMany({
        where: { id: { in: sessionIds } },
        include: {
          gong: {
            include: {
              dedicatedSender: { include: { domain: true } },
            },
          },
        },
      });

      const fourteenDaysAgo = new Date(Date.now() - RECOVERY_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
      const publicOrigin = getPublicOrigin();

      for (const sess of sessions) {
        try {
          const [blocklist, recipient, recentRecovery, overPlanLimit] = await Promise.all([
            prisma.blocklist.findMany({ where: { userId: sess.userId } }),
            prisma.newsletterRecipient.findUnique({
              where: { userId_email: { userId: sess.userId, email: sess.email } },
              include: { gongSubscriptions: { where: { gongId: sess.gongId } } },
            }),
            prisma.captureSession.findFirst({
              where: {
                userId: sess.userId,
                email: sess.email,
                id: { not: sess.id },
                recoverySentAt: { gte: fourteenDaysAgo },
              },
              select: { id: true },
            }),
            planGuardService.isOverMonthlyEmailLimit(sess.userId),
          ]);

          if (isEmailBlocked(sess.email, blocklist, 'newsletter') || recentRecovery) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'SUPPRESSED' },
            });
            summary.suppressed++;
            continue;
          }

          if (recipient) {
            if (recipient.status === 'UNSUBSCRIBED' || recipient.status === 'BOUNCED') {
              await prisma.captureSession.update({
                where: { id: sess.id },
                data: { status: 'SUPPRESSED' },
              });
              summary.suppressed++;
              continue;
            }

            const subForGong = recipient.gongSubscriptions?.[0];
            if (
              (subForGong && subForGong.status === 'SUBSCRIBED') ||
              (recipient.gongId === sess.gongId && recipient.status === 'SUBSCRIBED')
            ) {
              await prisma.captureSession.update({
                where: { id: sess.id },
                data: { status: 'COMPLETED', completedAt: new Date() },
              });
              summary.suppressed++;
              continue;
            }
          }

          if (overPlanLimit) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'INCOMPLETE' },
            });
            summary.deferred++;
            continue;
          }

          const eligibleSender = await this.resolveEligibleSender(sess.userId, sess.gong);
          if (!eligibleSender) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'INCOMPLETE' },
            });
            summary.deferred++;
            continue;
          }

          if (eligibleSender.lastDispatchedAt) {
            const msSinceLast = Date.now() - new Date(eligibleSender.lastDispatchedAt).getTime();
            if (msSinceLast < cooldownSeconds * 1000) {
              await prisma.captureSession.update({
                where: { id: sess.id },
                data: { status: 'INCOMPLETE' },
              });
              summary.deferred++;
              continue;
            }
          }

          const claimResult = await prisma.$queryRaw<{ id: string }[]>`
            UPDATE "Sender"
            SET "sent_count_today" = "sent_count_today" + 1,
                "last_dispatched_at" = NOW()
            WHERE id = ${eligibleSender.id} AND "sent_count_today" < "daily_limit"
            RETURNING id
          `;

          if (claimResult.length === 0) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'INCOMPLETE' },
            });
            summary.deferred++;
            continue;
          }

          const [userSettings, artifacts] = await Promise.all([
            prisma.userSettings.findUnique({ where: { userId: sess.userId } }),
            artifactService.getArtifactMapForUser(sess.userId),
          ]);

          const completeUrl = `${publicOrigin}/api/public/town-crier/recover/${sess.resumeToken}?complete=1`;
          const resumeUrl = `${publicOrigin}/api/public/town-crier/recover/${sess.resumeToken}`;
          const partial = (sess.partialData as Record<string, any>) || {};
          const prospectLead = {
            name: typeof partial.name === 'string' ? partial.name : '',
            email: sess.email,
            company: typeof partial.company === 'string' ? partial.company : '',
            position: typeof partial.position === 'string' ? partial.position : '',
          };

          const rawSubject =
            sess.gong.cartRecoveryMode === 'custom' && sess.gong.cartRecoverySubject?.trim()
              ? sess.gong.cartRecoverySubject
              : `Finish subscribing to {{gongName}}`;

          const rawBody =
            sess.gong.cartRecoveryMode === 'custom' && sess.gong.cartRecoveryBody?.trim()
              ? sess.gong.cartRecoveryBody
              : `Hi {{name|there}},\n\nWe noticed you started subscribing to {{gongName}} but didn't get a chance to finish.\n\nComplete your signup in one click here: {{complete_url}}\n\nOr update your details before joining: {{resume_url}}`;

          const hydratedSubject = rawSubject.replace(/\{\{gongName\}\}/gi, sess.gong.name);
          const hydratedBody = rawBody
            .replace(/\{\{gongName\}\}/gi, sess.gong.name)
            .replace(/\{\{complete_url\}\}/gi, completeUrl)
            .replace(/\{\{resume_url\}\}/gi, resumeUrl);

          const { subject, body } = personalisationService.personalise(
            prospectLead,
            hydratedSubject,
            hydratedBody,
            null,
            eligibleSender.displayName || userSettings?.companyName || 'The Team',
            undefined,
            {
              companyName: userSettings?.companyName,
              physicalAddress: userSettings?.physicalAddress,
              artifacts,
            }
          );

          const sendRes = await emailService.sendEmailNow(
            { ...eligibleSender.domain, senderLocalPart: eligibleSender.localPart },
            sess.email,
            subject,
            body.replace(/\n/g, '<br>'),
            body,
            `tc_recover_${sess.id}`,
            eligibleSender.displayName || userSettings?.companyName || null,
            undefined,
            undefined,
            undefined,
            {
              brandName: userSettings?.companyName,
              brandInitials: userSettings?.brandInitials,
              brandColorHex: userSettings?.brandColorHex,
              logoUrl: userSettings?.logoUrl,
              brandingEnabled: userSettings?.brandingEnabled ?? true,
              templateStyle: sess.gong.templateStyle || 'card',
            }
          );

          if (sendRes.success) {
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'RECOVERY_SENT', recoverySentAt: new Date() },
            });
            await planGuardService.recordEmailSent(sess.userId, 1);
            summary.sent++;

            webhookDispatchService.dispatch({
              userId: sess.userId,
              event: 'gong.abandoned',
              payload: {
                captureSessionId: sess.id,
                email: sess.email,
                gongId: sess.gongId,
                gongSlug: sess.gong.slug,
                partialData: partial,
                recoverySentAt: new Date().toISOString(),
              },
            }).catch(() => {});
          } else {
            await prisma.sender.update({
              where: { id: eligibleSender.id },
              data: { sentCountToday: { decrement: 1 } },
            });
            await prisma.captureSession.update({
              where: { id: sess.id },
              data: { status: 'INCOMPLETE' },
            });
            summary.deferred++;
          }
        } catch (err: any) {
          logger.error({ err: err?.message, sessionId: sess.id }, '[CART-RECOVERY] Processing item failed');
          await prisma.captureSession.update({
            where: { id: sess.id },
            data: { status: 'INCOMPLETE' },
          });
          summary.deferred++;
        }
      }
    } catch (error) {
      logger.error({ error }, '[CART-RECOVERY] Fatal sweep error');
    }

    return summary;
  }
}

export const captureRecoveryService = new CaptureRecoveryService();