import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  create: vi.fn(),
  push: vi.fn(),
  email: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({
  default: { user: { findMany: m.findMany }, notification: { create: m.create } },
}));
vi.mock('../server/services/push.service', () => ({ pushService: { sendToUser: m.push } }));
vi.mock('../server/services/authEmailHook.service', () => ({ authEmailHookService: { sendPlatformEmail: m.email } }));

import { notificationService } from '../server/services/notification.service';

describe('super admin signup alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.findMany.mockResolvedValue([{ id: 'a1', email: 'boss@pyrexxai.com' }, { id: 'a2', email: 'x@clerk.local' }]);
    m.create.mockImplementation(async ({ data }: any) => ({ id: 'n', title: data.title, message: data.message, type: 'INFO' }));
  });

  it('notifies in-app, by push and by email, skipping placeholder addresses', async () => {
    await notificationService.notifyAdminsOfSignup('new@user.io', 'Ada');
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(m.push).toHaveBeenCalledTimes(2);
    expect(m.email).toHaveBeenCalledTimes(1);
    expect(m.email.mock.calls[0][0]).toBe('boss@pyrexxai.com');
  });

  it('never throws when email delivery fails', async () => {
    m.email.mockRejectedValue(new Error('smtp down'));
    await expect(notificationService.notifyAdminsOfSignup('new@user.io')).resolves.toBeUndefined();
  });
});
