import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    artifact: { findMany: vi.fn(), findFirst: vi.fn() },
    artifactEvent: { create: vi.fn(), findMany: vi.fn() },
  },
  uploadFile: vi.fn(),
  resolveGeminiKey: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/blob.service', () => ({ blobService: { uploadFile: mocks.uploadFile } }));
vi.mock('../server/services/ai.service', () => ({ aiService: { resolveGeminiKey: mocks.resolveGeminiKey } }));

import { PLAN_TIERS } from '../server/services/billing/plans';
import { PlanGuardService, planGuardService } from '../server/services/billing/planGuard.service';
import { createArtifactToken, verifyArtifactToken, hashIp } from '../server/lib/artifactLinks';
import { inspectUploadBytes, stripImageMetadata, cleanUploadFilename } from '../server/services/fileSafety.service';
import { ArtifactService, MAX_ARTIFACT_UPLOAD_BYTES } from '../server/services/artifact.service';
import { articleService } from '../server/services/article.service';
import {
  imageGenerationService,
  buildImagePrompt,
  buildImageAltText,
  IMAGE_GENERATION_CREDITS,
} from '../server/services/imageGeneration.service';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  return Buffer.concat([len, body, crc]);
}

function makePng(withText = true): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunks = [PNG_SIGNATURE, pngChunk('IHDR', ihdr)];
  if (withText) chunks.push(pngChunk('tEXt', Buffer.from('Comment\0secret gps location', 'latin1')));
  chunks.push(pngChunk('IDAT', Buffer.alloc(700, 0x2a)));
  chunks.push(pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(chunks);
}

function makeJpeg(withExif = true): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  const app0Payload = Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1');
  const app0Len = Buffer.alloc(2);
  app0Len.writeUInt16BE(app0Payload.length + 2);
  parts.push(Buffer.from([0xff, 0xe0]), app0Len, app0Payload);
  if (withExif) {
    const exif = Buffer.from('Exif\0\0GPS-SECRET', 'latin1');
    const len = Buffer.alloc(2);
    len.writeUInt16BE(exif.length + 2);
    parts.push(Buffer.from([0xff, 0xe1]), len, exif);
    const comment = Buffer.from('hidden comment', 'latin1');
    const clen = Buffer.alloc(2);
    clen.writeUInt16BE(comment.length + 2);
    parts.push(Buffer.from([0xff, 0xfe]), clen, comment);
  }
  const sosLen = Buffer.from([0x00, 0x04]);
  parts.push(Buffer.from([0xff, 0xda]), sosLen, Buffer.from([0x01, 0x02, 0xff, 0xd9]));
  return Buffer.concat(parts);
}

describe('Artifact plan limits', () => {
  it('uses the 1/10/50 per-entity and 10/50/100 MB ladder', () => {
    expect(PLAN_TIERS.SCOUT.maxArtifactsPerEntity).toBe(1);
    expect(PLAN_TIERS.SCOUT.maxArtifactSizeMb).toBe(10);
    expect(PLAN_TIERS.CHIEF.maxArtifactsPerEntity).toBe(10);
    expect(PLAN_TIERS.CHIEF.maxArtifactSizeMb).toBe(50);
    expect(PLAN_TIERS.SYNDICATE.maxArtifactsPerEntity).toBe(50);
    expect(PLAN_TIERS.SYNDICATE.maxArtifactSizeMb).toBe(100);
  });

  it('builds an upgrade-aware limit message', () => {
    const guard = new PlanGuardService();
    expect(guard.artifactLimitMessage(PLAN_TIERS.SCOUT)).toContain('Upgrade to Chief');
    expect(guard.artifactLimitMessage(PLAN_TIERS.CHIEF)).toContain('Upgrade to Syndicate');
    expect(guard.artifactLimitMessage(PLAN_TIERS.SYNDICATE)).not.toContain('Upgrade to');
  });
});

