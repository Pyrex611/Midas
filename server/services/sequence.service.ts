import prisma from '../lib/prisma';
import { logger } from '../config/logger';
import { env } from '../config/env';
import { getInfraOrigin, getPublicOrigin } from '../lib/urls';
import { isEmailBlocked } from '../lib/blocklist';
import { emailService } from './email.service';
import { personalisationService } from './personalisation.service';
import { senderService } from './sender.service';
import { artifactService } from './artifact.service';
import { planGuardService } from './billing/planGuard.service';
import { sandboxService } from './sandbox.service';

const VALID_TEMPLATE_STYLES = ['card', 'editorial', 'minimal', 'plain'] as const;
const MAX_SUBJECT_CHARS = 300;
const MAX_BODY_CHARS = 100_000;
const MAX_DELAY_HOURS = 8760;
export const QUIET_START_HOUR = 21;
export const QUIET_END_HOUR = 8;

export class SequenceServiceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'SequenceServiceError';
    this.status = status;
  }
}

export interface SequenceStepMetrics {
  total: number;
  sent: number;
  pending: number;
  skipped: number;
  failed: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
}

export interface SequenceSweepSummary {
  claimed: number;
  sent: number;
  deferred: number;
  skipped: number;
  failed: number;
}

export interface SequenceTestInput {
  gongId?: string;
  stepId?: string;
  subject?: string;
  body?: string;
  templateStyle?: string | null;
  artifactId?: string | null;
}

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export function getLocalHour(timeZone: string, date: Date = new Date()): number {
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const raw = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  return Number.isFinite(raw) ? raw % 24 : 0;
}

export function isQuietHours(timeZone: string, date: Date = new Date()): boolean {
  const hour = getLocalHour(timeZone, date);
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
}

export function nextOutsideQuietHours(timeZone: string, date: Date = new Date()): Date {
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  let candidate = new Date(date.getTime());
  for (let i = 0; i < 30; i++) {
    if (!isQuietHours(tz, candidate)) return candidate;
    candidate = new Date(candidate.getTime() + 60 * 60 * 1000);
  }
  return candidate;
}

function timezoneFromMetadata(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const record = metadata as Record<string, unknown>;
  for (const key of ['timezone', 'timeZone', 'tz']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim() && isValidTimeZone(value.trim())) {
      return value.trim();
    }
  }
  return null;
}

function parseDelayHours(value: unknown): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0 || num > MAX_DELAY_HOURS) {
    throw new SequenceServiceError(`Delay must be a whole number of hours between 0 and ${MAX_DELAY_HOURS}`);
  }
  return num;
}

function parseTemplateStyle(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const clean = String(value).trim();
  if (!(VALID_TEMPLATE_STYLES as readonly string[]).includes(clean)) {
    throw new SequenceServiceError('Template style must be card, editorial, minimal, or plain');
  }
  return clean;
}

interface StepScheduleRow {
  id: string;
  order: number;
  delayHours: number;
  enabled: boolean;
}

function cumulativeByStep(steps: StepScheduleRow[]): Map<string, number> {
  const sorted = [...steps].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const map = new Map<string, number>();
  let total = 0;
  for (const step of sorted) {
    if (step.enabled) total += Math.max(0, step.delayHours || 0);
    map.set(step.id, total);
  }
  return map;
}

export class SequenceService {
  private async assertGongOwned(userId: string, gongId: string) {
    const gong = await prisma.gong.findFirst({ where: { id: gongId, userId }, select: { id: true } });
    if (!gong) throw new SequenceServiceError('Gong channel not found', 404);
    return gong;
  }

  private async resolveArtifactId(userId: string, artifactId: unknown): Promise<string | null | undefined> {
    if (artifactId === undefined) return undefined;
    if (artifactId === null || artifactId === '') return null;
    const id = String(artifactId).trim();
    if (!id) return null;
    const artifact = await prisma.artifact.findFirst({ where: { id, userId }, select: { id: true } });
    if (!artifact) throw new SequenceServiceError('Selected artifact was not found', 404);
    return artifact.id;
  }

  private async shiftPendingForScheduleChange(
    userId: string,
    oldSteps: StepScheduleRow[],
    newSteps: StepScheduleRow[]
  ): Promise<void> {
    const oldMap = cumulativeByStep(oldSteps);
    const newMap = cumulativeByStep(newSteps);
    for (const step of newSteps) {
      const oldCumulative = oldMap.get(step.id);
      if (oldCumulative === undefined) continue;
      const delta = (newMap.get(step.id) || 0) - oldCumulative;
      if (delta === 0) continue;
      await prisma.$executeRawUnsafe(
        `UPDATE "SequenceDelivery"
         SET due_at = due_at + ($1::int * INTERVAL '1 hour'), updated_at = NOW()
         WHERE user_id = $2::uuid AND status = 'PENDING' AND step_id = $3`,
        delta,
        userId,
        step.id
      );
    }
  }

