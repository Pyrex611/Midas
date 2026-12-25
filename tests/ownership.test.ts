import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    campaign: { findFirst: vi.fn() },
    sender: { findFirst: vi.fn() },
    gong: { findFirst: vi.fn() },
    eventTriggerRule: { create: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

import eventRoutes from '../server/routes/event.routes';
import { reconcileCampaignQueue } from '../server/services/queueReconciliation.service';
import { SkillsService } from '../server/services/skills.service';

describe('Cross-tenant ownership checks (F8)', () => {
  let server: Server | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.sender.findFirst.mockReset();
    mocks.prisma.campaign.findFirst.mockReset();
    mocks.prisma.gong.findFirst.mockReset();
    mocks.prisma.eventTriggerRule.create.mockReset();
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  async function startRulesRoute() {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.user = { id: 'user_1' };
      next();
    });
    app.use('/api/events', eventRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    return `http://127.0.0.1:${address.port}`;
  }

  it('rejects a rule targeting another workspace sender, campaign or gong', async () => {
    const base = await startRulesRoute();

    mocks.prisma.sender.findFirst.mockResolvedValueOnce(null);
    let res = await fetch(`${base}/api/events/rules`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'r', eventName: 'signup', senderId: 'foreign_sender' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Sender not found' });
    expect(mocks.prisma.sender.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign_sender', userId: 'user_1' },
      select: { id: true },
    });

    mocks.prisma.sender.findFirst.mockResolvedValueOnce(null);
    mocks.prisma.campaign.findFirst.mockResolvedValueOnce(null);
    res = await fetch(`${base}/api/events/rules`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'r', eventName: 'signup', actionType: 'ENROLL_CAMPAIGN', targetCampaignId: 'foreign_camp' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Target campaign not found' });

    mocks.prisma.sender.findFirst.mockResolvedValueOnce(null);
    mocks.prisma.campaign.findFirst.mockResolvedValueOnce(null);
    mocks.prisma.gong.findFirst.mockResolvedValueOnce(null);
    res = await fetch(`${base}/api/events/rules`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'r', eventName: 'signup', actionType: 'SUBSCRIBE_GONG', targetGongId: 'foreign_gong' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Target gong not found' });
    expect(mocks.prisma.eventTriggerRule.create).not.toHaveBeenCalled();
  });

  it('creates a rule when every referenced target belongs to the caller', async () => {
    const base = await startRulesRoute();
    mocks.prisma.sender.findFirst.mockResolvedValue({ id: 'sender_1' });
    mocks.prisma.campaign.findFirst.mockResolvedValue({ id: 'camp_1' });
    mocks.prisma.gong.findFirst.mockResolvedValue({ id: 'gong_1' });
    mocks.prisma.eventTriggerRule.create.mockResolvedValue({ id: 'rule_1' });

    const res = await fetch(`${base}/api/events/rules`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'r', eventName: 'signup', actionType: 'ENROLL_CAMPAIGN',
        senderId: 'sender_1', targetCampaignId: 'camp_1', targetGongId: 'gong_1',
      }),
    });

    expect(res.status).toBe(201);
    expect(mocks.prisma.eventTriggerRule.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user_1', senderId: 'sender_1', targetCampaignId: 'camp_1', targetGongId: 'gong_1' }),
    });
  });

  it('reconcileCampaignQueue only loads campaigns owned by the caller', async () => {
    mocks.prisma.campaign.findFirst.mockResolvedValueOnce(null);

    await expect(reconcileCampaignQueue('foreign_camp', 'user_1')).rejects.toThrow('Campaign not found');
    expect(mocks.prisma.campaign.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'foreign_camp', userId: 'user_1' } })
    );
  });

  it('generateAdaptiveOutboundPortfolio refuses another workspace campaign', async () => {
    mocks.prisma.campaign.findFirst.mockResolvedValueOnce(null);

    await expect(
      new SkillsService().generateAdaptiveOutboundPortfolio({ campaignId: 'foreign_camp', userId: 'user_1' })
    ).rejects.toThrow('Campaign not found');
    expect(mocks.prisma.campaign.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign_camp', userId: 'user_1' },
    });
  });
});
