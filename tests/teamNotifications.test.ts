import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ campaign: vi.fn(), create: vi.fn(), findFirst: vi.fn(), push: vi.fn() }));
vi.mock('../server/lib/prisma', () => ({ default: { campaign: { findUnique: m.campaign }, notification: { create: m.create, findFirst: m.findFirst } } }));
vi.mock('../server/services/push.service', () => ({ pushService: { sendToUser: m.push } }));
import { notificationService } from '../server/services/notification.service';

describe('team and subscriber notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.create.mockImplementation(async ({ data }: any) => ({ id: 'n', title: data.title, message: data.message, type: data.type }));
  });
  it('notifies owner, collaborators and sender once each', async () => {
    m.campaign.mockResolvedValue({ userId: 'owner', members: [{ userId: 'editor' }, { userId: 'owner' }] });
    await notificationService.notifyCampaignTeam('c1', 'sender', { title: 'New Reply', message: 'hi', type: 'INBOUND_REPLY' });
    expect(m.create.mock.calls.map((c) => c[0].data.userId).sort()).toEqual(['editor', 'owner', 'sender']);
  });
  it('alerts for the first subscriber of the hour only', async () => {
    m.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'x' });
    await notificationService.notifyNewSubscriber('o', 'g1', 'Founder Notes', 'a@b.io');
    await notificationService.notifyNewSubscriber('o', 'g1', 'Founder Notes', 'c@d.io');
    expect(m.create).toHaveBeenCalledTimes(1);
  });
});