  async listSteps(userId: string, gongId: string) {
    await this.assertGongOwned(userId, gongId);
    const steps = await prisma.gongSequenceStep.findMany({
      where: { gongId, userId },
      orderBy: { order: 'asc' },
      include: { artifact: { select: { id: true, title: true, slug: true, type: true } } },
    });

    const stepIds = steps.map((s) => s.id);
    const metrics = new Map<string, SequenceStepMetrics>();
    for (const id of stepIds) {
      metrics.set(id, { total: 0, sent: 0, pending: 0, skipped: 0, failed: 0, opened: 0, clicked: 0, unsubscribed: 0 });
    }

    let nextDueAt: Date | null = null;
    if (stepIds.length > 0) {
      const [statusRows, openedRows, clickedRows, unsubRows, nextPending] = await Promise.all([
        prisma.sequenceDelivery.groupBy({
          by: ['stepId', 'status'],
          where: { userId, stepId: { in: stepIds } },
          _count: { _all: true },
        }),
        prisma.sequenceDelivery.groupBy({
          by: ['stepId'],
          where: { userId, stepId: { in: stepIds }, openedAt: { not: null } },
          _count: { _all: true },
        }),
        prisma.sequenceDelivery.groupBy({
          by: ['stepId'],
          where: { userId, stepId: { in: stepIds }, clickedAt: { not: null } },
          _count: { _all: true },
        }),
        prisma.sequenceDelivery.groupBy({
          by: ['stepId'],
          where: { userId, stepId: { in: stepIds }, unsubscribedAt: { not: null } },
          _count: { _all: true },
        }),
        prisma.sequenceDelivery
          .findFirst({
            where: { userId, status: 'PENDING', stepId: { in: stepIds } },
            orderBy: { dueAt: 'asc' },
            select: { dueAt: true },
          })
          .catch(() => null),
      ]);

      for (const row of statusRows as Array<{ stepId: string | null; status: string; _count: { _all: number } }>) {
        if (!row.stepId) continue;
        const m = metrics.get(row.stepId);
        if (!m) continue;
        const count = row._count?._all || 0;
        m.total += count;
        if (row.status === 'SENT') m.sent += count;
        else if (row.status === 'PENDING' || row.status === 'PROCESSING' || row.status === 'DISPATCHING') m.pending += count;
        else if (row.status === 'SKIPPED') m.skipped += count;
        else if (row.status === 'FAILED') m.failed += count;
      }
      const applyCount = (rows: Array<{ stepId: string | null; _count: { _all: number } }>, key: 'opened' | 'clicked' | 'unsubscribed') => {
        for (const row of rows) {
          if (!row.stepId) continue;
          const m = metrics.get(row.stepId);
          if (m) m[key] += row._count?._all || 0;
        }
      };
      applyCount(openedRows as Array<{ stepId: string | null; _count: { _all: number } }>, 'opened');
      applyCount(clickedRows as Array<{ stepId: string | null; _count: { _all: number } }>, 'clicked');
      applyCount(unsubRows as Array<{ stepId: string | null; _count: { _all: number } }>, 'unsubscribed');
      nextDueAt = nextPending?.dueAt || null;
    }

    const enriched = steps.map((step) => ({ ...step, metrics: metrics.get(step.id)! }));
    const summary = enriched.reduce(
      (acc, step) => {
        acc.total += step.metrics.total;
        acc.sent += step.metrics.sent;
        acc.pending += step.metrics.pending;
        acc.skipped += step.metrics.skipped;
        acc.failed += step.metrics.failed;
        acc.opened += step.metrics.opened;
        acc.clicked += step.metrics.clicked;
        acc.unsubscribed += step.metrics.unsubscribed;
        return acc;
      },
      { total: 0, sent: 0, pending: 0, skipped: 0, failed: 0, opened: 0, clicked: 0, unsubscribed: 0, nextDueAt }
    );

    return { steps: enriched, summary };
  }

  async createStep(userId: string, gongId: string, input: Record<string, unknown>) {
    await this.assertGongOwned(userId, gongId);
    const subject = String(input.subject ?? '').trim();
    const body = String(input.body ?? '').trim();
    if (!subject) throw new SequenceServiceError('Subject is required');
    if (subject.length > MAX_SUBJECT_CHARS) throw new SequenceServiceError(`Subject must be ${MAX_SUBJECT_CHARS} characters or fewer`);
    if (!body) throw new SequenceServiceError('Body is required');
    if (body.length > MAX_BODY_CHARS) throw new SequenceServiceError(`Body must be ${MAX_BODY_CHARS} characters or fewer`);
    const delayHours = input.delayHours === undefined ? 24 : parseDelayHours(input.delayHours);
    const templateStyle = parseTemplateStyle(input.templateStyle ?? null);
    const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
    const artifactId = await this.resolveArtifactId(userId, input.artifactId ?? null);

    const maxOrder = await prisma.gongSequenceStep.aggregate({
      where: { gongId, userId },
      _max: { order: true },
    });
    const order = (maxOrder?._max?.order ?? -1) + 1;

    return prisma.gongSequenceStep.create({
      data: {
        userId,
        gongId,
        artifactId: artifactId ?? null,
        order,
        delayHours,
        subject,
        body,
        templateStyle: templateStyle ?? null,
        enabled,
      },
      include: { artifact: { select: { id: true, title: true, slug: true, type: true } } },
    });
  }

