import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    artifact: {
      count: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    artifactEvent: { create: vi.fn(), findMany: vi.fn() },
    lead: { findUnique: vi.fn() },
    leadActivityEvent: { create: vi.fn(), findMany: vi.fn() },
  },
  blob: {
    uploadFile: vi.fn(),
    createSignedUpload: vi.fn(),
    readFile: vi.fn(),
    deleteFile: vi.fn(),
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/blob.service', () => ({ blobService: mocks.blob }));

import { PLAN_TIERS } from '../server/services/billing/plans';
import { planGuardService } from '../server/services/billing/planGuard.service';
import {
  createArtifactToken,
  createArtifactUploadToken,
  verifyArtifactUploadToken,
} from '../server/lib/artifactLinks';
import {
  scanUploadBytes,
  isSendableScanStatus,
  inspectUploadBytes,
} from '../server/services/fileSafety.service';
import {
  artifactService,
  MAX_ARTIFACT_ATTACHMENT_BYTES,
} from '../server/services/artifact.service';
import artifactLinkRoutes from '../server/routes/artifactLink.routes';

const CHIEF_SUB = {
  config: PLAN_TIERS.CHIEF,
  isAdmin: false,
  subscription: { status: 'ACTIVE' },
} as any;
const SCOUT_SUB = {
  config: PLAN_TIERS.SCOUT,
  isAdmin: false,
  subscription: { status: 'ACTIVE' },
} as any;

function pdfBuffer(bytes = 200): Buffer {
  const header = Buffer.from('%PDF-1.7\n');
  return Buffer.concat([header, Buffer.alloc(Math.max(0, bytes - header.length), 0x41)]);
}

let subSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  subSpy = vi.spyOn(planGuardService, 'getOrInitSubscription').mockResolvedValue(CHIEF_SUB);
  mocks.prisma.artifact.count.mockResolvedValue(0);
  mocks.prisma.artifactEvent.create.mockResolvedValue({ id: 'evt_1' });
  mocks.prisma.leadActivityEvent.create.mockResolvedValue({ id: 'act_1' });
  mocks.blob.deleteFile.mockResolvedValue(undefined);
  mocks.blob.uploadFile.mockResolvedValue('https://cdn.example.com/artifacts/final.pdf');
  mocks.blob.createSignedUpload.mockResolvedValue({
    uploadUrl: 'https://storage.example.com/signed-upload',
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
    provider: 'supabase',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.ARTIFACT_SCAN_URL;
  delete process.env.FILE_SCAN_URL;
  delete process.env.ARTIFACT_SCAN_API_KEY;
  delete process.env.FILE_SCAN_API_KEY;
});

describe('R1 — artifact capacity and usage', () => {
  it('blocks a second Scout artifact with an upgrade message', async () => {
    subSpy.mockResolvedValue(SCOUT_SUB);
    mocks.prisma.artifact.count.mockResolvedValue(1);

    await expect(planGuardService.assertArtifactCapacity('user_1', { campaignId: 'camp_1' })).rejects.toThrow(
      /Upgrade to Chief/
    );
    await expect(planGuardService.assertArtifactCapacity('user_1', { campaignId: 'camp_1' })).rejects.toThrow(
      /1 artifact\(s\) per Campaign\/Gong\/Broadcast/
    );
  });

  it('reports a usage meter that matches the plan limits', async () => {
    mocks.prisma.artifact.count.mockResolvedValue(3);

    const usage = await artifactService.getArtifactUsage('user_1', { campaignId: 'camp_1' });

    expect(usage).toMatchObject({
      used: 3,
      limit: 10,
      remaining: 7,
      maxFileSizeMb: 50,
      maxAttachmentSizeMb: 5,
      plan: 'CHIEF',
      displayName: 'Chief (Pro)',
    });
    expect(mocks.prisma.artifact.count).toHaveBeenCalledWith({ where: { userId: 'user_1', campaignId: 'camp_1' } });
  });

  it('reports admin accounts as unlimited', async () => {
    subSpy.mockResolvedValue({ ...CHIEF_SUB, isAdmin: true });
    mocks.prisma.artifact.count.mockResolvedValue(99);

    const usage = await artifactService.getArtifactUsage('admin_1', {});
    expect(usage.unlimited).toBe(true);
    expect(usage.plan).toBe('ADMIN');
  });
});

describe('R2 — signed uploads, safety checks and scanning', () => {
  it('round-trips, tampers and expires upload tokens', () => {
    const token = createArtifactUploadToken({
      path: 'artifacts/u1/staging/abc-deck.pdf',
      userId: 'u1',
      filename: 'deck.pdf',
      mimeType: 'application/pdf',
      maxBytes: 50 * 1024 * 1024,
      nowSeconds: 1000,
      ttlSeconds: 60,
    });
    expect(verifyArtifactUploadToken(token, { nowSeconds: 1030 })).toMatchObject({
      u: 'u1',
      n: 'deck.pdf',
      m: 'application/pdf',
    });
    expect(verifyArtifactUploadToken(`${token}x`, { nowSeconds: 1030 })).toBeNull();
    expect(verifyArtifactUploadToken(token, { nowSeconds: 1061 })).toBeNull();
  });

  it('accepts a 20MB file on Chief but blocks 20MB on Scout before storage', async () => {
    const size = 20 * 1024 * 1024;
    const session = await artifactService.createSignedUpload('user_1', {
      filename: 'Series A Deck.pdf',
      contentType: 'application/pdf',
      sizeBytes: size,
      title: 'Series A Deck',
      campaignId: 'camp_1',
    });

    expect(session.maxBytes).toBe(50 * 1024 * 1024);
    expect(session.uploadUrl).toBe('https://storage.example.com/signed-upload');
    expect(session.uploadToken).toBeTruthy();
    expect(session.storagePath).toMatch(/^artifacts\/user_1\/staging\/[a-f0-9-]+-series-a-deck\.pdf$/);
    expect(verifyArtifactUploadToken(session.uploadToken, { nowSeconds: Math.floor(Date.now() / 1000) })).toMatchObject({
      u: 'user_1',
      b: 50 * 1024 * 1024,
    });

    subSpy.mockResolvedValue(SCOUT_SUB);
    mocks.blob.createSignedUpload.mockClear();
    await expect(
      artifactService.createSignedUpload('user_1', {
        filename: 'big.pdf',
        contentType: 'application/pdf',
        sizeBytes: size,
        campaignId: 'camp_1',
      })
    ).rejects.toThrow(/maximum size of 10MB/);
    expect(mocks.blob.createSignedUpload).not.toHaveBeenCalled();
  });

  it('finalizes a 20MB upload, stores cleaned bytes and removes the staging file', async () => {
    const size = 20 * 1024 * 1024;
    const session = await artifactService.createSignedUpload('user_1', {
      filename: 'Deck.pdf',
      contentType: 'application/pdf',
      sizeBytes: size,
      title: 'Deck',
      campaignId: 'camp_1',
    });
    const raw = pdfBuffer(size);
    mocks.blob.readFile.mockResolvedValue(raw);
    mocks.blob.uploadFile.mockResolvedValue('https://cdn.example.com/artifacts/final-deck.pdf');
    mocks.prisma.artifact.create.mockImplementation(async ({ data }: any) => ({ id: 'art_new', ...data }));

    const artifact = await artifactService.finalizeUploadedArtifact('user_1', {
      uploadToken: session.uploadToken,
      campaignId: 'camp_1',
    });

    expect(mocks.blob.readFile).toHaveBeenCalledWith(session.storagePath);
    expect(mocks.blob.uploadFile).toHaveBeenCalledWith(expect.stringMatching(/^artifacts\/user_1\/\d+-deck\.pdf$/), expect.any(Buffer));
    expect(mocks.blob.deleteFile).toHaveBeenCalledWith(session.storagePath);
    const storedBuffer = mocks.blob.uploadFile.mock.calls[0][1] as Buffer;
    expect(storedBuffer.length).toBe(size);
    expect(mocks.prisma.artifact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user_1',
        title: 'Deck',
        slug: 'deck',
        kind: 'FILE',
        mode: 'STATIC',
        mimeType: 'application/pdf',
        sizeBytes: size,
        scanStatus: 'CLEAN',
        attachmentMode: 'LINK',
        storagePath: expect.stringMatching(/^artifacts\/user_1\/\d+-deck\.pdf$/),
      }),
    });
    expect(artifact).toMatchObject({ id: 'art_new', scanStatus: 'CLEAN' });
  });

  it('rejects and cleans up a disguised executable', async () => {
    mocks.blob.readFile.mockResolvedValue(Buffer.from('MZ\x90\x00malware'));
    const storagePath = 'artifacts/user_1/staging/abc-report.pdf';

    await expect(
      artifactService.finalizeUploadedArtifact('user_1', {
        storagePath,
        filename: 'report.pdf',
        campaignId: 'camp_1',
      })
    ).rejects.toThrow(/Unsupported file type/);

    expect(mocks.blob.deleteFile).toHaveBeenCalledWith(storagePath);
    expect(mocks.blob.uploadFile).not.toHaveBeenCalled();
    expect(mocks.prisma.artifact.create).not.toHaveBeenCalled();
  });

  it('rejects path traversal and another user’s staging path', async () => {
    await expect(
      artifactService.finalizeUploadedArtifact('user_2', {
        storagePath: 'artifacts/user_1/staging/abc-deck.pdf',
        filename: 'deck.pdf',
      })
    ).rejects.toThrow(/Invalid upload storage path/);
    await expect(
      artifactService.finalizeUploadedArtifact('user_1', {
        storagePath: 'artifacts/user_1/staging/../secret.pdf',
        filename: 'deck.pdf',
      })
    ).rejects.toThrow(/Invalid upload storage path/);
  });

  it('allows attachments only for newsletters and Gongs, caps them at 5MB, and rejects video attachments', async () => {
    await expect(
      artifactService.createSignedUpload('user_1', {
        filename: 'deck.pdf',
        attachmentMode: 'MIME_ATTACHMENT',
        campaignId: 'camp_1',
      })
    ).rejects.toThrow(/Attachments are only available for newsletters and Gong broadcasts/);

    await expect(
      artifactService.createSignedUpload('user_1', {
        filename: 'big.pdf',
        attachmentMode: 'MIME_ATTACHMENT',
        gongId: 'gong_1',
        sizeBytes: MAX_ARTIFACT_ATTACHMENT_BYTES + 1,
      })
    ).rejects.toThrow(/5MB or smaller/);

    await expect(
      artifactService.createSignedUpload('user_1', {
        filename: 'clip.mp4',
        attachmentMode: 'MIME_ATTACHMENT',
        gongId: 'gong_1',
        sizeBytes: 1024,
      })
    ).rejects.toThrow(/link-only/);

    const campaignAttach = await artifactService.createSignedUpload('user_1', {
      filename: 'deck.pdf',
      attachmentMode: 'LINK',
      campaignId: 'camp_1',
    });
    expect(campaignAttach.maxBytes).toBe(50 * 1024 * 1024);
  });

  it('interprets external scanner verdicts fail-closed and only sends CLEAN files', async () => {
    process.env.ARTIFACT_SCAN_URL = 'https://scanner.example.com/scan';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ clean: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'infected' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ verdict: 'pending' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('scanner down', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(scanUploadBytes(pdfBuffer(), 'a.pdf', 'application/pdf')).resolves.toMatchObject({ status: 'CLEAN' });
    await expect(scanUploadBytes(pdfBuffer(), 'b.pdf', 'application/pdf')).resolves.toMatchObject({ status: 'INFECTED' });
    await expect(scanUploadBytes(pdfBuffer(), 'c.pdf', 'application/pdf')).resolves.toMatchObject({ status: 'PENDING' });
    await expect(scanUploadBytes(pdfBuffer(), 'd.pdf', 'application/pdf')).resolves.toMatchObject({ status: 'ERROR' });

    expect(isSendableScanStatus('CLEAN')).toBe(true);
    expect(isSendableScanStatus('PENDING')).toBe(false);
    expect(isSendableScanStatus('ERROR')).toBe(false);
    expect(isSendableScanStatus('INFECTED')).toBe(false);
  });

  it('stores PENDING scan results as unsendable and rejects INFECTED uploads with cleanup', async () => {
    process.env.ARTIFACT_SCAN_URL = 'https://scanner.example.com/scan';
    const pendingFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'pending' }), { status: 200 }));
    vi.stubGlobal('fetch', pendingFetch);
    mocks.blob.readFile.mockResolvedValue(pdfBuffer());
    mocks.prisma.artifact.create.mockImplementation(async ({ data }: any) => ({ id: 'art_pending', ...data }));

    const stored = await artifactService.finalizeUploadedArtifact('user_1', {
      storagePath: 'artifacts/user_1/staging/pending-deck.pdf',
      filename: 'deck.pdf',
      campaignId: 'camp_1',
    });
    expect(stored).toMatchObject({ scanStatus: 'PENDING' });

    const infectedFetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ clean: false }), { status: 200 }));
    vi.stubGlobal('fetch', infectedFetch);
    mocks.blob.deleteFile.mockClear();
    mocks.blob.uploadFile.mockClear();
    mocks.prisma.artifact.create.mockClear();

    await expect(
      artifactService.finalizeUploadedArtifact('user_1', {
        storagePath: 'artifacts/user_1/staging/infected-deck.pdf',
        filename: 'deck.pdf',
        campaignId: 'camp_1',
      })
    ).rejects.toThrow(/malware scanning/);
    expect(mocks.blob.deleteFile).toHaveBeenCalledWith('artifacts/user_1/staging/infected-deck.pdf');
    expect(mocks.blob.uploadFile).not.toHaveBeenCalled();
    expect(mocks.prisma.artifact.create).not.toHaveBeenCalled();
  });

  it('only resolves CLEAN, ≤5MB, non-video MIME attachments for newsletters and Gongs', async () => {
    const base = {
      userId: 'user_1',
      gongId: 'gong_1',
      attachmentMode: 'MIME_ATTACHMENT',
    };
    mocks.prisma.artifact.findMany.mockResolvedValue([
      { ...base, id: 'a1', sizeBytes: 1000, mimeType: 'application/pdf', scanStatus: 'CLEAN', url: 'https://cdn.example/a1.pdf', title: 'Guide', slug: 'guide' },
      { ...base, id: 'a2', sizeBytes: 1000, mimeType: 'application/pdf', scanStatus: 'PENDING', url: 'https://cdn.example/a2.pdf', title: 'Pending', slug: 'pending' },
      { ...base, id: 'a3', sizeBytes: MAX_ARTIFACT_ATTACHMENT_BYTES + 1, mimeType: 'application/pdf', scanStatus: 'CLEAN', url: 'https://cdn.example/a3.pdf', title: 'Too big', slug: 'too-big' },
      { ...base, id: 'a4', sizeBytes: 1000, mimeType: 'video/mp4', scanStatus: 'CLEAN', url: 'https://cdn.example/a4.mp4', title: 'Clip', slug: 'clip' },
    ]);

    const attachments = await artifactService.resolveMimeAttachmentsForScope('user_1', { gongId: 'gong_1' });
    expect(attachments).toEqual([
      { filename: 'guide.pdf', url: 'https://cdn.example/a1.pdf', contentType: 'application/pdf' },
    ]);
  });

  it('deletes hosted files with the artifact but leaves external link artifacts untouched', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValueOnce({
      id: 'art_file',
      storagePath: 'artifacts/user_1/123-guide.pdf',
      url: 'https://cdn.example.com/guide.pdf',
      kind: 'FILE',
    });
    mocks.prisma.artifact.deleteMany.mockResolvedValue({ count: 1 });

    await artifactService.deleteArtifact('user_1', 'art_file');
    expect(mocks.blob.deleteFile).toHaveBeenCalledWith('artifacts/user_1/123-guide.pdf');
    expect(mocks.prisma.artifact.deleteMany).toHaveBeenCalledWith({ where: { id: 'art_file', userId: 'user_1' } });

    mocks.blob.deleteFile.mockClear();
    mocks.prisma.artifact.findFirst.mockResolvedValueOnce({
      id: 'art_link',
      storagePath: null,
      url: 'https://example.com/page',
      kind: 'LINK',
    });
    await artifactService.deleteArtifact('user_1', 'art_link');
    expect(mocks.blob.deleteFile).not.toHaveBeenCalled();
  });

  it('rejects blocked extensions on the inline upload path too', async () => {
    await expect(
      artifactService.uploadFileArtifact(
        'user_1',
        { size: 200, buffer: pdfBuffer(), originalname: 'deck.js' } as Express.Multer.File,
        { campaignId: 'camp_1' }
      )
    ).rejects.toThrow(/file type is not accepted/);
    expect(mocks.blob.uploadFile).not.toHaveBeenCalled();
  });

  it('still inspects bytes from the filename-independent signature', () => {
    expect(inspectUploadBytes(pdfBuffer(), 'image.png')).toMatchObject({ mimeType: 'application/pdf' });
  });
});

