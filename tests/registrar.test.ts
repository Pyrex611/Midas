import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => {
  const db: any = { orders: [] as any[], domains: [] as any[], audit: [] as any[] };
  let seq = 0;
  const prisma: any = {
    registrarOrder: {
      findUnique: async ({ where }: any) => {
        if (where.userId_idempotencyKey) {
          const k = where.userId_idempotencyKey;
          return db.orders.find((o: any) => o.userId === k.userId && o.idempotencyKey === k.idempotencyKey) || null;
        }
        return db.orders.find((o: any) => o.id === where.id) || null;
      },
      findFirst: async ({ where }: any) => {
        return (
          db.orders.find((o: any) => {
            if (where.userId && o.userId !== where.userId) return false;
            if (where.OR) {
              return where.OR.some((c: any) => (c.id && o.id === c.id) || (c.vercelOrderId && o.vercelOrderId === c.vercelOrderId) || (c.domainName && o.domainName === c.domainName));
            }
            return true;
          }) || null
        );
      },
      findMany: async ({ where }: any) => db.orders.filter((o: any) => !where?.userId || o.userId === where.userId),
      create: async ({ data }: any) => {
        const err: any = new Error('dup');
        if (db.orders.some((o: any) => o.userId === data.userId && o.idempotencyKey === data.idempotencyKey)) {
          err.code = 'P2002';
          throw err;
        }
        const row = { id: `ord_local_${++seq}`, status: 'PENDING', createdAt: new Date(), updatedAt: new Date(), ...data };
        db.orders.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = db.orders.find((o: any) => o.id === where.id);
        if (!row) throw new Error('order not found');
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
    },
    domain: {
      findUnique: async ({ where }: any) => db.domains.find((d: any) => (where.domainName ? d.domainName === where.domainName : d.id === where.id)) || null,
      findFirst: async ({ where }: any) => db.domains.find((d: any) => (!where.domainName || d.domainName === where.domainName) && (!where.userId || d.userId === where.userId)) || null,
      create: async ({ data }: any) => {
        const row = { id: `dom_${++seq}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        db.domains.push(row);
        return row;
      },
    },
    workspace: { findUnique: async () => ({ id: 'ws1' }) },
    workspaceAuditLog: { create: async ({ data }: any) => { db.audit.push(data); return { id: 'aud' }; } },
  };
  return { db, prisma };
});

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));

import { registrarService, RegistrarError } from '../server/services/registrar.service';

const savedEnv = { ...process.env };
const contact = {
  firstName: 'Jay',
  lastName: 'Bistro',
  email: 'jay@example.test',
  phone: '+15551234567',
  address1: '100 Market St',
  city: 'San Francisco',
  state: 'CA',
  zip: '94105',
  country: 'US',
};

function jsonResponse(body: any, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) } as any;
}

beforeEach(() => {
  m.db.orders.length = 0;
  m.db.domains.length = 0;
  m.db.audit.length = 0;
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  process.env.VERCEL_TOKEN = 'vercel-test-token';
  process.env.VERCEL_TEAM_ID = 'team_123';
  process.env.DOMAIN_PURCHASE_ENABLED = 'true';
});

afterEach(() => {
  process.env = { ...savedEnv };
  vi.restoreAllMocks();
});

describe('Vercel registrar service', () => {
  it('searches domains through the public Vercel endpoint and normalizes availability/pricing', async () => {
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      return jsonResponse({
        results: [
          { domain: 'alreadytaken.com', available: false },
          { domain: 'midas-available-2027.com', available: true, years: 1, price: 11.9, renewalPrice: 11.9, premium: false },
        ],
      });
    }) as any;

    const results = await registrarService.search(['AlreadyTaken.com', 'midas-available-2027.com', 'already-taken.com']);
    expect(results).toEqual([
      { domain: 'alreadytaken.com', available: false, years: 1, price: null, renewalPrice: null, currency: 'USD', platformFee: null, totalPrice: null, renewalPlatformFee: null, renewalTotalPrice: null, premium: false, reason: 'unavailable' },
      { domain: 'midas-available-2027.com', available: true, years: 1, price: 11.9, renewalPrice: 11.9, currency: 'USD', platformFee: 2, totalPrice: 13.9, renewalPlatformFee: 2, renewalTotalPrice: 13.9, premium: false },
      { domain: 'already-taken.com', available: false, years: 1, price: null, renewalPrice: null, currency: 'USD', platformFee: null, totalPrice: null, renewalPlatformFee: null, renewalTotalPrice: null, premium: false, reason: 'no_result' },
    ]);
    expect(calls[0].url).toBe('https://api.vercel.com/v1/registrar/domains/search');
    expect(calls[0].init.headers.Authorization).toBeUndefined();
    await expect(registrarService.search(['not a domain'])).rejects.toMatchObject({ status: 422, code: 'validation_failed' });
  });

  it('buys a domain with confirmed price and contact, stores encrypted contact and is idempotent', async () => {
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('/search')) {
        return jsonResponse({ results: [{ domain: 'mynewdomain.com', available: true, years: 1, price: 11.9, renewalPrice: 11.9, premium: false }] });
      }
      if (String(url).includes('/buy')) return jsonResponse({ orderId: 'v_order_1', _links: {} });
      throw new Error(`Unexpected URL ${url}`);
    }) as any;

    const created = await registrarService.buy('u1', {
      domain: 'mynewdomain.com',
      years: 2,
      autoRenew: false,
      expectedPrice: 23.8,
      contactInformation: contact,
      idempotencyKey: 'buy-mynewdomain-1',
    });
    expect(created).toMatchObject({ domainName: 'mynewdomain.com', status: 'ORDERED', vercelOrderId: 'v_order_1', duplicate: false, registrantVerification: { autoVerified: false } });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain('/v1/registrar/domains/mynewdomain.com/buy?teamId=team_123');
    expect(calls[1].init.headers.Authorization).toBe('Bearer vercel-test-token');
    const body = JSON.parse(calls[1].init.body);
    expect(body).toMatchObject({ autoRenew: false, years: 2, expectedPrice: 23.8, contactInformation: contact });
    const stored = m.db.orders[0];
    expect(stored.contactEncrypted).toMatch(/^v1:/);
    expect(stored.contactEncrypted).not.toContain('jay@example.test');
    expect(m.db.audit.some((a: any) => a.action === 'domain.purchase_requested')).toBe(true);

    const replay = await registrarService.buy('u1', {
      domain: 'mynewdomain.com',
      years: 2,
      autoRenew: false,
      expectedPrice: 23.8,
      contactInformation: contact,
      idempotencyKey: 'buy-mynewdomain-1',
    });
    expect(replay).toMatchObject({ duplicate: true, vercelOrderId: 'v_order_1' });
    expect(calls).toHaveLength(2);
  });

  it('rejects price mismatches, disabled purchases and missing idempotency keys before calling Vercel buy', async () => {
    global.fetch = vi.fn(async () => jsonResponse({ results: [{ domain: 'mynewdomain.com', available: true, years: 1, price: 11.9, renewalPrice: 11.9 }] })) as any;
    await expect(
      registrarService.buy('u1', { domain: 'mynewdomain.com', years: 1, expectedPrice: 5, contactInformation: contact, idempotencyKey: 'k1' })
    ).rejects.toMatchObject({ status: 409, code: 'expected_price_mismatch' });
    expect(m.db.orders).toHaveLength(0);

    await expect(
      registrarService.buy('u1', { domain: 'mynewdomain.com', years: 1, expectedPrice: 11.9, contactInformation: contact })
    ).rejects.toMatchObject({ status: 422 });

    delete process.env.DOMAIN_PURCHASE_ENABLED;
    await expect(
      registrarService.buy('u1', { domain: 'mynewdomain.com', years: 1, expectedPrice: 11.9, contactInformation: contact, idempotencyKey: 'k2' }, { isAdmin: false })
    ).rejects.toMatchObject({ status: 403, code: 'domain_purchase_disabled' });
  });

  it('syncs order status, auto-imports a completed domain and manages DNS records', async () => {
    m.db.orders.push({
      id: 'ord_local_1', userId: 'u1', workspaceId: 'ws1', domainName: 'mynewdomain.com', years: 1, autoRenew: true,
      expectedPrice: 11.9, status: 'ORDERED', vercelOrderId: 'v_order_1', idempotencyKey: 'k1', createdAt: new Date(), updatedAt: new Date(),
    });
    const calls: any[] = [];
    global.fetch = vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init });
      const u = String(url);
      if (u.includes('/v1/registrar/orders/v_order_1')) {
        return jsonResponse({ orderId: 'v_order_1', status: 'completed', domains: [{ domainName: 'mynewdomain.com', status: 'completed' }] });
      }
      if (u.includes('/v5/domains/mynewdomain.com/records') && (init.method || 'GET') === 'GET') {
        return jsonResponse({ records: [{ id: 'rec1', type: 'A', name: '@', value: '1.2.3.4', ttl: 3600 }] });
      }
      if (u.includes('/v2/domains/mynewdomain.com/records')) return jsonResponse({ uid: 'rec2' });
      if (u.includes('/v1/domains/records/rec2')) return jsonResponse({});
      throw new Error(`Unexpected URL ${u}`);
    }) as any;

    const synced = await registrarService.getOrder('u1', 'v_order_1');
    expect(synced).toMatchObject({ status: 'COMPLETED', remote: { status: 'completed', domainStatus: 'completed' } });
    expect(m.db.domains.find((d: any) => d.domainName === 'mynewdomain.com')).toMatchObject({ userId: 'u1', status: 'pending_setup' });
    expect(m.db.audit.some((a: any) => a.action === 'domain.purchased')).toBe(true);

    const records = await registrarService.listDnsRecords('u1', 'mynewdomain.com');
    expect(records).toEqual([{ id: 'rec1', type: 'A', name: '@', value: '1.2.3.4', ttl: 3600, priority: null, createdAt: null, updatedAt: null }]);

    const created = await registrarService.createDnsRecord('u1', 'mynewdomain.com', { type: 'mx', name: '@', value: 'mail.example.com', priority: 10, ttl: 3600 });
    expect(created).toMatchObject({ id: 'rec2', type: 'MX', name: '@', value: 'mail.example.com', mxPriority: 10, ttl: 3600 });
    const createBody = JSON.parse(calls.find((c) => c.url.includes('/v2/domains/mynewdomain.com/records')).init.body);
    expect(createBody).toEqual({ type: 'MX', name: '@', value: 'mail.example.com', ttl: 3600, mxPriority: 10 });

    await registrarService.updateDnsRecord('u1', 'mynewdomain.com', 'rec2', { type: 'TXT', name: '_dmarc', value: 'v=DMARC1; p=none' });
    await registrarService.deleteDnsRecord('u1', 'mynewdomain.com', 'rec2');
    expect(calls.some((c) => c.init.method === 'PATCH' && c.url.includes('/v1/domains/records/rec2'))).toBe(true);
    expect(calls.some((c) => c.init.method === 'DELETE' && c.url.includes('/v1/domains/records/rec2'))).toBe(true);

    await expect(registrarService.listDnsRecords('u2', 'mynewdomain.com')).rejects.toBeInstanceOf(RegistrarError);
    await expect(registrarService.listDnsRecords('u2', 'mynewdomain.com')).rejects.toMatchObject({ status: 403, code: 'domain_not_managed' });
  });
});
