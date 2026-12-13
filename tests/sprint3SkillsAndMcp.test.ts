import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    userSettings: { findUnique: vi.fn() },
    gong: { findFirst: vi.fn(), findMany: vi.fn() },
    lead: { findMany: vi.fn(), findUnique: vi.fn() },
    campaign: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    draft: { create: vi.fn() },
    newsletterBroadcast: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    newsletterRecipient: { count: vi.fn() },
    pendingEmail: { count: vi.fn() },
    outboundEmail: { count: vi.fn() },
    subscription: { upsert: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    user: { findUnique: vi.fn() },
    knowledgeBase: { findFirst: vi.fn() },
    artifact: { findMany: vi.fn() },
  },
  aiCompleteMock: vi.fn(),
  critiqueMock: vi.fn(),
  queueBroadcastMock: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));
vi.mock('../server/services/ai.service', () => ({
  aiService: {
    complete: mocks.aiCompleteMock,
    completeValidated: async (p: string, s: string, u: string, ok: (r: string) => boolean) => { const r = await mocks.aiCompleteMock(p, s, u); return ok(r) ? r : null; },
    completeWithCritiqueProvider: mocks.critiqueMock,
  },
}));
vi.mock('../server/services/newsletterQueue.service', () => ({
  newsletterQueueService: { queueBroadcast: mocks.queueBroadcastMock },
}));

import { contextResolverService } from '../server/services/contextResolver.service';
import { personalisationService } from '../server/services/personalisation.service';
import { skillsService } from '../server/services/skills.service';
import { mcpService } from '../server/services/mcp.service';

describe('Sprint 3: Centralized ContextResolver & Adaptive Personalisation', () => {
  it('evaluates {{#if}} signal conditionals cleanly across RICH and MINIMAL leads without leaking tokens', () => {
    const template =
      '{{#if signals.summary}}Noticed {{signals.summary}}—{{else}}Quick note for {{company|your team}}—{{/if}} open to a demo?';

    const richLead = {
      email: 'alex@acme.io',
      name: 'Alex Mercer',
      company: 'Acme Inc',
      signalData: { source: 'clay', summary: 'you are hiring a Founding GTM Engineer' },
    };
    const minimalLead = {
      email: 'solo@domain.com',
      name: '',
      company: '',
    };

    const resRich = personalisationService.personalise(richLead, 'Idea for {{company|you}}', template);
    expect(resRich.body).toContain('Noticed you are hiring a Founding GTM Engineer—');
    expect(resRich.body).not.toContain('{{');

    const resMin = personalisationService.personalise(minimalLead, 'Idea for {{company|you}}', template);
    expect(resMin.body).toContain('Quick note for your team—');
    expect(resMin.body).not.toContain('{{');
  });

  it('routes ULTRA, STANDARD, and MINIMAL drafts accurately by lead richness', () => {
    const drafts = [
      { id: 'd_ultra', personalizationTier: 'ULTRA' },
      { id: 'd_std', personalizationTier: 'STANDARD' },
      { id: 'd_min', personalizationTier: 'MINIMAL' },
    ];

    const richCtx = contextResolverService.resolve({
      lead: { email: 'a@b.com', company: 'Beta', signalData: { summary: 'raised Series A' } },
    });
    const stdCtx = contextResolverService.resolve({
      lead: { email: 'c@d.com', company: 'Delta' },
    });
    const minCtx = contextResolverService.resolve({
      lead: { email: 'e@f.com' },
    });

    expect(contextResolverService.selectBestDraftForLead(drafts, richCtx)?.id).toBe('d_ultra');
    expect(contextResolverService.selectBestDraftForLead(drafts, stdCtx)?.id).toBe('d_std');
    expect(contextResolverService.selectBestDraftForLead(drafts, minCtx)?.id).toBe('d_min');
  });
});

describe('Sprint 3: Anti-Slop Skills & MCP v2 Safety Confirmation Gates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: true });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 0,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.userSettings.findUnique.mockResolvedValue({
      antiSlopEnabled: true,
      bannedLexicon: [],
      physicalAddress: '100 Market St, SF',
    });
    mocks.prismaMock.knowledgeBase.findFirst.mockResolvedValue(null);
    mocks.prismaMock.artifact.findMany.mockResolvedValue([]);
  });

  it('detects banned AI slop phrases and generates adaptive draft splits (3 ULTRA + 1 STANDARD + 1 MINIMAL)', async () => {
    expect(skillsService.detectBannedPhrases('Let us delve into seamless synergy.', ['delve', 'seamless', 'synergy'])).toEqual([
      'delve',
      'seamless',
      'synergy',
    ]);

    mocks.prismaMock.campaign.findUnique.mockResolvedValue({
      id: 'camp_1',
      userId: '00000000-0000-0000-0000-000000000001',
      name: 'Q4 Outreach',
      context: 'Email deliverability infra',
    });
    mocks.prismaMock.lead.findMany.mockResolvedValue([
      { email: 'rich@co.com', company: 'Co', signalData: { summary: 'hiring SDRs' } },
      { email: 'min@co.com' },
    ]);
    mocks.aiCompleteMock.mockResolvedValue(
      JSON.stringify({ subject: '{Quick|Fast} note', body: '{Hi|Hey} {{firstName|there}},\n\nShort clean pitch.\n\n{{senderName}}' })
    );
    let idSeq = 0;
    mocks.prismaMock.draft.create.mockImplementation(async ({ data }: any) => ({ id: `dr_${++idSeq}`, ...data }));

    const portfolio = await skillsService.generateAdaptiveOutboundPortfolio({
      campaignId: 'camp_1',
      userId: '00000000-0000-0000-0000-000000000001',
    });

    expect(portfolio.drafts).toHaveLength(5);
    expect(portfolio.drafts.filter((d) => d.personalizationTier === 'ULTRA')).toHaveLength(3);
    expect(portfolio.drafts.filter((d) => d.personalizationTier === 'STANDARD')).toHaveLength(1);
    expect(portfolio.drafts.filter((d) => d.personalizationTier === 'MINIMAL')).toHaveLength(1);
  });

  it('requires confirmSend: true for EMAIL_AND_WEB MCP broadcast publishing while allowing immediate WEB_ONLY', async () => {
    mocks.prismaMock.newsletterBroadcast.findFirst.mockResolvedValue({
      id: 'b_1',
      userId: 'u_1',
      gongId: 'g_1',
      subject: 'Issue #1',
      body: 'Clean body content',
      deliveryMode: 'EMAIL_AND_WEB',
      gong: { id: 'g_1', slug: 'notes' },
    });
    mocks.prismaMock.newsletterRecipient.count.mockResolvedValue(250);

    const unconfirmed = await mcpService.callTool(
      'midas_publish_newsletter_issue',
      { broadcastId: 'b_1' },
      { userId: 'u_1', userEmail: 'owner@acme.com', scopes: ['*'], baseUrl: 'https://midas.pyrexxai.com' }
    );
    expect((unconfirmed as any).structuredContent.requiresConfirmation).toBe(true);
    expect(mocks.queueBroadcastMock).not.toHaveBeenCalled();

    const webOnly = await mcpService.callTool(
      'midas_publish_newsletter_issue',
      { broadcastId: 'b_1', deliveryMode: 'WEB_ONLY' },
      { userId: 'u_1', userEmail: 'owner@acme.com', scopes: ['*'], baseUrl: 'https://midas.pyrexxai.com' }
    );
    expect((webOnly as any).structuredContent.deliveryMode).toBe('WEB_ONLY');
    expect(mocks.prismaMock.newsletterBroadcast.update).toHaveBeenCalled();
  });
});