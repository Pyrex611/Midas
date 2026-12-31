import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    userSettings: { findUnique: vi.fn() },
    gong: { findFirst: vi.fn(), findMany: vi.fn() },
    newsletterBroadcast: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    newsletterQueueItem: { count: vi.fn(), deleteMany: vi.fn() },
    productEvent: { create: vi.fn().mockResolvedValue({ id: 'pe_1' }) },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

import publicRoutes from '../server/routes/public/townCrier.public.routes';
import { publishWebBroadcast } from '../server/controllers/townCrier.controller';
import { webhookDispatchService } from '../server/services/webhookDispatch.service';

const gong = {
  id: 'gong_1',
  userId: 'u1',
  name: 'Acme Weekly',
  slug: 'weekly',
  description: 'Notes for builders',
  cadence: 'weekly',
  accentColor: '#4A2559',
  archiveEnabled: true,
  publishableKey: 'midas_pk_test',
  templateStyle: 'card',
};

function mockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = vi.fn((c: number) => { res.statusCode = c; return res; });
  res.json = vi.fn((b: any) => { res.body = b; return res; });
  return res;
}

describe('public archive JSON API', () => {
  let server: Server | undefined;
  let base = '';

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/public/town-crier', publicRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.userSettings.findUnique.mockResolvedValue({
      userId: 'u1',
      publicHandle: 'acme',
      companyName: 'Acme Co',
      brandColorHex: '#123456',
      brandInitials: 'AC',
      logoUrl: null,
      user: { name: 'Acme Team' },
    });
    mocks.prisma.gong.findFirst.mockResolvedValue(gong);
  });

  it('lists only completed public issues for a Gong with absolute links', async () => {
    mocks.prisma.newsletterBroadcast.findMany.mockResolvedValue([
      {
        id: 'br_1',
        slug: 'deliverability-2027',
        subject: 'Deliverability in 2027',
        excerpt: 'What changes next year',
        seoDescription: 'SEO summary',
        coverImageUrl: 'https://cdn.example/cover.png',
        createdAt: new Date('2026-11-01T10:00:00Z'),
        templateStyle: 'editorial',
        deliveryMode: 'WEB_ONLY',
      },
    ]);

    const res = await fetch(`${base}/api/public/town-crier/archive/acme/weekly`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.schemaVersion).toBe('1.0');
    expect(body.publication).toMatchObject({
      id: 'gong_1',
      name: 'Acme Weekly',
      slug: 'weekly',
      path: '/g/acme/weekly',
    });
    expect(body.brand.name).toBe('Acme Co');
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0]).toMatchObject({
      id: 'br_1',
      slug: 'deliverability-2027',
      title: 'Deliverability in 2027',
      path: '/g/acme/weekly/issues/deliverability-2027',
    });
    expect(body.issues[0].url).toContain('/g/acme/weekly/issues/deliverability-2027');
    expect(mocks.prisma.newsletterBroadcast.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { gongId: 'gong_1', status: 'COMPLETED', isPublicArchive: true },
      })
    );
  });

  it('returns safe rendered HTML and cleans personalisation tokens in issue detail', async () => {
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue({
      id: 'br_1',
      slug: 'hello-world',
      subject: 'Hello world',
      body: '## Why\n\nHi {{firstName|there}},\n\nHello **world**',
      excerpt: null,
      seoDescription: null,
      coverImageUrl: null,
      createdAt: new Date('2026-11-01T10:00:00Z'),
      templateStyle: 'editorial',
      deliveryMode: 'WEB_ONLY',
    });

    const res = await fetch(`${base}/api/public/town-crier/archive/acme/weekly/issues/hello-world`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.issue.title).toBe('Hello world');
    expect(body.issue.contentHtml).toContain('<h3>Why</h3>');
    expect(body.issue.contentHtml).toContain('Hi there,');
    expect(body.issue.contentHtml).toContain('<strong>world</strong>');
    expect(body.issue.contentHtml).not.toContain('{{firstName');
    expect(body.issue.blocks).toEqual([
      { type: 'heading', level: 3, text: 'Why' },
      { type: 'paragraph', text: 'Hi there,' },
      { type: 'paragraph', text: 'Hello **world**' },
    ]);
  });

  it('returns 404 for unknown publications', async () => {
    mocks.prisma.gong.findFirst.mockResolvedValue(null);
    const res = await fetch(`${base}/api/public/town-crier/archive/acme/missing`);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/not found/i);
  });
});

