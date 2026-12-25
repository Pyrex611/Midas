import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    $queryRaw: vi.fn(),
    cronLock: { update: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import { acquireCronLock, withCronLock } from '../server/lib/cronLock';

describe('CronLock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prismaMock.cronLock.update.mockResolvedValue({});
  });

  it('claims the lock with a single atomic upsert statement', async () => {
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ name: 'queue' }]);
    await expect(acquireCronLock('queue')).resolves.toBe(true);
    const sql = String(mocks.prismaMock.$queryRaw.mock.calls[0][0]?.join?.('') ?? '');
    expect(sql).toContain('ON CONFLICT (name) DO UPDATE');
    expect(sql).toContain('RETURNING name');
  });

  it('skips when another instance holds a fresh lock', async () => {
    mocks.prismaMock.$queryRaw.mockResolvedValue([]);
    await expect(acquireCronLock('queue')).resolves.toBe(false);
  });

  it('fails closed on database errors instead of running the job unlocked', async () => {
    mocks.prismaMock.$queryRaw.mockRejectedValue(new Error('connection refused'));
    await expect(acquireCronLock('queue')).resolves.toBe(false);
    await expect(withCronLock('queue', async () => 'ran')).resolves.toEqual({ skipped: true });
  });

  it('runs the job and releases the lock on success', async () => {
    mocks.prismaMock.$queryRaw.mockResolvedValue([{ name: 'queue' }]);
    await expect(withCronLock('queue', async () => 'ran')).resolves.toBe('ran');
    expect(mocks.prismaMock.cronLock.update).toHaveBeenCalledWith({ where: { name: 'queue' }, data: { lockedAt: null } });
  });
});
