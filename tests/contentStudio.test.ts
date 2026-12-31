import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    userSettings: { findUnique: vi.fn() },
    gong: { findFirst: vi.fn() },
    newsletterBroadcast: { findMany: vi.fn() },
    artifact: { findMany: vi.fn() },
    agentJob: { create: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
  },
  completeValidated: vi.fn(),
  kbContext: vi.fn(),
  artifactsContext: vi.fn(),
  consumeAiCredits: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/ai.service', () => ({
  aiService: {
    completeValidated: mocks.completeValidated,
    completeWithCritiqueProvider: vi.fn(),
  },
}));
vi.mock('../server/services/knowledgeBase.service', () => ({
  knowledgeBaseService: { buildPromptContext: mocks.kbContext },
}));
vi.mock('../server/services/artifact.service', () => ({
  artifactService: { buildArtifactsPromptContext: mocks.artifactsContext },
}));
vi.mock('../server/services/billing/planGuard.service', () => ({
  planGuardService: { consumeAiCredits: mocks.consumeAiCredits },
}));

import { contentStudioService } from '../server/services/contentStudio.service';
import {
  generateContentPortfolio,
  refineContentDraft,
  consolidateContentDrafts,
  cancelContentJob,
} from '../server/controllers/content.controller';
import { evaluatePublishReadiness } from '../server/lib/articleChecks';

const DRAFT_BODY = 'A clear practical explanation that runs long enough to pass validation. '.repeat(6);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.userSettings.findUnique.mockResolvedValue({
    antiSlopEnabled: false,
    bannedLexicon: [],
    voicePersona: null,
    defaultAuthorName: 'Team',
  });
  mocks.prisma.gong.findFirst.mockResolvedValue(null);
  mocks.prisma.newsletterBroadcast.findMany.mockResolvedValue([]);
  mocks.prisma.artifact.findMany.mockResolvedValue([]);
  mocks.kbContext.mockResolvedValue(null);
  mocks.artifactsContext.mockResolvedValue(null);
  mocks.consumeAiCredits.mockResolvedValue(undefined);
  mocks.prisma.agentJob.create.mockResolvedValue({ id: 'job_1' });
  mocks.prisma.agentJob.updateMany.mockResolvedValue({ count: 1 });
  mocks.prisma.agentJob.findFirst.mockResolvedValue(null);
  mocks.completeValidated.mockImplementation(async (prompt: string, _sys: string, _user: string, valid: (r: string) => boolean) => {
    const raw = JSON.stringify({
      subject: 'Cold email deliverability in 2027',
      slug: 'cold-email-deliverability-2027',
      excerpt: 'A practical guide',
      seoDescription: 'Practical guide to deliverability',
      body: DRAFT_BODY,
    });
    return valid(raw) ? raw : null;
  });
});