describe('Artifact smart-link tokens', () => {
  it('round-trips a signed token without embedding PII', () => {
    const token = createArtifactToken({ artifactId: 'art_123', leadId: 'lead_9', recipientId: 'rec_4' });
    const verified = verifyArtifactToken(token);
    expect(verified).toMatchObject({ v: 1, a: 'art_123', l: 'lead_9', r: 'rec_4' });
    const body = JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8'));
    expect(Object.keys(body).sort()).toEqual(['a', 'e', 'l', 'r', 'v']);
  });

  it('rejects tampered, malformed and expired tokens', () => {
    const token = createArtifactToken({ artifactId: 'art_123' });
    expect(verifyArtifactToken(`${token}x`)).toBeNull();
    expect(verifyArtifactToken('not-a-token')).toBeNull();
    expect(verifyArtifactToken('')).toBeNull();
    const expired = createArtifactToken({ artifactId: 'art_123', nowSeconds: 1000, ttlSeconds: 10 });
    expect(verifyArtifactToken(expired, { nowSeconds: 1005 })).not.toBeNull();
    expect(verifyArtifactToken(expired, { nowSeconds: 1011 })).toBeNull();
  });

  it('hashes IPs irreversibly', () => {
    const hash = hashIp('203.0.113.5');
    expect(hash).toHaveLength(32);
    expect(hash).not.toContain('203.0.113.5');
    expect(hashIp('203.0.113.5')).toBe(hash);
    expect(hashIp('')).toBeNull();
  });

  it('verifies links signed with older rotation keys and requires an explicit secret in production', () => {
    const saved = {
      nodeEnv: process.env.NODE_ENV,
      secret: process.env.ARTIFACT_LINK_SECRET,
      secrets: process.env.ARTIFACT_LINK_SECRETS,
      enc: process.env.ENCRYPTION_KEY,
    };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.ARTIFACT_LINK_SECRET;
      delete process.env.ARTIFACT_LINK_SECRETS;
      expect(() => createArtifactToken({ artifactId: 'art_prod' })).toThrow(/ARTIFACT_LINK_SECRET/);

      process.env.ARTIFACT_LINK_SECRET = 'new-secret';
      const oldToken = (() => {
        delete process.env.ARTIFACT_LINK_SECRET;
        process.env.ARTIFACT_LINK_SECRETS = 'old-secret';
        return createArtifactToken({ artifactId: 'art_old' });
      })();

      process.env.ARTIFACT_LINK_SECRET = 'new-secret';
      process.env.ARTIFACT_LINK_SECRETS = 'old-secret';
      const newToken = createArtifactToken({ artifactId: 'art_new' });
      expect(verifyArtifactToken(newToken)).toMatchObject({ a: 'art_new' });
      expect(verifyArtifactToken(oldToken)).toMatchObject({ a: 'art_old' });
    } finally {
      process.env.NODE_ENV = saved.nodeEnv;
      if (saved.secret === undefined) delete process.env.ARTIFACT_LINK_SECRET;
      else process.env.ARTIFACT_LINK_SECRET = saved.secret;
      if (saved.secrets === undefined) delete process.env.ARTIFACT_LINK_SECRETS;
      else process.env.ARTIFACT_LINK_SECRETS = saved.secrets;
      if (saved.enc === undefined) delete process.env.ENCRYPTION_KEY;
      else process.env.ENCRYPTION_KEY = saved.enc;
    }
  });

  it('rewrites artifact maps to per-recipient /r links when ids exist', () => {
    const service = new ArtifactService();
    const tracked = service.trackArtifactMap(
      {
        guide: { id: 'art_1', url: 'https://example.com/guide.pdf', type: 'DOCUMENT', title: 'Guide' },
        legacy: { url: 'https://example.com/legacy', type: 'LINK', title: 'Legacy' },
      },
      { leadId: 'lead_7' }
    );
    expect(tracked.guide.url).toMatch(/\/r\/[^/]+\.[^/]+$/);
    const token = tracked.guide.url.split('/r/')[1];
    expect(verifyArtifactToken(token)).toMatchObject({ a: 'art_1', l: 'lead_7' });
    expect(tracked.legacy.url).toBe('https://example.com/legacy');
  });
});

