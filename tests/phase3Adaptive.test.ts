import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    artifact: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      count: vi.fn(),
    },
    artifactEvent: { create: vi.fn(), findMany: vi.fn() },
    lead: { findUnique: vi.fn() },
    newsletterRecipient: { findUnique: vi.fn() },
    leadActivityEvent: { create: vi.fn() },
  },
  blob: { uploadFile: vi.fn(), deleteFile: vi.fn(), readFile: vi.fn(), createSignedUpload: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/blob.service', () => ({ blobService: mocks.blob }));

import { personalisationService } from '../server/services/personalisation.service';
import {
  validateAdaptiveTemplate,
  renderMarkdownToHtml,
  assertSafeRenderedHtml,
} from '../server/lib/adaptiveTemplates';
import { artifactService } from '../server/services/artifact.service';
import { planGuardService } from '../server/services/billing/planGuard.service';
import { createArtifactToken } from '../server/lib/artifactLinks';
import artifactLinkRoutes from '../server/routes/artifactLink.routes';

const lead = (over: any = {}) => ({
  id: 'l1',
  email: 'x@y.com',
  name: 'JOHN SMITH DDS',
  company: 'Bright Smiles',
  status: 'NEW',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(planGuardService, 'assertArtifactCapacity').mockResolvedValue({} as any);
  mocks.prisma.artifactEvent.create.mockResolvedValue({ id: 'evt_1' });
  mocks.prisma.leadActivityEvent.create.mockResolvedValue({ id: 'act_1' });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S1 — personalisation comparisons and quoted fallbacks', () => {
  it('supports comparison conditionals on niche and aliases industry', () => {
    const dental = lead({ enrichedData: { industry: 'Dental' } });
    expect(
      personalisationService.personalise(
        dental,
        'Hello',
        '{{#if niche == "Dental"}}Dental welcome{{else}}General welcome{{/if}}'
      ).body
    ).toBe('Dental welcome');
    expect(
      personalisationService.personalise(
        lead({ enrichedData: { industry: 'Retail' } }),
        'Hello',
        '{{#if niche == "Dental"}}Dental welcome{{else}}General welcome{{/if}}'
      ).body
    ).toBe('General welcome');
    expect(
      personalisationService.personalise(
        dental,
        'Hello',
        '{{#if niche != "Retail"}}Not retail{{/if}}'
      ).body
    ).toBe('Not retail');
  });

  it('supports whitespace around pipes and quoted fallbacks', () => {
    const out = personalisationService.personalise(
      lead({ name: null, company: null }),
      'Hi',
      'Hi {{ firstName | "there" }} from {{ company | \'your team\' }}'
    );
    expect(out.body).toBe('Hi there from your team');
    expect(out.unresolved).toEqual([]);
  });

  it('still falls back automatically for missing values without literal tags', () => {
    const out = personalisationService.personalise(lead({ name: null }), 'Hi', 'Hi {{name}}, at {{company}}');
    expect(out.body).toBe('Hi there, at Bright Smiles');
    expect(out.body).not.toContain('{{');
  });
});

describe('S1 — adaptive template rendering', () => {
  it('escapes every inserted value in HTML templates', () => {
    const result = personalisationService.renderTemplate(
      { id: 'l1', name: '<script>alert(1)</script>', company: null, enrichedData: { industry: 'Dental' } },
      '<h2>Hi {{ name }}</h2><p>{{company | "your company"}} · {{#if niche == "Dental"}}Dental{{else}}Other{{/if}}</p>',
      { format: 'HTML', defaults: { company: 'Fallback Co' } }
    );
    expect(result.content).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.content).not.toContain('<script>');
    expect(result.content).toContain('Fallback Co');
    expect(result.content).toContain('Dental');
    expect(result.values.name).toBe('<script>alert(1)</script>');
    expect(result.values.company).toBe('Fallback Co');
  });

  it('reports missing variables but never leaves literal template tags', () => {
    const result = personalisationService.renderTemplate({ id: 'l1' }, 'Hi {{unknown_thing}} and {{company}}');
    expect(result.content).toBe('Hi and your company');
    expect(result.unresolved).toContain('unknown_thing');
    expect(result.values.company).toBe('your company');
  });

  it('rejects script content and unsafe markup at save time', () => {
    expect(() => validateAdaptiveTemplate('<script>alert(1)</script>', 'HTML')).toThrow(/Script tags/);
    expect(() => validateAdaptiveTemplate('<img src=x onerror=alert(1)>', 'HTML')).toThrow(/event handlers/i);
    expect(() => validateAdaptiveTemplate('<iframe src="https://x"></iframe>', 'HTML')).toThrow(/not allowed/);
    expect(() => validateAdaptiveTemplate('{{name}}', 'MARKDOWN')).not.toThrow();
  });

  it('renders Markdown to a safe escaped HTML subset', () => {
    const html = renderMarkdownToHtml('## Hello **{{name}}**\n\n<script>alert(1)</script>\n\n- one\n- two\n\n[link](javascript:alert(1)) [ok](https://example.com)');
    expect(html).toContain('<h3>Hello <strong>{{name}}</strong></h3>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="https://example.com"');
  });

  it('blocks unsafe URLs that arrive through rendered values', () => {
    expect(() => assertSafeRenderedHtml('<a href="javascript:alert(1)">click</a>')).toThrow(/Unsafe/);
    expect(() => assertSafeRenderedHtml('<p>Hello &lt;script&gt;</p>')).not.toThrow();
  });
});