  async updateStep(userId: string, stepId: string, input: Record<string, unknown>) {
    const existing = await prisma.gongSequenceStep.findFirst({ where: { id: stepId, userId } });
    if (!existing) throw new SequenceServiceError('Sequence step not found', 404);

    const oldSteps = (await prisma.gongSequenceStep.findMany({
      where: { gongId: existing.gongId, userId },
      select: { id: true, order: true, delayHours: true, enabled: true },
    })) as StepScheduleRow[];

    const data: Record<string, unknown> = {};
    if (input.subject !== undefined) {
      const subject = String(input.subject ?? '').trim();
      if (!subject) throw new SequenceServiceError('Subject is required');
      if (subject.length > MAX_SUBJECT_CHARS) throw new SequenceServiceError(`Subject must be ${MAX_SUBJECT_CHARS} characters or fewer`);
      data.subject = subject;
    }
    if (input.body !== undefined) {
      const body = String(input.body ?? '').trim();
      if (!body) throw new SequenceServiceError('Body is required');
      if (body.length > MAX_BODY_CHARS) throw new SequenceServiceError(`Body must be ${MAX_BODY_CHARS} characters or fewer`);
      data.body = body;
    }
    if (input.delayHours !== undefined) data.delayHours = parseDelayHours(input.delayHours);
    if (input.templateStyle !== undefined) data.templateStyle = parseTemplateStyle(input.templateStyle);
    if (input.enabled !== undefined) data.enabled = Boolean(input.enabled);
    if (input.artifactId !== undefined) data.artifactId = await this.resolveArtifactId(userId, input.artifactId);

    const updated = await prisma.gongSequenceStep.update({
      where: { id: existing.id },
      data,
      include: { artifact: { select: { id: true, title: true, slug: true, type: true } } },
    });

    if (input.enabled === false && existing.enabled) {
      await prisma.sequenceDelivery.updateMany({
        where: { stepId: existing.id, status: 'PENDING' },
        data: { status: 'SKIPPED', skipReason: 'step_disabled' },
      });
    }

    const newSteps = (await prisma.gongSequenceStep.findMany({
      where: { gongId: existing.gongId, userId },
      select: { id: true, order: true, delayHours: true, enabled: true },
    })) as StepScheduleRow[];
    await this.shiftPendingForScheduleChange(userId, oldSteps, newSteps);
    return updated;
  }

  async deleteStep(userId: string, stepId: string) {
    const step = await prisma.gongSequenceStep.findFirst({
      where: { id: stepId, userId },
      select: { id: true, gongId: true },
    });
    if (!step) throw new SequenceServiceError('Sequence step not found', 404);

    const oldSteps = (await prisma.gongSequenceStep.findMany({
      where: { gongId: step.gongId, userId },
      select: { id: true, order: true, delayHours: true, enabled: true },
    })) as StepScheduleRow[];

    await prisma.sequenceDelivery.updateMany({
      where: { stepId: step.id, status: 'PENDING' },
      data: { status: 'SKIPPED', skipReason: 'step_deleted' },
    });
    await prisma.gongSequenceStep.delete({ where: { id: step.id } });
    const remaining = oldSteps.filter((s) => s.id !== step.id);
    await this.shiftPendingForScheduleChange(userId, oldSteps, remaining);
    return { deleted: true };
  }

  async reorderSteps(userId: string, gongId: string, stepIds: unknown) {
    await this.assertGongOwned(userId, gongId);
    if (!Array.isArray(stepIds) || stepIds.some((id) => typeof id !== 'string')) {
      throw new SequenceServiceError('stepIds must be an array of sequence step identifiers');
    }
    const orderedIds = stepIds.map((id) => String(id));
    const oldSteps = (await prisma.gongSequenceStep.findMany({
      where: { gongId, userId },
      select: { id: true, order: true, delayHours: true, enabled: true },
    })) as StepScheduleRow[];
    const existingIds = new Set(oldSteps.map((s) => s.id));
    if (orderedIds.length !== oldSteps.length || new Set(orderedIds).size !== orderedIds.length || orderedIds.some((id) => !existingIds.has(id))) {
      throw new SequenceServiceError('stepIds must contain every step in this channel exactly once');
    }

    for (let index = 0; index < orderedIds.length; index++) {
      await prisma.gongSequenceStep.update({ where: { id: orderedIds[index] }, data: { order: index } });
    }
    const byId = new Map(oldSteps.map((s) => [s.id, s]));
    const newSteps = orderedIds.map((id, index) => ({ ...(byId.get(id) as StepScheduleRow), order: index }));
    await this.shiftPendingForScheduleChange(userId, oldSteps, newSteps);
    return this.listSteps(userId, gongId);
  }

