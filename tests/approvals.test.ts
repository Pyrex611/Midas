import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), notify: vi.fn() }));
vi.mock('../server/lib/prisma', () => ({ default: { toolApproval: { findFirst: m.findFirst, create: m.create, update: m.update, updateMany: m.updateMany } } }));
vi.mock('../server/services/notification.service', () => ({ notificationService: { create: m.notify } }));
import { approvalService, hashArgs } from '../server/services/approval.service';

const args = { broadcastId: 'b1', deliveryMode: 'EMAIL_AND_WEB', confirmSend: true };

describe('human approval for agent sends', () => {
  beforeEach(() => { vi.clearAllMocks(); m.create.mockResolvedValue({ id: 'ap1' }); });

  it('ignores confirmSend and approvalId when hashing, but not real arguments', () => {
    expect(hashArgs('t', args)).toBe(hashArgs('t', { ...args, approvalId: 'x', confirmSend: false }));
    expect(hashArgs('t', args)).not.toBe(hashArgs('t', { ...args, broadcastId: 'b2' }));
  });
  it('blocks an unapproved request and alerts the owner', async () => {
    m.findFirst.mockResolvedValue(null);
    const r = await approvalService.check('u1', 't', args, 'publish');
    expect(r.ok).toBe(false);
    expect(m.notify).toHaveBeenCalledOnce();
  });
  it('lets an approved request through exactly once', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'ap1', status: 'APPROVED', argsHash: hashArgs('t', args), expiresAt: new Date(Date.now() + 60_000) });
    const r = await approvalService.check('u1', 't', { ...args, approvalId: 'ap1' }, 'publish');
    expect(r.ok).toBe(true);
    expect(m.update).toHaveBeenCalledWith({ where: { id: 'ap1' }, data: { status: 'CONSUMED' } });
  });
  it('rejects an approval reused with different arguments', async () => {
    m.findFirst.mockResolvedValueOnce({ id: 'ap1', status: 'APPROVED', argsHash: 'other', expiresAt: new Date(Date.now() + 60_000) }).mockResolvedValueOnce(null);
    const r = await approvalService.check('u1', 't', { ...args, approvalId: 'ap1' }, 'publish');
    expect(r.ok).toBe(false);
  });
});
