import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => {
  const db: any = {
    drafts: [] as any[],
    audits: [] as any[],
    followSteps: [] as any[],
  };
  let seq = 0;
  const prisma: any = {
    campaign: {
      findUnique: vi.fn(async ({ where }: any) => (where.id === 'camp1' ? { id: 'camp1', userId: 'u1', status: 'ACTIVE', senderLinks: [], _count: { leads: 0, pendingEmails: 0 } } : null)),
      findFirst: vi.fn(async ({ where }: any) => (where.id === 'camp1' && where.userId === 'u1' ? { id: 'camp1', userId: 'u1' } : null)),
    },
    draft: {
      findMany: vi.fn(async ({ where }: any) => db.drafts.filter((d: any) => d.campaignId === where.campaignId && (where.isActive === undefined || d.isActive === where.isActive))),
      findFirst: vi.fn(async ({ where }: any) => db.drafts.find((d: any) => (!where.id || d.id === where.id) && (!where.campaignId || d.campaignId === where.campaignId)) || null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: `draft_${++seq}`, isActive: true, stepNumber: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        db.drafts.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.drafts.find((d: any) => d.id === where.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        const before = db.drafts.length;
        db.drafts = db.drafts.filter((d: any) => !(d.id === where.id && d.campaignId === where.campaignId));
        return { count: before - db.drafts.length };
      }),
    },
    workspace: { findUnique: vi.fn(async () => ({ id: 'ws1' })) },
    workspaceAuditLog: { create: vi.fn(async ({ data }: any) => { db.audits.push(data); return { id: 'aud' }; }) },
    followUpStep: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: any) => { const row = { id: `fs_${++seq}`, ...data }; db.followSteps.push(row); return row; }),
    },
    pendingEmail: { count: vi.fn(async () => 0) },
    lead: { count: vi.fn(async () => 0) },
  };
  return { db, prisma };
});

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/services/emailQueue.service', () => ({ emailQueueService: {} }));
vi.mock('../server/services/queueReconciliation.service', () => ({ reconcileCampaignQueue: vi.fn() }));
vi.mock('../server/services/compliance.service', () => ({ checkColdSendPreflight: vi.fn(() => ({ ok: true })) }));
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: {} }));

import {
  createCustomDraft,
  updateDraft,
  getCampaignDrafts,
  deleteDraft,
} from '../server/controllers/campaign/campaign.drafts.controller';
import { setFollowUpSteps } from '../server/controllers/campaign/campaign.automation.controller';
import { getCampaignHealth } from '../server/controllers/campaign/campaign.queue.controller';

const res = () => {
  const r: any = { statusCode: 200 };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  r.send = (b: any) => { r.body = b; return r; };
  return r;
};
const req = (over: any = {}) => ({ params: {}, query: {}, body: {}, user: { id: 'u1', email: 'u1@example.test' }, campaign: { userId: 'u1' }, ...over }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  m.db.drafts = [];
  m.db.audits = [];
  m.db.followSteps = [];
});

