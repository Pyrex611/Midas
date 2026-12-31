import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    campaign: { findFirst: vi.fn() },
    gong: { findFirst: vi.fn() },
    newsletterBroadcast: { findFirst: vi.fn() },
    knowledgeBase: { findFirst: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

import { knowledgeBaseService } from '../server/services/knowledgeBase.service';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.campaign.findFirst.mockResolvedValue(null);
  mocks.prisma.gong.findFirst.mockResolvedValue(null);
  mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue(null);
  mocks.prisma.knowledgeBase.findFirst.mockResolvedValue(null);
});

describe('Knowledge base prompt context scoping', () => {
  it('only resolves campaigns, gongs and broadcasts owned by the caller', async () => {
    await knowledgeBaseService.buildPromptContext('u1', { campaignId: 'foreign-camp' });
    expect(mocks.prisma.campaign.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-camp', userId: 'u1' },
      select: { knowledgeBaseId: true },
    });

    await knowledgeBaseService.buildPromptContext('u1', { gongId: 'foreign-gong' });
    expect(mocks.prisma.gong.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-gong', userId: 'u1' },
      select: { knowledgeBaseId: true },
    });

    await knowledgeBaseService.buildPromptContext('u1', { broadcastId: 'foreign-broadcast' });
    expect(mocks.prisma.newsletterBroadcast.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-broadcast', userId: 'u1' },
      select: { knowledgeBaseId: true, gong: { select: { knowledgeBaseId: true } } },
    });
  });

  it('never loads a knowledge base requested by a foreign id', async () => {
    mocks.prisma.knowledgeBase.findFirst.mockImplementation(async ({ where }: any) =>
      where.id === 'foreign-kb' ? { id: 'foreign-kb', userId: 'u2', name: 'Foreign', resources: [] } : null
    );
    const context = await knowledgeBaseService.buildPromptContext('u1', { knowledgeBaseId: 'foreign-kb' });
    expect(context).toBeNull();
    for (const call of mocks.prisma.knowledgeBase.findFirst.mock.calls) {
      expect(call[0].where.userId).toBe('u1');
    }
  });
});