describe('S1 — adaptive artifact service', () => {
  it('validates and creates an adaptive artifact with escaped rendering defaults', async () => {
    mocks.prisma.artifact.create.mockImplementation(async ({ data }: any) => ({ id: 'art_a', ...data }));

    await expect(
      artifactService.createAdaptiveArtifact('user_1', {
        title: 'Dental welcome',
        templateBody: '<script>alert(1)</script>',
        format: 'HTML',
      })
    ).rejects.toThrow(/Script tags/);
    expect(mocks.prisma.artifact.create).not.toHaveBeenCalled();

    const created = await artifactService.createAdaptiveArtifact('user_1', {
      title: 'Dental welcome',
      templateBody: '<h1>Hello {{name | "there"}}</h1>',
      format: 'HTML',
      defaults: { niche: 'Dental' },
      campaignId: 'camp_1',
    });

    expect(mocks.prisma.artifact.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        title: 'Dental welcome',
        kind: 'TEMPLATE',
        mode: 'ADAPTIVE',
        format: 'HTML',
        templateBody: '<h1>Hello {{name | "there"}}</h1>',
        defaults: { niche: 'Dental' },
        url: '',
        version: 1,
      }),
    });
    expect(created.id).toBe('art_a');
  });

  it('updates an adaptive artifact and increments its version', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_a',
      mode: 'ADAPTIVE',
      title: 'Old',
      slug: 'old',
      description: null,
      usagePrompt: null,
      templateBody: 'Hi {{name}}',
      format: 'MARKDOWN',
      defaults: null,
      url: '',
      isOneTime: false,
      version: 1,
    });
    mocks.prisma.artifact.update.mockResolvedValue({ id: 'art_a', version: 2 });

    await artifactService.updateAdaptiveArtifact('user_1', 'art_a', {
      title: 'New',
      templateBody: 'Hello {{name}}',
    });

    expect(mocks.prisma.artifact.update).toHaveBeenCalledWith({
      where: { id: 'art_a' },
      data: expect.objectContaining({
        title: 'New',
        templateBody: 'Hello {{name}}',
        version: { increment: 1 },
      }),
    });

    mocks.prisma.artifact.findFirst.mockResolvedValue({ id: 'art_static', mode: 'STATIC' });
    await expect(artifactService.updateAdaptiveArtifact('user_1', 'art_static', { title: 'x' })).rejects.toThrow(
      /Only adaptive reader artifacts can be edited/
    );
  });

  it('resolves adaptive smart links without requiring a destination URL', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_a',
      userId: 'user_1',
      url: '',
      title: 'Welcome',
      description: null,
      kind: 'TEMPLATE',
      type: 'DOCUMENT',
      slug: 'welcome',
      mimeType: null,
      sizeBytes: null,
      attachmentMode: 'LINK',
      scanStatus: 'CLEAN',
      mode: 'ADAPTIVE',
      templateBody: 'Hi {{name}}',
      defaults: null,
      format: 'MARKDOWN',
      version: 2,
    });
    const token = createArtifactToken({ artifactId: 'art_a', recipientId: 'rec_1' });
    const resolved = await artifactService.resolveSmartLink(token);
    expect(resolved).toMatchObject({
      artifactId: 'art_a',
      mode: 'ADAPTIVE',
      url: '',
      templateBody: 'Hi {{name}}',
      version: 2,
      recipientId: 'rec_1',
    });

    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_static',
      userId: 'user_1',
      url: '',
      title: 'Broken',
      description: null,
      kind: 'LINK',
      type: 'LINK',
      slug: 'broken',
      mimeType: null,
      sizeBytes: null,
      attachmentMode: 'LINK',
      scanStatus: 'CLEAN',
      mode: 'STATIC',
      templateBody: null,
      defaults: null,
      format: 'WEB',
      version: 1,
    });
    expect(await artifactService.resolveSmartLink(createArtifactToken({ artifactId: 'art_static' }))).toBeNull();
  });

  it('previews an adaptive artifact with sample recipient values', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_a',
      mode: 'ADAPTIVE',
      version: 3,
      templateBody: '## Hello {{name}}\n\n{{#if niche == "Dental"}}Dental teams get a bonus.{{else}}General teams welcome.{{/if}}',
      format: 'MARKDOWN',
      defaults: null,
    });

    const preview = await artifactService.previewAdaptiveArtifact('user_1', 'art_a', {
      name: 'Alex',
      niche: 'Dental',
    });

    expect(preview.contentHtml).toContain('<h3>Hello Alex</h3>');
    expect(preview.contentHtml).toContain('Dental teams get a bonus.');
    expect(preview.values).toMatchObject({ name: 'Alex' });
    expect(preview.format).toBe('MARKDOWN');
  });

  it('caches identical renders by artifact version and values but re-renders changed values', async () => {
    const artifact = {
      id: 'art_cache',
      userId: 'user_1',
      version: 1,
      templateBody: 'Hi {{name}}',
      format: 'MARKDOWN',
      defaults: null,
    };
    mocks.prisma.lead.findUnique.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      name: where.id === 'lead_a' ? 'Alex' : 'Jordan',
      email: `${where.id}@example.com`,
    }));

    const first = await artifactService.renderAdaptiveArtifact(artifact, { leadId: 'lead_a' });
    const second = await artifactService.renderAdaptiveArtifact(artifact, { leadId: 'lead_a' });
    const other = await artifactService.renderAdaptiveArtifact(artifact, { leadId: 'lead_b' });

    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(second.contentHtml).toBe(first.contentHtml);
    expect(second.renderedHash).toBe(first.renderedHash);
    expect(other.cached).toBe(false);
    expect(other.contentHtml).toContain('Jordan');
    expect(other.contentHtml).not.toContain('Alex');
  });
});