describe('publishing WEB_ONLY essays', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.userSettings.findUnique.mockResolvedValue({ publicHandle: 'acme' });
  });

  it('publishes a DRAFT web essay, returns its public path, and emits article.published', async () => {
    const dispatch = vi.spyOn(webhookDispatchService, 'dispatch').mockResolvedValue(undefined);
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue({
      id: 'br_1',
      userId: 'u1',
      deliveryMode: 'WEB_ONLY',
      status: 'DRAFT',
      slug: 'hello-world',
      subject: 'Hello world',
      body: '## Why\n\nHello',
      excerpt: 'Teaser',
      seoDescription: 'SEO',
      gong: { id: 'gong_1', slug: 'weekly', name: 'Acme Weekly' },
    });
    mocks.prisma.newsletterBroadcast.update.mockResolvedValue({
      id: 'br_1',
      status: 'COMPLETED',
      isPublicArchive: true,
      slug: 'hello-world',
    });

    const res = mockRes();
    await publishWebBroadcast(
      { user: { id: 'u1' }, params: { id: 'br_1' }, get: () => undefined } as any,
      res,
      vi.fn()
    );

    expect(res.statusCode).toBe(200);
    expect(mocks.prisma.newsletterBroadcast.update).toHaveBeenCalledWith({
      where: { id: 'br_1' },
      data: { status: 'COMPLETED', isPublicArchive: true },
    });
    expect(res.body.publicPath).toBe('/g/acme/weekly/issues/hello-world');
    await Promise.resolve();
    expect(mocks.prisma.productEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1', event: 'article_published', source: 'web_archive' }),
    });
    expect(dispatch).toHaveBeenCalledWith({
      userId: 'u1',
      event: 'article.published',
      payload: expect.objectContaining({
        issueId: 'br_1',
        slug: 'hello-world',
        title: 'Hello world',
        path: '/g/acme/weekly/issues/hello-world',
        url: 'https://midas.pyrexxai.com/g/acme/weekly/issues/hello-world',
        contentHtml: expect.stringContaining('<h3>Why</h3>'),
        gong: { id: 'gong_1', slug: 'weekly', name: 'Acme Weekly' },
      }),
    });
  });

  it('does not re-emit article.published for an already published essay', async () => {
    const dispatch = vi.spyOn(webhookDispatchService, 'dispatch').mockResolvedValue(undefined);
    const published = {
      id: 'br_3',
      userId: 'u1',
      deliveryMode: 'WEB_ONLY',
      status: 'COMPLETED',
      slug: 'already-live',
      subject: 'Already live',
      body: 'Body',
      gong: { id: 'gong_1', slug: 'weekly', name: 'Acme Weekly' },
    };
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue(published);
    const res = mockRes();
    await publishWebBroadcast(
      { user: { id: 'u1' }, params: { id: 'br_3' }, get: () => undefined } as any,
      res,
      vi.fn()
    );
    expect(res.statusCode).toBe(200);
    expect(mocks.prisma.newsletterBroadcast.update).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('refuses to publish email broadcasts through the web-only endpoint', async () => {
    mocks.prisma.newsletterBroadcast.findFirst.mockResolvedValue({
      id: 'br_2',
      userId: 'u1',
      deliveryMode: 'EMAIL_AND_WEB',
      status: 'DRAFT',
      gong: null,
    });
    const res = mockRes();
    await publishWebBroadcast({ user: { id: 'u1' }, params: { id: 'br_2' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/web-only/i);
    expect(mocks.prisma.newsletterBroadcast.update).not.toHaveBeenCalled();
  });
});