describe('R3 — smart link reader, actions and lead activity', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
  });

  async function startApp() {
    const app = express();
    app.set('trust proxy', false);
    app.use('/r', artifactLinkRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    return `http://127.0.0.1:${address.port}`;
  }

  function mockResolvedArtifact(overrides: Record<string, any> = {}) {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_1',
      url: 'https://cdn.example.com/guide.pdf',
      title: 'Pricing <Guide>',
      description: 'A short guide',
      kind: 'FILE',
      type: 'DOCUMENT',
      slug: 'pricing-guide',
      mimeType: 'application/pdf',
      sizeBytes: 1024 * 1024 * 2,
      attachmentMode: 'LINK',
      scanStatus: 'CLEAN',
      ...overrides,
    });
    mocks.prisma.artifact.findUnique.mockResolvedValue({
      id: 'art_1',
      title: 'Pricing <Guide>',
      slug: 'pricing-guide',
      campaignId: 'camp_1',
    });
    mocks.prisma.lead.findUnique.mockResolvedValue({ id: 'lead_1', campaignId: 'camp_1' });
  }

  it('serves an escaped reader page, records VIEW and mirrors ARTIFACT_VIEW to lead activity', async () => {
    mockResolvedArtifact();
    const token = createArtifactToken({ artifactId: 'art_1', leadId: 'lead_1' });
    const base = await startApp();

    const res = await fetch(`${base}/r/${token}`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(html).toContain('Pricing &lt;Guide&gt;');
    expect(html).not.toContain('Pricing <Guide>');
    expect(html).toContain('/r/' + token + '/download');
    expect(mocks.prisma.artifactEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        artifactId: 'art_1',
        type: 'VIEW',
        leadId: 'lead_1',
        ipHash: expect.any(String),
      }),
    });
    expect(mocks.prisma.leadActivityEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        leadId: 'lead_1',
        campaignId: 'camp_1',
        eventType: 'ARTIFACT_VIEW',
        metadata: expect.objectContaining({ artifactTitle: 'Pricing <Guide>', slug: 'pricing-guide', artifactEvent: 'VIEW' }),
      }),
    });
    expect(token).not.toContain('lead_1');
    const payload = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
    expect(payload.l).toBe('lead_1');
  });

  it('records CLICK and DOWNLOAD actions before redirecting to the destination', async () => {
    mockResolvedArtifact();
    const token = createArtifactToken({ artifactId: 'art_1', leadId: 'lead_1' });
    const base = await startApp();

    const clickRes = await fetch(`${base}/r/${token}/click`, { redirect: 'manual' });
    expect(clickRes.status).toBe(302);
    expect(clickRes.headers.get('location')).toBe('https://cdn.example.com/guide.pdf');
    expect(mocks.prisma.artifactEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'CLICK', leadId: 'lead_1' }),
    });
    expect(mocks.prisma.leadActivityEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'ARTIFACT_CLICK' }),
    });

    mocks.prisma.artifactEvent.create.mockClear();
    mocks.prisma.leadActivityEvent.create.mockClear();

    const downloadRes = await fetch(`${base}/r/${token}/download`, { redirect: 'manual' });
    expect(downloadRes.status).toBe(302);
    expect(downloadRes.headers.get('location')).toBe('https://cdn.example.com/guide.pdf');
    expect(mocks.prisma.artifactEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'DOWNLOAD', leadId: 'lead_1' }),
    });
    expect(mocks.prisma.leadActivityEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: 'ARTIFACT_DOWNLOAD' }),
    });
  });

  it('shows a friendly 410 page when a deleted artifact link is opened', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue(null);
    const token = createArtifactToken({ artifactId: 'art_deleted', leadId: 'lead_1' });
    const base = await startApp();

    for (const path of [`/r/${token}`, `/r/${token}/click`, `/r/${token}/download`]) {
      const res = await fetch(`${base}${path}`, { redirect: 'manual' });
      expect(res.status).toBe(410);
      expect(await res.text()).toContain('This link is no longer available');
    }
    expect(mocks.prisma.artifactEvent.create).not.toHaveBeenCalled();
  });

  it('shows a friendly 410 page for invalid or expired tokens', async () => {
    const expired = createArtifactToken({ artifactId: 'art_1', nowSeconds: 1, ttlSeconds: 1 });
    const base = await startApp();
    const res = await fetch(`${base}/r/${expired}`);
    expect(res.status).toBe(410);
    expect(mocks.prisma.artifact.findFirst).not.toHaveBeenCalled();
  });
});