  async enrolForGongRecipient(
    userId: string,
    gongId: string,
    recipientId: string,
    startAt: Date = new Date()
  ): Promise<{ enrolled: number; reset: number }> {
    const subscription = await prisma.gongSubscription.findUnique({
      where: { gongId_recipientId: { gongId, recipientId } },
      select: { id: true, status: true, recipient: { select: { status: true } } },
    });
    if (!subscription || subscription.status !== 'SUBSCRIBED' || subscription.recipient?.status !== 'SUBSCRIBED') {
      return { enrolled: 0, reset: 0 };
    }
    return this.enrolSubscription({ userId, subscriptionId: subscription.id, startAt });
  }

  async enrolSubscription(options: {
    userId: string;
    subscriptionId: string;
    startAt?: Date;
  }): Promise<{ enrolled: number; reset: number }> {
    const { userId, subscriptionId } = options;
    const subscription = await prisma.gongSubscription.findUnique({
      where: { id: subscriptionId },
      select: {
        id: true,
        gongId: true,
        recipientId: true,
        status: true,
        recipient: { select: { id: true, status: true } },
      },
    });
    if (!subscription || subscription.status !== 'SUBSCRIBED' || subscription.recipient?.status !== 'SUBSCRIBED') {
      return { enrolled: 0, reset: 0 };
    }

    const steps = await prisma.gongSequenceStep.findMany({
      where: { gongId: subscription.gongId, userId, enabled: true },
      orderBy: { order: 'asc' },
      select: { id: true, order: true, delayHours: true },
    });
    if (steps.length === 0) return { enrolled: 0, reset: 0 };

    const existing = await prisma.sequenceDelivery.findMany({
      where: { subscriptionId: subscription.id, stepId: { in: steps.map((s) => s.id) } },
      select: { id: true, stepId: true, status: true, skipReason: true },
    });
    const existingByStep = new Map(existing.map((row) => [row.stepId, row]));

    const startMs = (options.startAt || new Date()).getTime();
    let cumulativeHours = 0;
    const creates: Array<{
      userId: string;
      subscriptionId: string;
      stepId: string;
      recipientId: string;
      dueAt: Date;
      status: string;
      idempotencyKey: string;
    }> = [];
    const resets: Array<{ id: string; dueAt: Date }> = [];

    for (const step of [...steps].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))) {
      cumulativeHours += Math.max(0, step.delayHours || 0);
      const dueAt = new Date(startMs + cumulativeHours * 60 * 60 * 1000);
      const current = existingByStep.get(step.id);
      if (!current) {
        creates.push({
          userId,
          subscriptionId: subscription.id,
          stepId: step.id,
          recipientId: subscription.recipientId,
          dueAt,
          status: 'PENDING',
          idempotencyKey: `seq_${subscription.id}_${step.id}`,
        });
      } else if (current.status === 'SKIPPED' && current.skipReason === 'unsubscribed') {
        resets.push({ id: current.id, dueAt });
      }
    }

    for (const reset of resets) {
      await prisma.sequenceDelivery.update({
        where: { id: reset.id },
        data: {
          status: 'PENDING',
          skipReason: null,
          error: null,
          unsubscribedAt: null,
          dueAt: reset.dueAt,
        },
      });
    }

    let createdCount = 0;
    if (creates.length > 0) {
      const result = await prisma.sequenceDelivery.createMany({ data: creates, skipDuplicates: true });
      createdCount = result.count;
    }
    return { enrolled: createdCount + resets.length, reset: resets.length };
  }

  private async markLatestSentUnsubscribed(recipientId: string, now: Date, subscriptionIds?: string[]): Promise<void> {
    try {
      const latest = await prisma.sequenceDelivery.findFirst({
        where: {
          recipientId,
          status: 'SENT',
          unsubscribedAt: null,
          ...(subscriptionIds && subscriptionIds.length > 0 ? { subscriptionId: { in: subscriptionIds } } : {}),
        },
        orderBy: { sentAt: 'desc' },
        select: { id: true },
      });
      if (latest) {
        await prisma.sequenceDelivery.update({
          where: { id: latest.id },
          data: { unsubscribedAt: now },
        });
      }
    } catch (err: any) {
      logger.warn({ err: err?.message, recipientId }, '[SEQUENCES] Failed to attribute unsubscribe to latest delivery');
    }
  }

  async cancelPendingForRecipient(recipientId: string, reason = 'unsubscribed'): Promise<number> {
    const now = new Date();
    const result = await prisma.sequenceDelivery.updateMany({
      where: { recipientId, status: 'PENDING' },
      data: {
        status: 'SKIPPED',
        skipReason: reason,
        ...(reason === 'unsubscribed' ? { unsubscribedAt: now } : {}),
      },
    });
    if (reason === 'unsubscribed') {
      await this.markLatestSentUnsubscribed(recipientId, now);
    }
    return result.count;
  }

  async cancelPendingForGong(recipientId: string, gongId: string, reason = 'unsubscribed'): Promise<number> {
    const subscriptions = await prisma.gongSubscription.findMany({
      where: { recipientId, gongId },
      select: { id: true },
    });
    const ids = subscriptions.map((s) => s.id);
    if (ids.length === 0) return 0;
    const now = new Date();
    const result = await prisma.sequenceDelivery.updateMany({
      where: { recipientId, subscriptionId: { in: ids }, status: 'PENDING' },
      data: {
        status: 'SKIPPED',
        skipReason: reason,
        ...(reason === 'unsubscribed' ? { unsubscribedAt: now } : {}),
      },
    });
    if (reason === 'unsubscribed') {
      await this.markLatestSentUnsubscribed(recipientId, now, ids);
    }
    return result.count;
  }

  async sendTestStep(userId: string, userEmail: string, input: SequenceTestInput) {
    let gong: any = null;
    let step: any = null;

    if (input.stepId) {
      step = await prisma.gongSequenceStep.findFirst({
        where: { id: String(input.stepId), userId },
        include: {
          gong: { include: { dedicatedSender: { include: { domain: true } } } },
          artifact: true,
        },
      });
      if (!step) throw new SequenceServiceError('Sequence step not found', 404);
      gong = step.gong;
    }
    if (input.gongId && !gong) {
      gong = await prisma.gong.findFirst({
        where: { id: String(input.gongId), userId },
        include: { dedicatedSender: { include: { domain: true } } },
      });
      if (!gong) throw new SequenceServiceError('Gong channel not found', 404);
    }

    let subject = String(input.subject ?? step?.subject ?? '').trim();
    let body = String(input.body ?? step?.body ?? '').trim();
    if (!subject) throw new SequenceServiceError('Subject is required');
    if (subject.length > MAX_SUBJECT_CHARS) throw new SequenceServiceError(`Subject must be ${MAX_SUBJECT_CHARS} characters or fewer`);
    if (!body) throw new SequenceServiceError('Body is required');
    if (body.length > MAX_BODY_CHARS) throw new SequenceServiceError(`Body must be ${MAX_BODY_CHARS} characters or fewer`);
    const templateStyle = parseTemplateStyle(input.templateStyle ?? step?.templateStyle ?? gong?.templateStyle ?? 'card') || 'card';
    const artifactId = input.artifactId !== undefined ? await this.resolveArtifactId(userId, input.artifactId) : step?.artifactId ?? null;

    const [userSettings, rawArtifacts] = await Promise.all([
      prisma.userSettings.findUnique({
        where: { userId },
        include: { dedicatedNewsletterSender: { include: { domain: true } } },
      }),
      artifactService.getArtifactMapForUser(userId).catch(() => ({} as Record<string, any>)),
    ]);

    let artifacts = rawArtifacts || {};
    if (artifactId) {
      const artifact = await prisma.artifact.findFirst({
        where: { id: artifactId, userId },
        select: { slug: true },
      });
      if (artifact?.slug && !new RegExp(`\\{\\{\\s*artifact\\s*:\\s*${artifact.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\}\\}`, 'i').test(body)) {
        body = `${body}\n\n{{artifact:${artifact.slug}}}`;
      }
    }

    const gongName = gong?.name || 'Newsletter';
    const appBaseUrl = getPublicOrigin();
    const infraOrigin = getInfraOrigin();
    const publicOrigin = getPublicOrigin();
    const rawSubject = subject.replace(/\{\{gongName\}\}/gi, gongName);
    const rawBody = body
      .replace(/\{\{gongName\}\}/gi, gongName)
      .replace(/\{\{complete_url\}\}/gi, `${appBaseUrl}/g/${gong?.slug || 'preview'}`)
      .replace(/\{\{resume_url\}\}/gi, `${appBaseUrl}/g/${gong?.slug || 'preview'}`);
    const displayName = gong?.dedicatedSender?.displayName || userSettings?.companyName || gongName;
    const unsubUrl = `${infraOrigin}/api/public/town-crier/recipients/unsubscribe/test-preview`;
    const managePreferencesUrl = `${publicOrigin}/p/test-preview`;
    const previewLead = {
      name: userEmail.split('@')[0],
      firstName: userEmail.split('@')[0],
      email: userEmail,
      company: userSettings?.companyName || 'Your Company',
      position: 'Founder',
    };

    const { subject: renderedSubject, body: renderedBody } = personalisationService.personalise(
      previewLead,
      rawSubject,
      rawBody,
      null,
      displayName,
      unsubUrl,
      {
        companyName: userSettings?.companyName,
        physicalAddress: userSettings?.physicalAddress,
        customOptOutText: userSettings?.customOptOutText,
        managePreferencesUrl,
        artifacts,
      }
    );

    let activeSender: any = null;
    if (gong?.dedicatedSender?.status === 'active' && gong.dedicatedSender.domain?.status === 'active') {
      activeSender = await senderService.ensureSenderDailyReset(gong.dedicatedSender.id);
    } else if (userSettings?.dedicatedNewsletterSender?.status === 'active' && userSettings.dedicatedNewsletterSender.domain?.status === 'active') {
      activeSender = await senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
    } else {
      const candidate = await prisma.sender.findFirst({
        where: { userId, status: 'active', domain: { status: 'active' } },
        include: { domain: true },
      });
      if (candidate) activeSender = await senderService.ensureSenderDailyReset(candidate.id);
    }

    if (activeSender) {
      const result = await emailService.sendEmailNow(
        { ...activeSender.domain, senderLocalPart: activeSender.localPart },
        userEmail,
        `[TEST] ${renderedSubject}`,
        renderedBody.replace(/\n/g, '<br>'),
        renderedBody,
        `tc_seq_test_${Date.now()}`,
        activeSender.displayName || userSettings?.companyName || null,
        undefined,
        unsubUrl,
        undefined,
        {
          brandName: userSettings?.companyName,
          brandInitials: userSettings?.brandInitials,
          brandColorHex: userSettings?.brandColorHex,
          logoUrl: userSettings?.logoUrl,
          brandingEnabled: userSettings?.brandingEnabled ?? true,
          templateStyle,
        }
      );
      if (!result.success) throw new SequenceServiceError(result.error || 'Test send was rejected by the email provider', 400);
      return { success: true, via: `${activeSender.localPart}@${activeSender.domain.domainName}`, to: userEmail };
    }

    const sandbox = await sandboxService.sendSandboxTest({
      userId,
      userEmail,
      toEmail: userEmail,
      subject: `[TEST] ${renderedSubject}`,
      body: renderedBody,
    });
    return { success: true, via: `sandbox@${sandbox.sandboxDomain}`, to: userEmail };
  }

  private async selectEligibleSender(userId: string, gong: any, userSettings: any, cooldownSeconds: number): Promise<any | null> {
    const gongSender = gong?.dedicatedSender;
    if (gongSender && gongSender.status === 'active' && gongSender.domain?.status === 'active') {
      return senderService.ensureSenderDailyReset(gongSender.id);
    }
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
    if (rawSenders.length === 0) return null;
    const activeSenders = await Promise.all(rawSenders.map((s) => senderService.ensureSenderDailyReset(s.id)));
    return (
      activeSenders.find((sender) => {
        if (!sender) return false;
        const fairShareCap = Math.max(5, Math.floor(sender.dailyLimit * 0.5));
        const isUnderCap = sender.sentCountToday < fairShareCap;
        const isCooledDown = !sender.lastDispatchedAt || Date.now() - new Date(sender.lastDispatchedAt).getTime() >= cooldownSeconds * 1000;
        return isUnderCap && isCooledDown;
      }) ||
      activeSenders.find((sender) => sender && sender.sentCountToday < sender.dailyLimit) ||
      null
    );
  }

  async processDueSequences(batchSizeOverride?: number): Promise<SequenceSweepSummary> {
    const summary: SequenceSweepSummary = { claimed: 0, sent: 0, deferred: 0, skipped: 0, failed: 0 };
    const batchSize = Math.max(1, Math.min(batchSizeOverride || env.SEND_SWEEP_BATCH_SIZE || 5, 25));
    const cooldownSeconds = env.SENDER_COOLDOWN_SECONDS || 20;
    const userSettingsCache = new Map<string, any>();
    const blocklistCache = new Map<string, Array<{ pattern: string; scope?: string | null }>>();
    const artifactMapCache = new Map<string, Record<string, any>>();
    const planLimitCache = new Map<string, boolean>();

    try {
      await prisma.$executeRaw`
        UPDATE "SequenceDelivery"
        SET status = 'PENDING', updated_at = NOW()
        WHERE status = 'PROCESSING'
        AND updated_at < NOW() - INTERVAL '10 minutes'
      `;
      await prisma.$executeRaw`
        UPDATE "SequenceDelivery"
        SET status = 'FAILED',
            error = 'Held for review: delivery outcome unknown after a worker restart. Check sent mail before retrying.',
            updated_at = NOW()
        WHERE status = 'DISPATCHING'
        AND updated_at < NOW() - INTERVAL '10 minutes'
      `;

      let deliveryIds: string[] = [];
      try {
        deliveryIds = await prisma.$transaction(async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT d.id FROM "SequenceDelivery" d
            WHERE d.status = 'PENDING' AND d.due_at <= NOW()
            ORDER BY d.due_at ASC
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
          `;
          if (locked.length === 0) return [];
          const ids = locked.map((row) => row.id);
          await tx.sequenceDelivery.updateMany({
            where: { id: { in: ids } },
            data: { status: 'PROCESSING' },
          });
          return ids;
        }, { maxWait: 5000, timeout: 8000 });
      } catch (txErr: any) {
        logger.warn({ err: txErr?.message }, '[SEQUENCES] Claim transaction rolled back');
        return summary;
      }

      if (deliveryIds.length === 0) return summary;
      summary.claimed = deliveryIds.length;

      const deliveries = await prisma.sequenceDelivery.findMany({
        where: { id: { in: deliveryIds } },
        include: {
          recipient: true,
          step: { include: { artifact: true } },
          subscription: {
            include: {
              gong: { include: { dedicatedSender: { include: { domain: true } } } },
            },
          },
        },
      });

      const infraOrigin = getInfraOrigin();
      const publicOrigin = getPublicOrigin();

      for (const delivery of deliveries) {
        let claimedSenderId: string | null = null;
        const releaseSenderSlot = async () => {
          if (!claimedSenderId) return;
          const senderId = claimedSenderId;
          claimedSenderId = null;
          try {
            await prisma.sender.update({ where: { id: senderId }, data: { sentCountToday: { decrement: 1 } } });
          } catch {}
        };

        try {
          const recipient = delivery.recipient;
          const step = delivery.step;
          const subscription = delivery.subscription;
          const now = new Date();

          if (!step) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'SKIPPED', skipReason: 'step_deleted' },
            });
            summary.skipped++;
            continue;
          }
          if (!step.enabled) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'SKIPPED', skipReason: 'step_disabled' },
            });
            summary.skipped++;
            continue;
          }
          if (!recipient || recipient.status !== 'SUBSCRIBED') {
            const reason = recipient?.status === 'UNSUBSCRIBED' || !recipient ? 'unsubscribed' : 'recipient_inactive';
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: {
                status: 'SKIPPED',
                skipReason: reason,
                ...(reason === 'unsubscribed' ? { unsubscribedAt: now } : {}),
              },
            });
            if (recipient) {
              await prisma.sequenceDelivery.updateMany({
                where: { recipientId: recipient.id, status: 'PENDING' },
                data: {
                  status: 'SKIPPED',
                  skipReason: reason,
                  ...(reason === 'unsubscribed' ? { unsubscribedAt: now } : {}),
                },
              });
              if (reason === 'unsubscribed') await this.markLatestSentUnsubscribed(recipient.id, now);
            }
            summary.skipped++;
            continue;
          }
          if (!subscription || subscription.status !== 'SUBSCRIBED') {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'SKIPPED', skipReason: 'unsubscribed', unsubscribedAt: now },
            });
            if (subscription) {
              await prisma.sequenceDelivery.updateMany({
                where: { subscriptionId: subscription.id, status: 'PENDING' },
                data: { status: 'SKIPPED', skipReason: 'unsubscribed', unsubscribedAt: now },
              });
            }
            summary.skipped++;
            continue;
          }

          if (!blocklistCache.has(delivery.userId)) {
            blocklistCache.set(delivery.userId, await prisma.blocklist.findMany({ where: { userId: delivery.userId } }));
          }
          if (isEmailBlocked(recipient.email, blocklistCache.get(delivery.userId) || [], 'newsletter')) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'SKIPPED', skipReason: 'suppressed' },
            });
            summary.skipped++;
            continue;
          }

          let lead: { status?: string | null; outreachStatus?: string | null; timezone?: string | null } | null = null;
          try {
            lead = await prisma.lead.findUnique({
              where: { userId_email: { userId: delivery.userId, email: recipient.email } },
              select: { status: true, outreachStatus: true, timezone: true },
            });
          } catch {}
          if (lead && (lead.status === 'REPLIED' || lead.outreachStatus === 'REPLIED')) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'SKIPPED', skipReason: 'replied' },
            });
            await prisma.sequenceDelivery.updateMany({
              where: { subscriptionId: delivery.subscriptionId, status: 'PENDING' },
              data: { status: 'SKIPPED', skipReason: 'replied' },
            });
            summary.skipped++;
            continue;
          }

          const timezone =
            timezoneFromMetadata(recipient.metadata) ||
            (lead?.timezone && isValidTimeZone(lead.timezone) ? lead.timezone : null) ||
            'UTC';
          if (isQuietHours(timezone, now)) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'PENDING', dueAt: nextOutsideQuietHours(timezone, now) },
            });
            summary.deferred++;
            continue;
          }

          if (!planLimitCache.has(delivery.userId)) {
            planLimitCache.set(delivery.userId, await planGuardService.isOverMonthlyEmailLimit(delivery.userId));
          }
          if (planLimitCache.get(delivery.userId)) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'PENDING', dueAt: new Date(now.getTime() + 60 * 60 * 1000) },
            });
            summary.deferred++;
            continue;
          }

          if (!userSettingsCache.has(delivery.userId)) {
            userSettingsCache.set(
              delivery.userId,
              await prisma.userSettings.findUnique({
                where: { userId: delivery.userId },
                include: { dedicatedNewsletterSender: { include: { domain: true } } },
              })
            );
          }
          const userSettings = userSettingsCache.get(delivery.userId);
          const eligibleSender = await this.selectEligibleSender(delivery.userId, subscription.gong, userSettings, cooldownSeconds);
          if (!eligibleSender) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'PENDING', dueAt: new Date(now.getTime() + 10 * 60 * 1000) },
            });
            summary.deferred++;
            continue;
          }
          if (eligibleSender.lastDispatchedAt && Date.now() - new Date(eligibleSender.lastDispatchedAt).getTime() < cooldownSeconds * 1000) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'PENDING' },
            });
            summary.deferred++;
            continue;
          }

          const senderClaim = await prisma.$queryRaw<{ id: string }[]>`
            UPDATE "Sender"
            SET "sent_count_today" = "sent_count_today" + 1,
                "last_dispatched_at" = NOW()
            WHERE id = ${eligibleSender.id} AND "sent_count_today" < "daily_limit"
            RETURNING id
          `;
          if (senderClaim.length === 0) {
            await prisma.sequenceDelivery.updateMany({
              where: { id: delivery.id, status: 'PROCESSING' },
              data: { status: 'PENDING' },
            });
            summary.deferred++;
            continue;
          }
          claimedSenderId = eligibleSender.id;

          const dispatchKey = delivery.idempotencyKey || `seq_${delivery.subscriptionId}_${delivery.stepId}`;
          const dispatchMark = await prisma.sequenceDelivery.updateMany({
            where: { id: delivery.id, status: 'PROCESSING' },
            data: { status: 'DISPATCHING', idempotencyKey: dispatchKey },
          });
          if (dispatchMark.count === 0) {
            await releaseSenderSlot();
            continue;
          }

          if (!artifactMapCache.has(delivery.userId)) {
            artifactMapCache.set(
              delivery.userId,
              await artifactService.getArtifactMapForUser(delivery.userId).catch(() => ({} as Record<string, any>))
            );
          }
          const rawArtifacts = artifactMapCache.get(delivery.userId) || {};
          const artifacts =
            typeof artifactService.trackArtifactMap === 'function'
              ? artifactService.trackArtifactMap(rawArtifacts, { recipientId: recipient.id })
              : rawArtifacts;

          const token = recipient.unsubscribeToken?.trim() || (await this.ensureUnsubscribeToken(recipient.id));
          const unsubUrl = `${infraOrigin}/api/public/town-crier/recipients/unsubscribe/${token}`;
          const managePreferencesUrl = `${publicOrigin}/p/${token}`;
          const gongName = subscription.gong?.name || 'Newsletter';

          let rawBody = String(step.body || '');
          if (step.artifact?.slug) {
            const escapedSlug = step.artifact.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (!new RegExp(`\\{\\{\\s*artifact\\s*:\\s*${escapedSlug}\\s*\\}\\}`, 'i').test(rawBody)) {
              rawBody = `${rawBody}\n\n{{artifact:${step.artifact.slug}}}`;
            }
          }
          rawBody = rawBody.replace(/\{\{gongName\}\}/gi, gongName);
          const rawSubject = String(step.subject || '').replace(/\{\{gongName\}\}/gi, gongName);

          const { subject, body } = personalisationService.personalise(
            recipient,
            rawSubject,
            rawBody,
            null,
            eligibleSender.displayName || userSettings?.companyName || gongName,
            unsubUrl,
            {
              companyName: userSettings?.companyName,
              physicalAddress: userSettings?.physicalAddress,
              customOptOutText: userSettings?.customOptOutText,
              managePreferencesUrl,
              artifacts,
            }
          );

          const chosenTemplateStyle = step.templateStyle || subscription.gong?.templateStyle || 'card';
          const result = await emailService.sendEmailNow(
            { ...eligibleSender.domain, senderLocalPart: eligibleSender.localPart },
            recipient.email,
            subject,
            body.replace(/\n/g, '<br>'),
            body,
            `tc_seq_${delivery.id}`,
            eligibleSender.displayName || userSettings?.companyName || null,
            undefined,
            unsubUrl,
            {
              deliveryId: delivery.id,
              recipientId: recipient.id,
              userId: delivery.userId,
              idempotencyKey: dispatchKey,
            },
            {
              brandName: userSettings?.companyName,
              brandInitials: userSettings?.brandInitials,
              brandColorHex: userSettings?.brandColorHex,
              logoUrl: userSettings?.logoUrl,
              brandingEnabled: userSettings?.brandingEnabled ?? true,
              templateStyle: chosenTemplateStyle,
            }
          );

          claimedSenderId = null;
          if (result.success) {
            await prisma.sequenceDelivery.update({
              where: { id: delivery.id },
              data: { status: 'SENT', sentAt: new Date(), error: null },
            });
            await planGuardService.recordEmailSent(delivery.userId, 1);
            summary.sent++;
          } else {
            await prisma.sequenceDelivery.update({
              where: { id: delivery.id },
              data: { status: 'FAILED', error: result.error || 'Email provider rejected the send' },
            });
            summary.failed++;
          }
        } catch (itemErr: any) {
          await releaseSenderSlot();
          summary.failed++;
          await prisma.sequenceDelivery
            .update({
              where: { id: delivery.id },
              data: { status: 'FAILED', error: itemErr?.message || 'Sequence delivery failed' },
            })
            .catch(() => {});
        }
      }
    } catch (error) {
      logger.error({ error }, '[SEQUENCES] Fatal error during sequence sweep');
    }

    return summary;
  }

  private async ensureUnsubscribeToken(recipientId: string): Promise<string> {
    const crypto = await import('crypto');
    const token = crypto.randomBytes(16).toString('hex');
    await prisma.newsletterRecipient.update({
      where: { id: recipientId },
      data: { unsubscribeToken: token },
    });
    return token;
  }
}

export const sequenceService = new SequenceService();
