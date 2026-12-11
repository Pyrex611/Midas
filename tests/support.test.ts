import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ findMany: vi.fn(), create: vi.fn(), push: vi.fn(), email: vi.fn() }));
vi.mock('../server/lib/prisma', () => ({ default: { user: { findMany: m.findMany }, notification: { create: m.create } } }));
vi.mock('../server/services/push.service', () => ({ pushService: { sendToUser: m.push } }));
vi.mock('../server/services/authEmailHook.service', () => ({ authEmailHookService: { sendPlatformEmail: m.email } }));
import { notificationService } from '../server/services/notification.service';

describe('support requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.findMany.mockResolvedValue([{ id: 'a1', email: 'boss@pyrexxai.com' }]);
    m.create.mockImplementation(async ({ data }: any) => ({ id: 'n', title: data.title, message: data.message, type: 'INFO' }));
  });
  it('alerts admins in-app, by push and by email with the sender address', async () => {
    await notificationService.notifyAdminsOfSupport('ada@x.io', 'Ada', 'Cannot connect my mailbox', '/domains');
    expect(m.create).toHaveBeenCalledOnce();
    expect(m.push).toHaveBeenCalledOnce();
    expect(m.email.mock.calls[0][2]).toContain('Reply to: ada@x.io');
  });
});
