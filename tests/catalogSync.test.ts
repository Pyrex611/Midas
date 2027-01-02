import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => {
  const db: any = { sources: [] as any[], items: [] as any[], media: [] as any[] };
  let seq = 0;
  const prisma: any = {
    catalogSource: {
      create: async ({ data }: any) => {
        const row = { id: `src_${++seq}`, isActive: true, lastSyncedAt: null, lastSyncError: null, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.sources.push(row);
        return row;
      },
      findMany: async ({ where }: any) => db.sources.filter((s: any) => s.workspaceId === where.workspaceId),
      findFirst: async ({ where }: any) => db.sources.find((s: any) => (!where.id || s.id === where.id) && (!where.workspaceId || s.workspaceId === where.workspaceId)) || null,
      update: async ({ where, data }: any) => {
        const row = db.sources.find((s: any) => s.id === where.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
    },
    catalogItem: {
      upsert: async ({ where, update, create }: any) => {
        const key = where.sourceId_externalId;
        let row = db.items.find((i: any) => i.sourceId === key.sourceId && i.externalId === key.externalId);
        if (row) Object.assign(row, update, { updatedAt: new Date() });
        else {
          row = { id: `item_${++seq}`, createdAt: new Date(), updatedAt: new Date(), ...create };
          db.items.push(row);
        }
        return row;
      },
      findMany: async ({ where }: any) =>
        db.items.filter((i: any) => {
          if (i.workspaceId !== where.workspaceId) return false;
          if (where.sourceId && i.sourceId !== where.sourceId) return false;
          if (where.category && i.category !== where.category) return false;
          if (where.isAvailable !== undefined && i.isAvailable !== where.isAvailable) return false;
          if (where.name?.contains && !i.name.toLowerCase().includes(String(where.name.contains).toLowerCase())) return false;
          return true;
        }),
    },
    mediaAsset: {
      findMany: async ({ where }: any) => db.media.filter((a: any) => a.workspaceId === where.workspaceId && (!where.url?.in || where.url.in.includes(a.url))),
      create: async ({ data }: any) => {
        const row = { id: `asset_${++seq}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        db.media.push(row);
        return row;
      },
    },
  };
  return { db, prisma, ctx: { workspaceId: 'ws1', project: { id: 'proj_default' }, role: 'OWNER' } };
});

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/services/transactional.service', () => ({
  transactionalService: { resolveContext: vi.fn(async () => m.ctx) },
}));
vi.mock('../server/lib/ssrfGuard', () => ({ safePublicFetch: vi.fn() }));

import { safePublicFetch } from '../server/lib/ssrfGuard';
import { merchandisingService } from '../server/services/merchandising.service';

const fetchMock = vi.mocked(safePublicFetch);

beforeEach(() => {
  m.db.sources.length = 0;
  m.db.items.length = 0;
  m.db.media.length = 0;
  m.ctx.role = 'OWNER';
  fetchMock.mockReset();
});

describe('MIDAS-NEWS-001 catalog source sync', () => {
  it('syncs a JSON menu catalog into normalized items and media assets', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          { id: 'dish-1', name: 'Jollof Rice', description: 'Smoky party jollof', category: 'Mains', price: 6500, image: '/images/jollof.jpg', isAvailable: true, tags: 'spicy, rice', link: 'https://jays-bistro.vercel.app/dish/dish-1' },
          { id: 'dish-2', name: 'Grilled Tilapia', category: 'Mains', price: '9800', image: 'https://cdn.example.test/tilapia.jpg', isAvailable: false, tags: ['fish', 'grill'] },
          { id: 'bad-row', name: '' },
        ],
      }),
    } as any);

    const source = await merchandisingService.createSource('u1', {
      name: "Jay's Bistro Menu",
      url: 'https://jays-bistro.vercel.app/api/menu',
      currency: 'NGN',
    });
    expect(source).toMatchObject({ name: "Jay's Bistro Menu", type: 'json_url', currency: 'NGN' });

    const result = await merchandisingService.syncSource('u1', source.id);
    expect(result).toMatchObject({ synced: 2, mediaCreated: 2 });
    expect(m.db.items).toHaveLength(2);
    expect(m.db.items[0]).toMatchObject({
      externalId: 'dish-1',
      name: 'Jollof Rice',
      category: 'Mains',
      price: 6500,
      currency: 'NGN',
      imageUrl: 'https://jays-bistro.vercel.app/images/jollof.jpg',
      deepLink: 'https://jays-bistro.vercel.app/dish/dish-1',
      isAvailable: true,
      tags: ['spicy', 'rice'],
    });
    expect(m.db.items[1]).toMatchObject({ name: 'Grilled Tilapia', price: 9800, isAvailable: false, imageUrl: 'https://cdn.example.test/tilapia.jpg' });
    expect(m.db.media.map((a: any) => a.url).sort()).toEqual([
      'https://cdn.example.test/tilapia.jpg',
      'https://jays-bistro.vercel.app/images/jollof.jpg',
    ]);

    // Re-sync is idempotent for media and updates items in place.
    const again = await merchandisingService.syncSource('u1', source.id);
    expect(again.mediaCreated).toBe(0);
    expect(m.db.items).toHaveLength(2);
    expect(m.db.media).toHaveLength(2);
    expect(m.db.sources[0].lastSyncedAt).toBeTruthy();

    const items = await merchandisingService.listItems('u1', { q: 'jollof', available: true });
    expect(items.map((i: any) => i.name)).toEqual(['Jollof Rice']);
    const assets = await merchandisingService.listMediaAssets('u1');
    expect(assets).toHaveLength(2);
    expect(assets[0]).toMatchObject({ provenance: 'catalog_photo', kind: 'IMAGE' });
  });

  it('blocks viewers from creating catalogs and records sync failures on the source', async () => {
    const source = await merchandisingService.createSource('u1', { name: 'Manual menu', type: 'manual', currency: 'USD' });
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) } as any);
    await expect(merchandisingService.syncSource('u1', source.id)).rejects.toMatchObject({ status: 422, code: 'validation_failed' });

    const remote = await merchandisingService.createSource('u1', { name: 'Broken feed', url: 'https://example.test/menu.json' });
    await expect(merchandisingService.syncSource('u1', remote.id)).rejects.toMatchObject({ status: 502, code: 'catalog_sync_failed' });
    expect(m.db.sources.find((s: any) => s.id === remote.id).lastSyncError).toContain('404');

    m.ctx.role = 'VIEWER';
    await expect(merchandisingService.createSource('u1', { name: 'Viewer source', url: 'https://example.test/menu.json' })).rejects.toMatchObject({ status: 403, code: 'insufficient_role' });
  });
});
