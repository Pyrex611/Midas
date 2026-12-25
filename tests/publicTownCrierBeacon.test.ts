import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    gong: { findUnique: vi.fn() },
    $executeRaw: vi.fn(),
  },
  safeWaitUntil: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/lib/waitUntil', () => ({ safeWaitUntil: mocks.safeWaitUntil }));

import townCrierPublicRoutes from '../server/routes/public/townCrier.public.routes';

describe('Town Crier beacon publishable-key gate (F20)', () => {
  let server: Server | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.gong.findUnique.mockReset();
    mocks.prisma.$executeRaw.mockReset().mockResolvedValue(1);
  });

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  async function baseUrl() {
    const app = express();
    app.use(express.json());
    app.use('/api/public/town-crier', townCrierPublicRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    return `http://127.0.0.1:${address.port}`;
  }

  it('ignores beacons addressed by slug/id without a publishable key', async () => {
    const base = await baseUrl();
    const res = await fetch(`${base}/api/public/town-crier/gongs/weekly-alpha/beacon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'impression' }),
    });

    expect(res.status).toBe(204);
    expect(mocks.prisma.gong.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('rejects conflicting path and bearer publishable keys', async () => {
    const base = await baseUrl();
    const res = await fetch(`${base}/api/public/town-crier/gongs/midas_pk_path/beacon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer midas_pk_other' },
      body: JSON.stringify({ type: 'impression' }),
    });

    expect(res.status).toBe(204);
    expect(mocks.prisma.gong.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('looks up the gong by publishable key and increments the requested metric', async () => {
    mocks.prisma.gong.findUnique.mockResolvedValue({ id: 'gong_1' });
    const base = await baseUrl();
    const res = await fetch(`${base}/api/public/town-crier/gongs/midas_pk_valid/beacon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'modal_open' }),
    });

    expect(res.status).toBe(204);
    expect(mocks.prisma.gong.findUnique).toHaveBeenCalledWith({
      where: { publishableKey: 'midas_pk_valid' },
      select: { id: true },
    });
    expect(mocks.safeWaitUntil).toHaveBeenCalledTimes(1);
    const sql = String(mocks.prisma.$executeRaw.mock.calls[0][0]?.join?.(' ') ?? '');
    expect(sql).toContain('modal_opens');
  });

  it('accepts the widget fallback path gong id with a bearer publishable key', async () => {
    mocks.prisma.gong.findUnique.mockResolvedValue({ id: 'gong_2' });
    const base = await baseUrl();
    const res = await fetch(`${base}/api/public/town-crier/gongs/gong_2/beacon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer midas_pk_valid' },
      body: JSON.stringify({ type: 'impression' }),
    });

    expect(res.status).toBe(204);
    expect(mocks.prisma.gong.findUnique).toHaveBeenCalledWith({
      where: { publishableKey: 'midas_pk_valid' },
      select: { id: true },
    });
    const sql = String(mocks.prisma.$executeRaw.mock.calls[0][0]?.join?.(' ') ?? '');
    expect(sql).toContain('impressions');
  });

  it('does not write metrics when the publishable key does not resolve to a gong', async () => {
    mocks.prisma.gong.findUnique.mockResolvedValue(null);
    const base = await baseUrl();
    const res = await fetch(`${base}/api/public/town-crier/gongs/midas_pk_unknown/beacon`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'impression' }),
    });

    expect(res.status).toBe(204);
    expect(mocks.safeWaitUntil).not.toHaveBeenCalled();
    expect(mocks.prisma.$executeRaw).not.toHaveBeenCalled();
  });
});