describe('S1 — adaptive reader route', () => {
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

  it('renders personalised HTML, strips scripts, and records what the recipient saw', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_adaptive',
      userId: 'user_1',
      url: '',
      title: 'For <Dental> teams',
      description: 'Personalised note',
      kind: 'TEMPLATE',
      type: 'DOCUMENT',
      slug: 'dental-note',
      mimeType: null,
      sizeBytes: null,
      attachmentMode: 'LINK',
      scanStatus: 'CLEAN',
      mode: 'ADAPTIVE',
      templateBody: '<h2>Hello {{name}}</h2><p>{{#if niche == "Dental"}}Dental bonus{{else}}General{{/if}}</p>',
      defaults: null,
      format: 'HTML',
      version: 4,
    });
    mocks.prisma.newsletterRecipient.findUnique.mockResolvedValue({
      id: 'rec_1',
      email: 'alex@example.com',
      name: 'Alex <script>x</script>',
      metadata: { niche: 'Dental' },
    });
    const token = createArtifactToken({ artifactId: 'art_adaptive', recipientId: 'rec_1' });
    const base = await startApp();

    const res = await fetch(`${base}/r/${token}`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(html).toContain('Hello Alex &lt;script&gt;x&lt;/script&gt;');
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('Dental bonus');
    expect(html).toContain('For &lt;Dental&gt; teams');
    expect(mocks.prisma.artifactEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        artifactId: 'art_adaptive',
        type: 'VIEW',
        recipientId: 'rec_1',
        renderHash: expect.any(String),
        renderedContent: expect.stringContaining('Dental bonus'),
        renderValues: expect.objectContaining({ name: 'Alex <script>x</script>' }),
      }),
    });
  });

  it('redirects adaptive download requests to the reader page', async () => {
    mocks.prisma.artifact.findFirst.mockResolvedValue({
      id: 'art_adaptive',
      userId: 'user_1',
      url: '',
      title: 'Note',
      description: null,
      kind: 'TEMPLATE',
      type: 'DOCUMENT',
      slug: 'note',
      mimeType: null,
      sizeBytes: null,
      attachmentMode: 'LINK',
      scanStatus: 'CLEAN',
      mode: 'ADAPTIVE',
      templateBody: 'Hello',
      defaults: null,
      format: 'MARKDOWN',
      version: 1,
    });
    const token = createArtifactToken({ artifactId: 'art_adaptive' });
    const base = await startApp();
    const res = await fetch(`${base}/r/${token}/download`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/r/${token}`);
  });
});