describe('MIDAS-CAMPAIGN-COPY-001 API and health fixes', () => {
  it('creates custom initial/followup drafts and validates follow-up step numbers', async () => {
    const initialRes = res();
    await createCustomDraft(req({ params: { campaignId: 'camp1' }, body: { subject: 'Clinic growth', body: 'Hi {{name}}, ... {{senderName}}' } }), initialRes, vi.fn());
    expect(initialRes.statusCode).toBe(201);
    expect(initialRes.body).toMatchObject({ useCase: 'initial', stepNumber: null, tone: 'custom' });
    expect(m.db.audits.some((a: any) => a.action === 'campaign.draft.created')).toBe(true);

    const followupRes = res();
    await createCustomDraft(req({ params: { campaignId: 'camp1' }, body: { subject: 'Follow up', body: 'Body', useCase: 'followup' } }), followupRes, vi.fn());
    expect(followupRes.statusCode).toBe(400);
    expect(followupRes.body.error).toMatch(/stepNumber/);

    const okFollow = res();
    await createCustomDraft(req({ params: { campaignId: 'camp1' }, body: { subject: 'Follow up', body: 'Body', useCase: 'followup', stepNumber: 2 } }), okFollow, vi.fn());
    expect(okFollow.statusCode).toBe(201);
    expect(okFollow.body).toMatchObject({ useCase: 'followup', stepNumber: 2 });
  });

  it('updates useCase/stepNumber, validates transitions, lists inactive drafts and deletes with audit', async () => {
    const created = await m.prisma.draft.create({ data: { userId: 'u1', campaignId: 'camp1', subject: 'A', body: 'B', tone: 'custom', useCase: 'initial', stepNumber: null } });
    const bad = res();
    await updateDraft(req({ params: { campaignId: 'camp1', draftId: created.id }, body: { useCase: 'followup' } }), bad, vi.fn());
    expect(bad.statusCode).toBe(400);

    const updated = res();
    await updateDraft(req({ params: { campaignId: 'camp1', draftId: created.id }, body: { subject: 'New subject', useCase: 'followup', stepNumber: 1 } }), updated, vi.fn());
    expect(updated.statusCode).toBe(200);
    expect(updated.body).toMatchObject({ subject: 'New subject', useCase: 'followup', stepNumber: 1 });
    expect(m.db.audits.some((a: any) => a.action === 'campaign.draft.updated')).toBe(true);

    const inactive = await m.prisma.draft.create({ data: { userId: 'u1', campaignId: 'camp1', subject: 'Old', body: 'B', tone: 'custom', useCase: 'initial', isActive: false } });
    const allRes = res();
    await getCampaignDrafts(req({ params: { campaignId: 'camp1' }, query: { includeInactive: 'true' } }), allRes, vi.fn());
    expect(allRes.body).toHaveLength(2);
    expect(allRes.body.some((d: any) => d.id === inactive.id)).toBe(true);

    const del = res();
    await deleteDraft(req({ params: { campaignId: 'camp1', draftId: created.id } }), del, vi.fn());
    expect(del.statusCode).toBe(204);
    expect(m.db.audits.some((a: any) => a.action === 'campaign.draft.deleted')).toBe(true);
  });

  it('binds follow-up steps to a campaign draft and rejects foreign drafts', async () => {
    await m.prisma.draft.create({ data: { userId: 'u1', campaignId: 'camp1', subject: 'Step', body: 'Body', tone: 'custom', useCase: 'followup', stepNumber: 1 } });
    const draft = m.db.drafts[0];
    const foreign = res();
    await setFollowUpSteps(req({ params: { id: 'camp1' }, body: { steps: [{ stepNumber: 1, delayDays: 3, draftId: 'other_draft' }] } }), foreign, vi.fn());
    expect(foreign.statusCode).toBe(400);
    expect(foreign.body.error).toMatch(/does not belong/);

    const ok = res();
    await setFollowUpSteps(req({ params: { id: 'camp1' }, body: { steps: [{ stepNumber: 1, delayDays: 3, draftId: draft.id }] } }), ok, vi.fn());
    expect(ok.statusCode).toBe(201);
    expect(m.db.followSteps[0]).toMatchObject({ stepNumber: 1, delayDays: 3, draftId: draft.id });
  });

  it('does not flag valid {{senderName}} copy as stale placeholder copy', async () => {
    const r = res();
    await getCampaignHealth(req({ params: { id: 'camp1' } }), r, vi.fn());
    const placeholderQuery = m.prisma.pendingEmail.count.mock.calls
      .map((c: any[]) => c[0]?.where)
      .find((w: any) => w?.OR);
    expect(placeholderQuery).toBeTruthy();
    const serialized = JSON.stringify(placeholderQuery.OR);
    expect(serialized).not.toContain('senderName');
    expect(serialized).toContain('Hello name');
    expect(r.statusCode).toBe(200);
  });
});