describe('Upload file safety', () => {
  it('sniffs real types from bytes and ignores misleading extensions', () => {
    expect(inspectUploadBytes(Buffer.concat([PNG_SIGNATURE, pngChunk('IEND', Buffer.alloc(0))]), 'photo.exe')).toMatchObject({ mimeType: 'image/png', kind: 'IMAGE' });
    expect(inspectUploadBytes(Buffer.from('%PDF-1.7\n...'), 'report.pdf')).toMatchObject({ mimeType: 'application/pdf', kind: 'DOCUMENT' });
    expect(inspectUploadBytes(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(8)]), 'clip.mp4')).toMatchObject({ mimeType: 'video/mp4', kind: 'VIDEO' });
    expect(inspectUploadBytes(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]), 'brief.docx')).toMatchObject({ kind: 'DOCUMENT' });
  });

  it('rejects SVG, HTML, plain ZIP archives and unknown binaries', () => {
    expect(() => inspectUploadBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), 'logo.svg')).toThrow(/SVG/);
    expect(() => inspectUploadBytes(Buffer.from('<?xml version="1.0"?><svg/>'), 'logo.png')).toThrow(/SVG/);
    expect(() => inspectUploadBytes(Buffer.from('<!doctype html><html></html>'), 'page.pdf')).toThrow(/HTML/);
    expect(() => inspectUploadBytes(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(20)]), 'archive.zip')).toThrow(/ZIP/);
    expect(() => inspectUploadBytes(Buffer.from('MZ\x90\x00binary'), 'tool.exe')).toThrow(/Unsupported/);
    expect(() => inspectUploadBytes(Buffer.alloc(0), 'empty.pdf')).toThrow(/empty/);
  });

  it('strips EXIF and comments from JPEG while keeping JFIF', () => {
    const out = stripImageMetadata(makeJpeg(true), 'image/jpeg');
    expect(out.includes(Buffer.from('GPS-SECRET'))).toBe(false);
    expect(out.includes(Buffer.from('hidden comment'))).toBe(false);
    expect(out.includes(Buffer.from('JFIF'))).toBe(true);
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
  });

  it('strips PNG text chunks and keeps image chunks intact', () => {
    const out = stripImageMetadata(makePng(true), 'image/png');
    expect(out.includes(Buffer.from('secret gps location'))).toBe(false);
    expect(out.includes(Buffer.from('IHDR'))).toBe(true);
    expect(out.includes(Buffer.from('IDAT'))).toBe(true);
    expect(out.subarray(-8).toString('latin1')).toContain('IEND');
  });

  it('cleans unsafe filenames', () => {
    expect(cleanUploadFilename('../evil/..\\path\\report<>:"?.pdf')).toBe('report.pdf');
    expect(cleanUploadFilename('')).toBe('file');
  });

  it('rejects oversize uploads before touching storage', async () => {
    const service = new ArtifactService();
    const capacity = vi.spyOn(planGuardService, 'assertArtifactCapacity');
    try {
      await expect(
        service.uploadFileArtifact(
          'user_1',
          { size: MAX_ARTIFACT_UPLOAD_BYTES + 1, buffer: Buffer.from('%PDF-1.7'), originalname: 'big.pdf' } as Express.Multer.File,
          {}
        )
      ).rejects.toThrow(/4MB/);
      expect(capacity).not.toHaveBeenCalled();
      expect(mocks.uploadFile).not.toHaveBeenCalled();
    } finally {
      capacity.mockRestore();
    }
  });
});