describe('Content Studio service', () => {
  it('builds a 3+1+1 portfolio with the brief details in every prompt', async () => {
    const prompts: string[] = [];
    mocks.completeValidated.mockImplementation(async (prompt: string, _sys: string, _user: string, valid: (r: string) => boolean) => {
      prompts.push(prompt);
      const raw = JSON.stringify({ subject: `Draft ${prompts.length}`, slug: 'draft', excerpt: 'Short', seoDescription: 'Short', body: DRAFT_BODY });
      return valid(raw) ? raw : null;
    });

    const result = await contentStudioService.generatePortfolio({
      userId: 'u1',
      topic: 'Cold email deliverability in 2027',
      audience: 'B2B SaaS founders',
      tone: 'Practical, calm',
      keywords: ['deliverability', 'spf'],
      targetWords: 1400,
      notes: 'Emphasize the DNS records',
    });

    expect(result.drafts).toHaveLength(5);
    expect(result.drafts.map((d: any) => d.angle)).toEqual([
      'Candid Story & Insight',
      'Tactical Breakdown',
      'Contrarian Essay',
      'Alternate Opening',
      'Condensed Cut',
    ]);
    expect(prompts).toHaveLength(5);
    expect(prompts[0]).toContain('Audience: B2B SaaS founders');
    expect(prompts[0]).toContain('Tone: Practical, calm');
    expect(prompts[0]).toContain('Target keywords: deliverability, spf');
    expect(prompts[0]).toContain('Target length: about 1400 words');
    expect(prompts[0]).toContain('Emphasize the DNS records');
    expect(mocks.consumeAiCredits).toHaveBeenCalledTimes(5);
  });

  it('refines a draft, keeps the requested instruction, and charges one credit on success', async () => {
    const result = await contentStudioService.refineDraft({
      userId: 'u1',
      subject: 'Old subject',
      body: DRAFT_BODY,
      instruction: 'Sharpen hook',
    });
    expect(result.subject).toBe('Cold email deliverability in 2027');
    expect(result.body).toBe(DRAFT_BODY.trim());
    expect(mocks.completeValidated.mock.calls[0][0]).toContain('Instruction: Sharpen hook');
    expect(mocks.consumeAiCredits).toHaveBeenCalledWith('u1', 1, true);
  });

  it('does not charge credits when the AI returns an unusable refine reply', async () => {
    mocks.completeValidated.mockResolvedValue(null);
    await expect(
      contentStudioService.refineDraft({ userId: 'u1', subject: 'S', body: DRAFT_BODY, instruction: 'Tighten the draft' })
    ).rejects.toThrow(/No credits were used/);
    expect(mocks.consumeAiCredits).not.toHaveBeenCalled();
  });

  it('consolidates drafts, charges two credits, and flags claims missing from the knowledge base', async () => {
    const body = 'Our clients cut onboarding time by 40% in 2025. Studies show 83% of buyers agree with this approach. ' + DRAFT_BODY;
    mocks.kbContext.mockResolvedValue('Our clients cut onboarding time by 40% in 2025.');
    mocks.completeValidated.mockImplementation(async (_prompt: string, _sys: string, _user: string, valid: (r: string) => boolean) => {
      const raw = JSON.stringify({ subject: 'Merged title', slug: 'Merged Title!!', excerpt: 'Merged excerpt', seoDescription: 'Merged SEO', body });
      return valid(raw) ? raw : null;
    });

    const result = await contentStudioService.consolidateDrafts({
      userId: 'u1',
      drafts: [
        { subject: 'Draft A', body: DRAFT_BODY },
        { subject: 'Draft C', body: DRAFT_BODY },
      ],
      note: 'Keep the checklist structure',
    });

    expect(result.draft.slug).toBe('merged-title');
    expect(mocks.completeValidated.mock.calls[0][0]).toContain('Editor note: Keep the checklist structure');
    expect(mocks.consumeAiCredits).toHaveBeenCalledWith('u1', 2, true);
    expect(result.claimsToVerify.length).toBeGreaterThan(0);
    expect(result.claimsToVerify.join(' ')).toContain('83%');
    expect(result.readiness.checks.map((c) => c.id)).toEqual([
      'answer-first',
      'verified-claims',
      'table',
      'faq',
      'internal-links',
      'clean-copy',
    ]);
    expect(result.readiness.checks.find((c) => c.id === 'verified-claims')?.status).toBe('warn');
  });
});