describe('Context-aware AI image generation', () => {
  const consumeAiCredits = vi.spyOn(planGuardService, 'consumeAiCredits');

  beforeEach(() => {
    vi.clearAllMocks();
    consumeAiCredits.mockResolvedValue(undefined);
    mocks.resolveGeminiKey.mockResolvedValue('gem-test-key');
    mocks.uploadFile.mockResolvedValue('https://cdn.example.com/ai-images/x.png');
    delete process.env.OPENAI_API_KEY;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    consumeAiCredits.mockRestore();
  });

  it('builds a prompt from context and enforces safety rules', () => {
    const prompt = buildImagePrompt({
      title: 'Cold email deliverability in 2027',
      summary: 'How authentication and warm-up protect inbox placement.',
      sectionHeading: 'Why SPF, DKIM and DMARC matter',
      audience: 'B2B SaaS founders',
      niche: 'email infrastructure',
      keywords: ['deliverability', 'authentication'],
      brandColors: ['#4A2559', '#D4AF37'],
      style: 'editorial-illustration',
    });
    expect(prompt).toContain('Why SPF, DKIM and DMARC matter');
    expect(prompt).toContain('B2B SaaS founders');
    expect(prompt).toContain('#4A2559');
    expect(prompt).toMatch(/no text/i);
    expect(prompt).toMatch(/watermarks/i);
    expect(prompt).not.toMatch(/\n/);
    expect(buildImageAltText({ title: 'Cold email deliverability', style: 'minimal-3d' })).toBe('Minimal 3D illustration of Cold email deliverability.');
  });

  it('rejects empty context before charging credits', async () => {
    await expect(imageGenerationService.generate('user_1', {})).rejects.toThrow(/Provide at least/);
    expect(consumeAiCredits).not.toHaveBeenCalled();
  });

  it('generates via Gemini, strips metadata, stores the image and charges 5 credits', async () => {
    const png = makePng(true);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }] } }] }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const image = await imageGenerationService.generate('user_1', {
      title: 'Warm-up schedules that work',
      keywords: ['deliverability'],
      aspectRatio: '4:3',
      style: 'editorial-photo',
    });

    expect(image.provider).toBe('gemini');
    expect(image.mimeType).toBe('image/png');
    expect(image.url).toBe('https://cdn.example.com/ai-images/x.png');
    expect(image.creditsUsed).toBe(IMAGE_GENERATION_CREDITS);
    expect(consumeAiCredits).toHaveBeenCalledWith('user_1', 5, true);
    expect(fetchMock.mock.calls[0][0]).toContain('gemini-2.5-flash-image:generateContent');
    const stored = mocks.uploadFile.mock.calls[0][1] as Buffer;
    expect(stored.includes(Buffer.from('secret gps location'))).toBe(false);
    expect(mocks.uploadFile.mock.calls[0][0]).toMatch(/^ai-images\/user_1\/[a-f0-9]{24}\.png$/);
  });

  it('falls back to OpenAI when Gemini fails and the OpenAI key is set', async () => {
    process.env.OPENAI_API_KEY = 'sk-test';
    const png = makePng(false);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'model unavailable' } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const image = await imageGenerationService.generate('user_1', { title: 'Pipeline hygiene', aspectRatio: '9:16' });
    expect(image.provider).toBe('openai');
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.openai.com/v1/images/generations');
    const openAiBody = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(openAiBody.size).toBe('1024x1536');
  });

  it('fails clearly when no provider is configured', async () => {
    mocks.resolveGeminiKey.mockResolvedValue(null);
    await expect(imageGenerationService.generate('user_1', { title: 'No provider' })).rejects.toThrow(/GEMINI_API_KEY/);
    expect(consumeAiCredits).not.toHaveBeenCalled();
  });

  it('does not charge credits when the provider fails to produce an image', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { message: 'blocked' } }), { status: 400 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(imageGenerationService.generate('user_1', { title: 'Blocked prompt' })).rejects.toThrow(/Image generation failed/);
    expect(consumeAiCredits).not.toHaveBeenCalled();
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it('only generates AI images for article drafts when explicitly requested', async () => {
    const genSpy = vi.spyOn(imageGenerationService, 'generate').mockResolvedValue({
      url: 'https://cdn.example.com/ai.png',
      alt: 'AI image',
      prompt: 'p',
      provider: 'gemini',
      model: 'm',
      style: 'editorial-photo',
      aspectRatio: '16:9',
      mimeType: 'image/png',
      bytes: 10,
      creditsUsed: IMAGE_GENERATION_CREDITS,
    });
    try {
      delete process.env.UNSPLASH_ACCESS_KEY;
      expect(await articleService.suggestImages(['topic'], { userId: 'user_1' })).toEqual([]);
      expect(genSpy).not.toHaveBeenCalled();
      const images = await articleService.suggestImages(['topic'], { userId: 'user_1', generateImage: true });
      expect(images[0]).toMatchObject({ url: 'https://cdn.example.com/ai.png', creditsUsed: IMAGE_GENERATION_CREDITS });
      expect(genSpy).toHaveBeenCalledTimes(1);
    } finally {
      genSpy.mockRestore();
    }
  });
});