describe('Publish readiness checklist', () => {
  it('scores a complete article 100%', () => {
    const body = [
      'Deliverability is a three-record checklist that takes twenty minutes to finish.',
      '',
      '| Record | Purpose |',
      '| --- | --- |',
      '| SPF | Sender list |',
      '',
      '[Guide one](https://example.com/one) and [guide two](https://example.com/two) and [guide three](/blog/three).',
      '',
      '## Frequently asked questions',
      '',
      '### How long does it take?',
      '',
      'About twenty minutes.',
      '',
      '### Do I need a tool?',
      '',
      'No, your DNS panel is enough.',
    ].join('\n');
    const readiness = evaluatePublishReadiness({ body });
    expect(readiness.score).toBe(100);
    expect(readiness.checks.every((c) => c.status === 'pass')).toBe(true);
  });

  it('warns about unsupported claims, missing table/FAQ, link count and banned phrases', () => {
    const readiness = evaluatePublishReadiness({
      body: 'Short intro.',
      claimsToVerify: ['Studies show 83% of buyers agree.'],
      bannedHits: ['game-changer'],
    });
    expect(readiness.score).toBeLessThan(100);
    const byId = Object.fromEntries(readiness.checks.map((c) => [c.id, c]));
    expect(byId['verified-claims'].status).toBe('warn');
    expect(byId['table'].status).toBe('warn');
    expect(byId['faq'].status).toBe('warn');
    expect(byId['internal-links'].status).toBe('warn');
    expect(byId['clean-copy'].detail).toContain('game-changer');
  });
});

describe('Content Studio controllers', () => {
  function mockRes() {
    const res: any = { statusCode: 200, body: null };
    res.status = vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    });
    res.json = vi.fn((body: any) => {
      res.body = body;
      return res;
    });
    return res;
  }

  it('rejects a brief without a topic', async () => {
    const res = mockRes();
    await generateContentPortfolio({ user: { id: 'u1' }, body: { topic: ' ' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Topic is required/);
  });

  it('rejects a refine request without an instruction', async () => {
    const res = mockRes();
    await refineContentDraft({ user: { id: 'u1' }, body: { subject: 'S', body: 'Body' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
  });

  it('rejects consolidation when no drafts are selected', async () => {
    const res = mockRes();
    await consolidateContentDrafts({ user: { id: 'u1' }, body: { drafts: [] } } as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Select at least one draft/);
  });

  it('enqueues portfolio and consolidate generation as background jobs', async () => {
    const res = mockRes();
    await generateContentPortfolio(
      { user: { id: 'u1' }, body: { topic: 'Cold email deliverability in 2027' } } as any,
      res,
      vi.fn()
    );
    expect(res.statusCode).toBe(202);
    expect(res.body).toEqual({ jobId: 'job_1', status: 'QUEUED' });
    expect(mocks.prisma.agentJob.create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        input: expect.objectContaining({ kind: 'content_portfolio', topic: 'Cold email deliverability in 2027' }),
      },
    });

    const res2 = mockRes();
    await consolidateContentDrafts(
      { user: { id: 'u1' }, body: { drafts: [{ subject: 'Draft A', body: DRAFT_BODY }] } } as any,
      res2,
      vi.fn()
    );
    expect(res2.statusCode).toBe(202);
    expect(mocks.prisma.agentJob.create).toHaveBeenLastCalledWith({
      data: { userId: 'u1', input: expect.objectContaining({ kind: 'content_consolidate' }) },
    });
  });

  it('cancels an active content job and refuses finished jobs', async () => {
    mocks.prisma.agentJob.findFirst.mockResolvedValue({ id: 'job_1', status: 'RUNNING', input: { kind: 'content_consolidate' } });
    const res = mockRes();
    await cancelContentJob({ user: { id: 'u1' }, params: { id: 'job_1' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, status: 'CANCELLED' });
    expect(mocks.prisma.agentJob.updateMany).toHaveBeenCalledWith({
      where: { id: 'job_1', status: { in: ['QUEUED', 'RUNNING'] } },
      data: { status: 'CANCELLED' },
    });

    mocks.prisma.agentJob.findFirst.mockResolvedValue({ id: 'job_2', status: 'DONE', input: { kind: 'content_consolidate' } });
    const res2 = mockRes();
    await cancelContentJob({ user: { id: 'u1' }, params: { id: 'job_2' } } as any, res2, vi.fn());
    expect(res2.statusCode).toBe(409);
  });
});
