import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { blobService } from './blob.service';
import { planGuardService } from './billing/planGuard.service';
import { assertSafePublicUrl } from '../lib/ssrfGuard';
import { EspAttachment } from './esp/types';
import {
  inspectUploadBytes,
  stripImageMetadata,
  cleanUploadFilename,
  scanUploadBytes,
} from './fileSafety.service';
import {
  buildSmartLink,
  createArtifactToken,
  createArtifactUploadToken,
  resolvePublicBaseUrl,
  verifyArtifactToken,
  verifyArtifactUploadToken,
} from '../lib/artifactLinks';
import { personalisationService } from './personalisation.service';
import {
  AdaptiveFormat,
  assertSafeRenderedHtml,
  escapeHtml,
  normalizeAdaptiveFormat,
  renderMarkdownToHtml,
  validateAdaptiveTemplate,
} from '../lib/adaptiveTemplates';

// Legacy inline route cap under Vercel's 4.5MB request-body limit. Larger files use signed direct uploads.
export const MAX_ARTIFACT_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_ARTIFACT_INLINE_BYTES = MAX_ARTIFACT_UPLOAD_BYTES;
export const MAX_ARTIFACT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const SIGNED_UPLOAD_TTL_SECONDS = 15 * 60;

const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  'svg', 'xml', 'html', 'htm', 'xhtml', 'js', 'mjs', 'cjs', 'exe', 'dll', 'bat', 'cmd', 'com',
  'msi', 'ps1', 'sh', 'php', 'jsp', 'asp', 'aspx', 'zip', 'rar', '7z', 'tar', 'gz', 'hta', 'scr',
]);

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  epub: 'application/epub+zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
};

export interface ArtifactMapEntry {
  id?: string;
  url: string;
  type: string;
  title: string;
}

export interface ArtifactScope {
  campaignId?: string | null;
  gongId?: string | null;
  broadcastId?: string | null;
}

export interface AdaptiveRenderResult {
  contentHtml: string;
  contentText: string;
  values: Record<string, string>;
  unresolved: string[];
  renderedHash: string;
  format: AdaptiveFormat;
  version: number;
  cached: boolean;
}

interface AdaptiveCacheEntry {
  contentHtml: string;
  contentText: string;
  values: Record<string, string>;
  unresolved: string[];
  renderedHash: string;
  format: AdaptiveFormat;
}

const ADAPTIVE_RENDER_CACHE_MAX = 250;
const ARTIFACT_EVENT_CONTENT_MAX = 20_000;
const adaptiveRenderCache = new Map<string, AdaptiveCacheEntry>();

function sanitizeRenderValues(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values).slice(0, 100)) {
    out[String(key).slice(0, 80)] = String(value ?? '').slice(0, 500);
  }
  return out;
}

export class ArtifactService {
  public decorateArtifact<T extends { id: string }>(artifact: T, baseUrl = resolvePublicBaseUrl()) {
    return {
      ...artifact,
      smartLink: buildSmartLink(baseUrl, createArtifactToken({ artifactId: artifact.id })),
    };
  }

  /** Rewrites `{{artifact:slug}}` targets to per-recipient /r/<token> links so clicks are tracked without PII in the URL. */
  public trackArtifactMap(
    map: Record<string, ArtifactMapEntry>,
    ref: { leadId?: string | null; recipientId?: string | null },
    baseUrl = resolvePublicBaseUrl()
  ): Record<string, { url: string; type: string; title: string }> {
    const tracked: Record<string, { url: string; type: string; title: string }> = {};
    for (const [slug, entry] of Object.entries(map)) {
      const url = entry.id
        ? buildSmartLink(baseUrl, createArtifactToken({ artifactId: entry.id, leadId: ref.leadId, recipientId: ref.recipientId }))
        : entry.url;
      tracked[slug] = { url, type: entry.type, title: entry.title };
    }
    return tracked;
  }

  /** Verifies a /r/<token> link and checks the artifact still exists. Returns null when the link is dead. */
  async resolveSmartLink(token: string): Promise<{
    artifactId: string;
    userId: string;
    url: string;
    leadId?: string;
    recipientId?: string;
    title: string;
    description: string | null;
    kind: string;
    type: string;
    slug: string;
    mimeType: string | null;
    sizeBytes: number | null;
    attachmentMode: string;
    scanStatus: string;
    mode: 'STATIC' | 'ADAPTIVE';
    templateBody: string | null;
    defaults: Record<string, unknown> | null;
    format: string;
    version: number;
  } | null> {
    const payload = verifyArtifactToken(token);
    if (!payload) return null;
    const artifact = await prisma.artifact.findFirst({
      where: { id: payload.a },
      select: {
        id: true,
        userId: true,
        url: true,
        title: true,
        description: true,
        kind: true,
        type: true,
        slug: true,
        mimeType: true,
        sizeBytes: true,
        attachmentMode: true,
        scanStatus: true,
        mode: true,
        templateBody: true,
        defaults: true,
        format: true,
        version: true,
      },
    });
    if (!artifact) return null;
    const mode: 'STATIC' | 'ADAPTIVE' = artifact.mode === 'ADAPTIVE' ? 'ADAPTIVE' : 'STATIC';
    const rawUrl = String(artifact.url || '').trim();
    let normalizedUrl = '';
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        normalizedUrl = parsed.toString();
      } catch {
        return null;
      }
    }
    if (mode === 'STATIC' && !normalizedUrl) return null;
    if (mode === 'ADAPTIVE' && !artifact.templateBody) return null;
    return {
      artifactId: artifact.id,
      userId: artifact.userId,
      url: normalizedUrl,
      leadId: payload.l,
      recipientId: payload.r,
      title: artifact.title,
      description: artifact.description,
      kind: artifact.kind,
      type: artifact.type,
      slug: artifact.slug,
      mimeType: artifact.mimeType,
      sizeBytes: artifact.sizeBytes,
      attachmentMode: artifact.attachmentMode,
      scanStatus: artifact.scanStatus,
      mode,
      templateBody: artifact.templateBody || null,
      defaults:
        artifact.defaults && typeof artifact.defaults === 'object' && !Array.isArray(artifact.defaults)
          ? (artifact.defaults as Record<string, unknown>)
          : null,
      format: artifact.format || 'WEB',
      version: artifact.version || 1,
    };
  }

  async recordEvent(input: {
    artifactId: string;
    type: 'CLICK' | 'VIEW' | 'DOWNLOAD';
    leadId?: string | null;
    recipientId?: string | null;
    ipHash?: string | null;
    userAgent?: string | null;
    render?: {
      hash: string;
      content: string;
      values: Record<string, string>;
    } | null;
  }) {
    await prisma.artifactEvent.create({
      data: {
        artifactId: input.artifactId,
        type: input.type,
        leadId: input.leadId || null,
        recipientId: input.recipientId || null,
        ipHash: input.ipHash || null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
        ...(input.render
          ? {
              renderHash: input.render.hash,
              renderedContent: input.render.content.slice(0, ARTIFACT_EVENT_CONTENT_MAX),
              renderValues: sanitizeRenderValues(input.render.values),
            }
          : {}),
      },
    });

    if (!input.leadId) return;
    try {
      const [artifact, lead] = await Promise.all([
        prisma.artifact.findUnique({
          where: { id: input.artifactId },
          select: { id: true, title: true, slug: true, campaignId: true },
        }),
        prisma.lead.findUnique({
          where: { id: input.leadId },
          select: { id: true, campaignId: true },
        }),
      ]);
      if (!lead) return;
      const eventType =
        input.type === 'VIEW' ? 'ARTIFACT_VIEW' : input.type === 'DOWNLOAD' ? 'ARTIFACT_DOWNLOAD' : 'ARTIFACT_CLICK';
      await prisma.leadActivityEvent.create({
        data: {
          leadId: input.leadId,
          campaignId: lead.campaignId || artifact?.campaignId || null,
          eventType,
          metadata: {
            artifactId: input.artifactId,
            artifactTitle: artifact?.title || null,
            slug: artifact?.slug || null,
            artifactEvent: input.type,
            recipientId: input.recipientId || null,
          },
        },
      });
    } catch {
      // Activity timeline mirroring is best-effort; the artifact event itself is already recorded.
    }
  }

  async listEvents(userId: string, artifactId: string, take = 50) {
    const artifact = await prisma.artifact.findFirst({ where: { id: artifactId, userId }, select: { id: true } });
    if (!artifact) throw new Error('Artifact not found');
    return prisma.artifactEvent.findMany({
      where: { artifactId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(take, 1), 200),
    });
  }

  private cleanSlug(raw: string): string {
    return raw
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || `asset-${Date.now()}`;
  }

  private extensionOf(raw: string): string {
    const clean = cleanUploadFilename(raw);
    const dot = clean.lastIndexOf('.');
    if (dot <= 0) return '';
    return clean.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  }

  private normalizeContentType(raw: unknown, filename: string): string {
    const supplied = typeof raw === 'string' ? raw.split(';')[0].trim().toLowerCase() : '';
    const ext = this.extensionOf(filename);
    if (supplied && /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(supplied) && supplied !== 'application/octet-stream') {
      return supplied;
    }
    return CONTENT_TYPE_BY_EXTENSION[ext] || supplied || 'application/octet-stream';
  }

  private validateUploadFilename(filename: string) {
    const clean = cleanUploadFilename(filename);
    const ext = this.extensionOf(clean);
    if (ext && BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
      throw new Error('This file type is not accepted. Upload a PDF, Office document, image or MP4 video instead.');
    }
    return clean;
  }

  private assertScopeAllowsAttachment(input: ArtifactScope & { attachmentMode?: string }) {
    if (input.attachmentMode !== 'MIME_ATTACHMENT') return;
    if (!input.broadcastId && !input.gongId) {
      throw new Error('Attachments are only available for newsletters and Gong broadcasts. Campaigns send tracked links.');
    }
  }

  async listArtifacts(userId: string, filters?: { campaignId?: string; gongId?: string; broadcastId?: string }) {
    const rows = await prisma.artifact.findMany({
      where: {
        userId,
        ...(filters?.campaignId ? { campaignId: filters.campaignId } : {}),
        ...(filters?.gongId ? { gongId: filters.gongId } : {}),
        ...(filters?.broadcastId ? { broadcastId: filters.broadcastId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    const baseUrl = resolvePublicBaseUrl();
    return rows.map((row) => this.decorateArtifact(row, baseUrl));
  }

  async getArtifactUsage(userId: string, scope: ArtifactScope = {}) {
    const { config, isAdmin, subscription } = await planGuardService.getOrInitSubscription(userId);
    const where: any = { userId };
    if (scope.campaignId) where.campaignId = scope.campaignId;
    else if (scope.gongId) where.gongId = scope.gongId;
    else if (scope.broadcastId) where.broadcastId = scope.broadcastId;

    const used = await prisma.artifact.count({ where });
    const limit = config.maxArtifactsPerEntity;
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      maxFileSizeMb: config.maxArtifactSizeMb,
      maxAttachmentSizeMb: Math.round(MAX_ARTIFACT_ATTACHMENT_BYTES / (1024 * 1024)),
      plan: isAdmin ? 'ADMIN' : config.tier,
      displayName: config.displayName,
      isAdmin,
      unlimited: isAdmin,
      subscriptionStatus: subscription.status,
      scope: {
        campaignId: scope.campaignId || null,
        gongId: scope.gongId || null,
        broadcastId: scope.broadcastId || null,
      },
    };
  }

  async createLinkArtifact(
    userId: string,
    input: {
      title: string;
      slug?: string;
      description?: string;
      usagePrompt?: string;
      url: string;
      type?: 'LINK' | 'DOCUMENT' | 'IMAGE';
      attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
      isOneTime?: boolean;
      campaignId?: string | null;
      gongId?: string | null;
      broadcastId?: string | null;
    }
  ) {
    if (!input.title?.trim() || !input.url?.trim()) {
      throw new Error('Title and URL are required');
    }

    const parsedUrl = await assertSafePublicUrl(input.url);

    await planGuardService.assertArtifactCapacity(userId, {
      campaignId: input.campaignId,
      gongId: input.gongId,
      broadcastId: input.broadcastId,
    });

    const slug = this.cleanSlug(input.slug || input.title);
    // Restrict MIME_ATTACHMENT to trusted file uploads; external links always resolve as tracked links.
    const attachmentMode = 'LINK';

    return prisma.artifact.create({
      data: {
        userId,
        campaignId: input.campaignId || null,
        gongId: input.gongId || null,
        broadcastId: input.broadcastId || null,
        title: input.title.trim(),
        slug,
        description: input.description?.trim() || null,
        usagePrompt: input.usagePrompt?.trim() || null,
        type: input.type || 'LINK',
        attachmentMode,
        isOneTime: Boolean(input.isOneTime),
        url: parsedUrl.toString(),
        kind: 'LINK',
        mode: 'STATIC',
        scanStatus: 'CLEAN',
        version: 1,
      },
    });
  }

  async createSignedUpload(
    userId: string,
    input: ArtifactScope & {
      filename: string;
      contentType?: string;
      sizeBytes?: number;
      title?: string;
      slug?: string;
      description?: string;
      usagePrompt?: string;
      attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
      isOneTime?: boolean;
    }
  ) {
    if (!input.filename?.trim()) throw new Error('A filename is required');
    if (input.sizeBytes !== undefined && (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0)) {
      throw new Error('File size must be greater than zero');
    }
    this.assertScopeAllowsAttachment(input);

    const cleanName = this.validateUploadFilename(input.filename);
    const ext = this.extensionOf(cleanName) || 'bin';
    if (input.attachmentMode === 'MIME_ATTACHMENT' && (ext === 'mp4' || ext === 'm4v')) {
      throw new Error('Video files are link-only and cannot be attached to emails.');
    }

    const scope: ArtifactScope = {
      campaignId: input.campaignId || null,
      gongId: input.gongId || null,
      broadcastId: input.broadcastId || null,
    };
    const config = await planGuardService.assertArtifactCapacity(
      userId,
      scope,
      input.sizeBytes !== undefined ? input.sizeBytes : undefined
    );
    let maxBytes = config.maxArtifactSizeMb * 1024 * 1024;
    if (input.attachmentMode === 'MIME_ATTACHMENT') {
      maxBytes = Math.min(maxBytes, MAX_ARTIFACT_ATTACHMENT_BYTES);
      if (input.sizeBytes !== undefined && input.sizeBytes > maxBytes) {
        throw new Error('Email attachments must be 5MB or smaller. Host larger files as a tracked link instead.');
      }
    }

    const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeUser) throw new Error('Invalid user id');
    const baseName = this.cleanSlug(input.slug || input.title || cleanName.replace(/\.[^.]+$/, ''));
    const stagingPath = `artifacts/${safeUser}/staging/${crypto.randomUUID()}-${baseName}.${ext}`;
    const contentType = this.normalizeContentType(input.contentType, cleanName);
    const signed = await blobService.createSignedUpload(stagingPath, contentType, maxBytes, SIGNED_UPLOAD_TTL_SECONDS);
    const uploadToken = createArtifactUploadToken({
      path: stagingPath,
      userId,
      filename: cleanName,
      mimeType: contentType,
      maxBytes,
      ttlSeconds: SIGNED_UPLOAD_TTL_SECONDS,
    });

    return {
      uploadUrl: signed.uploadUrl,
      method: signed.method,
      headers: signed.headers,
      storagePath: stagingPath,
      uploadToken,
      provider: signed.provider,
      expiresAt: signed.expiresAt,
      maxBytes,
      finalizeUrl: '/api/artifacts/finalize',
    };
  }

  private assertStagingPath(userId: string, storagePath: string) {
    const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
    const prefix = `artifacts/${safeUser}/staging/`;
    const rest = storagePath.startsWith(prefix) ? storagePath.slice(prefix.length) : '';
    if (
      !storagePath.startsWith(prefix) ||
      !rest ||
      rest.includes('/') ||
      rest.includes('\\') ||
      rest.includes('..') ||
      !/^[A-Za-z0-9._-]{1,180}$/.test(rest)
    ) {
      throw new Error('Invalid upload storage path');
    }
  }

  async finalizeUploadedArtifact(
    userId: string,
    input: ArtifactScope & {
      uploadToken?: string;
      storagePath?: string;
      filename?: string;
      contentType?: string;
      sizeBytes?: number;
      title?: string;
      slug?: string;
      description?: string;
      usagePrompt?: string;
      attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
      isOneTime?: boolean;
    }
  ) {
    let storagePath = input.storagePath?.trim() || '';
    let originalFilename = input.filename?.trim() || '';
    let contentType = input.contentType;

    if (input.uploadToken) {
      const payload = verifyArtifactUploadToken(input.uploadToken);
      if (!payload) throw new Error('Upload session has expired or is invalid. Start the upload again.');
      if (payload.u !== userId) throw new Error('Upload session does not belong to this account');
      if (storagePath && storagePath !== payload.p) throw new Error('Upload storage path does not match upload session');
      storagePath = payload.p;
      originalFilename = originalFilename || payload.n;
      contentType = contentType || payload.m;
    }
    if (!storagePath) throw new Error('An upload session token or storagePath is required');
    this.assertStagingPath(userId, storagePath);
    if (!originalFilename) throw new Error('A filename is required to finalize the upload');

    this.assertScopeAllowsAttachment(input);
    const scope: ArtifactScope = {
      campaignId: input.campaignId || null,
      gongId: input.gongId || null,
      broadcastId: input.broadcastId || null,
    };

    await planGuardService.assertArtifactCapacity(userId, scope, input.sizeBytes || undefined);

    let raw: Buffer;
    try {
      raw = await blobService.readFile(storagePath);
    } catch {
      throw new Error('The uploaded file could not be read. Upload it again.');
    }
    if (!raw || raw.length === 0) {
      await blobService.deleteFile(storagePath).catch(() => undefined);
      throw new Error('The uploaded file is empty.');
    }

    const config = await planGuardService.assertArtifactCapacity(userId, scope, raw.length);
    const maxPlanBytes = config.maxArtifactSizeMb * 1024 * 1024;
    if (raw.length > maxPlanBytes) {
      await blobService.deleteFile(storagePath).catch(() => undefined);
      throw new Error(`Artifact file exceeds your ${config.displayName} maximum size of ${config.maxArtifactSizeMb}MB.`);
    }

    const wantsAttachment = input.attachmentMode === 'MIME_ATTACHMENT';
    let cleanName = '';
    let inspected: ReturnType<typeof inspectUploadBytes>;
    let payload: Buffer;
    let scan: Awaited<ReturnType<typeof scanUploadBytes>>;
    try {
      cleanName = this.validateUploadFilename(originalFilename);
      inspected = inspectUploadBytes(raw, cleanName);
      payload = stripImageMetadata(raw, inspected.mimeType);
      if (wantsAttachment) {
        if (!input.broadcastId && !input.gongId) {
          throw new Error('Attachments are only available for newsletters and Gong broadcasts. Campaigns send tracked links.');
        }
        if (inspected.kind === 'VIDEO') {
          throw new Error('Video files are link-only and cannot be attached to emails.');
        }
        if (payload.length > MAX_ARTIFACT_ATTACHMENT_BYTES) {
          throw new Error('Email attachments must be 5MB or smaller. Host larger files as a tracked link instead.');
        }
      }

      scan = await scanUploadBytes(payload, cleanName, inspected.mimeType);
      if (scan.status === 'INFECTED') {
        throw new Error('File failed malware scanning and was rejected.');
      }
    } catch (err) {
      await blobService.deleteFile(storagePath).catch(() => undefined);
      throw err;
    }

    const artifactType = inspected.kind === 'IMAGE' ? 'IMAGE' : inspected.kind === 'VIDEO' ? 'VIDEO' : 'DOCUMENT';
    const title = input.title?.trim() || cleanName.replace(/\.[^.]+$/, '') || cleanName;
    const slug = this.cleanSlug(input.slug || title);
    const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
    const finalPath = `artifacts/${safeUser}/${Date.now()}-${slug}.${inspected.extension}`;

    const blobUrl = await blobService.uploadFile(finalPath, payload);
    await blobService.deleteFile(storagePath).catch(() => undefined);

    try {
      return await prisma.artifact.create({
        data: {
          userId,
          campaignId: input.campaignId || null,
          gongId: input.gongId || null,
          broadcastId: input.broadcastId || null,
          title,
          slug,
          description: input.description?.trim() || null,
          usagePrompt: input.usagePrompt?.trim() || null,
          type: artifactType,
          attachmentMode: wantsAttachment ? 'MIME_ATTACHMENT' : 'LINK',
          isOneTime: Boolean(input.isOneTime),
          url: blobUrl,
          mimeType: inspected.mimeType,
          sizeBytes: payload.length,
          kind: 'FILE',
          storagePath: finalPath,
          mode: 'STATIC',
          scanStatus: scan.status,
          version: 1,
        },
      });
    } catch (err) {
      await blobService.deleteFile(finalPath).catch(() => undefined);
      throw err;
    }
  }

  async uploadFileArtifact(
    userId: string,
    file: Express.Multer.File,
    input: {
      title?: string;
      slug?: string;
      description?: string;
      usagePrompt?: string;
      attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
      isOneTime?: boolean;
      campaignId?: string | null;
      gongId?: string | null;
      broadcastId?: string | null;
    }
  ) {
    if (file.size > MAX_ARTIFACT_UPLOAD_BYTES) {
      throw new Error('Files must be 4MB or smaller through the inline endpoint. Use direct upload for larger files.');
    }
    await planGuardService.assertArtifactCapacity(
      userId,
      {
        campaignId: input.campaignId,
        gongId: input.gongId,
        broadcastId: input.broadcastId,
      },
      file.size
    );

    const cleanName = this.validateUploadFilename(file.originalname || 'file');
    const inspected = inspectUploadBytes(file.buffer, cleanName);
    const payload = stripImageMetadata(file.buffer, inspected.mimeType);
    const wantsAttachment = input.attachmentMode === 'MIME_ATTACHMENT';
    if (wantsAttachment) {
      if (!input.broadcastId && !input.gongId) {
        throw new Error('Attachments are only available for newsletters and Gong broadcasts. Campaigns send tracked links.');
      }
      if (inspected.kind === 'VIDEO') {
        throw new Error('Video files are link-only and cannot be attached to emails.');
      }
      if (payload.length > MAX_ARTIFACT_ATTACHMENT_BYTES) {
        throw new Error('Email attachments must be 5MB or smaller. Host larger files as a tracked link instead.');
      }
    }

    const scan = await scanUploadBytes(payload, cleanName, inspected.mimeType);
    if (scan.status === 'INFECTED') {
      throw new Error('File failed malware scanning and was rejected.');
    }

    const artifactType = inspected.kind === 'IMAGE' ? 'IMAGE' : inspected.kind === 'VIDEO' ? 'VIDEO' : 'DOCUMENT';
    const title = input.title?.trim() || cleanName.replace(/\.[^.]+$/, '');
    const slug = this.cleanSlug(input.slug || title);
    const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
    const safePath = `artifacts/${safeUser}/${Date.now()}-${slug}.${inspected.extension}`;

    const blobUrl = await blobService.uploadFile(safePath, payload);
    try {
      return await prisma.artifact.create({
        data: {
          userId,
          campaignId: input.campaignId || null,
          gongId: input.gongId || null,
          broadcastId: input.broadcastId || null,
          title,
          slug,
          description: input.description?.trim() || null,
          usagePrompt: input.usagePrompt?.trim() || null,
          type: artifactType,
          attachmentMode: wantsAttachment ? 'MIME_ATTACHMENT' : 'LINK',
          isOneTime: Boolean(input.isOneTime),
          url: blobUrl,
          mimeType: inspected.mimeType,
          sizeBytes: payload.length,
          kind: 'FILE',
          storagePath: safePath,
          mode: 'STATIC',
          scanStatus: scan.status,
          version: 1,
        },
      });
    } catch (err) {
      await blobService.deleteFile(safePath).catch(() => undefined);
      throw err;
    }
  }

  async deleteArtifact(userId: string, id: string) {
    const artifact = await prisma.artifact.findFirst({
      where: { id, userId },
      select: { id: true, storagePath: true, url: true, kind: true },
    });
    if (!artifact) return;

    const target = artifact.storagePath || (artifact.kind === 'FILE' ? artifact.url : null);
    if (target && typeof (blobService as any).deleteFile === 'function') {
      await blobService.deleteFile(target).catch(() => undefined);
    }
    await prisma.artifact.deleteMany({ where: { id, userId } });
  }

  async getArtifactMapForUser(userId: string): Promise<Record<string, ArtifactMapEntry>> {
    const rows = await prisma.artifact.findMany({
      where: { userId },
      select: { id: true, slug: true, url: true, type: true, title: true },
    });

    const map: Record<string, ArtifactMapEntry> = {};
    for (const row of rows) {
      map[row.slug.toLowerCase()] = { id: row.id, url: row.url, type: row.type, title: row.title };
    }
    return map;
  }

  async resolveMimeAttachmentsForScope(
    userId: string,
    scope: { broadcastId?: string | null; gongId?: string | null }
  ): Promise<EspAttachment[]> {
    const orFilters: any[] = [];
    if (scope.broadcastId) orFilters.push({ broadcastId: scope.broadcastId });
    if (scope.gongId) orFilters.push({ gongId: scope.gongId });
    if (orFilters.length === 0) return [];

    const rows = await prisma.artifact.findMany({
      where: {
        userId,
        attachmentMode: 'MIME_ATTACHMENT',
        OR: orFilters,
      },
    });

    return rows
      .filter(
        (r) =>
          (r.sizeBytes || 0) <= MAX_ARTIFACT_ATTACHMENT_BYTES &&
          r.mimeType !== 'video/mp4' &&
          r.scanStatus === 'CLEAN'
      )
      .map((r) => {
        const extMatch = r.url.split('?')[0].match(/\.([a-z0-9]+)$/i);
        const ext = extMatch ? `.${extMatch[1]}` : '';
        const filename = r.title.includes('.') ? r.title : `${r.slug}${ext}`;
        return {
          filename,
          url: r.url,
          contentType: r.mimeType || undefined,
        };
      });
  }

  private normalizeAdaptiveDefaults(raw: unknown): Record<string, string> | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Template defaults must be a JSON object of variable names to fallback values.');
    }
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length > 50) throw new Error('Template defaults can contain at most 50 entries.');
    const out: Record<string, string> = {};
    for (const [rawKey, rawValue] of entries) {
      const key = String(rawKey).trim();
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) {
        throw new Error(`Invalid default variable name: ${key || '(empty)'}`);
      }
      if (rawValue === null || rawValue === undefined) continue;
      if (typeof rawValue === 'object') {
        throw new Error(`Default value for ${key} must be text, a number or a boolean.`);
      }
      out[key] = String(rawValue).slice(0, 1000);
    }
    return Object.keys(out).length ? out : null;
  }

  private normalizeAdaptiveUrlInput(raw: unknown): Promise<string> {
    const value = String(raw ?? '').trim();
    if (!value) return Promise.resolve('');
    return assertSafePublicUrl(value).then((url) => url.toString());
  }

  async createAdaptiveArtifact(
    userId: string,
    input: {
      title: string;
      slug?: string;
      description?: string;
      usagePrompt?: string;
      templateBody: string;
      format?: string;
      defaults?: Record<string, unknown> | null;
      url?: string | null;
      isOneTime?: boolean;
      campaignId?: string | null;
      gongId?: string | null;
      broadcastId?: string | null;
    }
  ) {
    const title = String(input.title ?? '').trim();
    if (!title) throw new Error('Title is required');
    if (title.length > 200) throw new Error('Title must be 200 characters or fewer.');
    const format = normalizeAdaptiveFormat(input.format);
    const templateBody = validateAdaptiveTemplate(input.templateBody, format);
    const defaults = this.normalizeAdaptiveDefaults(input.defaults);
    const url = await this.normalizeAdaptiveUrlInput(input.url);

    await planGuardService.assertArtifactCapacity(userId, {
      campaignId: input.campaignId,
      gongId: input.gongId,
      broadcastId: input.broadcastId,
    });

    return prisma.artifact.create({
      data: {
        userId,
        campaignId: input.campaignId || null,
        gongId: input.gongId || null,
        broadcastId: input.broadcastId || null,
        title,
        slug: this.cleanSlug(input.slug || title),
        description: input.description?.trim() || null,
        usagePrompt: input.usagePrompt?.trim() || null,
        type: 'DOCUMENT',
        attachmentMode: 'LINK',
        isOneTime: Boolean(input.isOneTime),
        url,
        kind: 'TEMPLATE',
        mode: 'ADAPTIVE',
        templateBody,
        ...(defaults ? { defaults: defaults as any } : {}),
        format,
        scanStatus: 'CLEAN',
        version: 1,
      },
    });
  }

  async updateAdaptiveArtifact(
    userId: string,
    artifactId: string,
    input: {
      title?: string;
      slug?: string;
      description?: string | null;
      usagePrompt?: string | null;
      templateBody?: string;
      format?: string;
      defaults?: Record<string, unknown> | null;
      url?: string | null;
      isOneTime?: boolean;
    }
  ) {
    const existing = await prisma.artifact.findFirst({
      where: { id: artifactId, userId },
      select: {
        id: true,
        mode: true,
        title: true,
        slug: true,
        description: true,
        usagePrompt: true,
        templateBody: true,
        format: true,
        defaults: true,
        url: true,
        isOneTime: true,
        version: true,
      },
    });
    if (!existing) throw new Error('Artifact not found');
    if (existing.mode !== 'ADAPTIVE') {
      throw new Error('Only adaptive reader artifacts can be edited. Replace static links or upload a new file instead.');
    }

    const nextFormat = input.format !== undefined ? normalizeAdaptiveFormat(input.format) : normalizeAdaptiveFormat(existing.format);
    const nextTemplateRaw = input.templateBody !== undefined ? input.templateBody : existing.templateBody;
    if (!nextTemplateRaw) throw new Error('Template content is required.');
    const templateBody = validateAdaptiveTemplate(nextTemplateRaw, nextFormat);
    const nextDefaults =
      input.defaults !== undefined
        ? this.normalizeAdaptiveDefaults(input.defaults)
        : existing.defaults && typeof existing.defaults === 'object' && !Array.isArray(existing.defaults)
        ? (existing.defaults as Record<string, unknown>)
        : null;
    const nextUrl = input.url !== undefined ? await this.normalizeAdaptiveUrlInput(input.url) : existing.url;
    const title = input.title !== undefined ? String(input.title).trim() : existing.title;
    if (!title) throw new Error('Title is required');
    if (title.length > 200) throw new Error('Title must be 200 characters or fewer.');

    return prisma.artifact.update({
      where: { id: existing.id },
      data: {
        title,
        slug: input.slug !== undefined ? this.cleanSlug(input.slug || title) : existing.slug,
        description: input.description !== undefined ? input.description?.trim() || null : existing.description,
        usagePrompt: input.usagePrompt !== undefined ? input.usagePrompt?.trim() || null : existing.usagePrompt,
        templateBody,
        format: nextFormat,
        ...(input.defaults !== undefined ? { defaults: nextDefaults ? (nextDefaults as any) : Prisma.DbNull } : {}),
        url: nextUrl,
        ...(input.isOneTime !== undefined ? { isOneTime: Boolean(input.isOneTime) } : {}),
        version: { increment: 1 },
      },
    });
  }

  private adaptiveCacheKey(
    artifact: { id: string; version: number; templateBody: string | null; format?: string | null; defaults?: unknown },
    values: Record<string, string>,
    format: AdaptiveFormat
  ): string {
    const sortedValues = Object.keys(values)
      .sort()
      .map((key) => [key, values[key]]);
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          artifactId: artifact.id,
          version: artifact.version,
          format,
          templateBody: artifact.templateBody || '',
          defaults: artifact.defaults || null,
          values: sortedValues,
        })
      )
      .digest('hex');
  }

  private renderAdaptiveTemplateFor(
    artifact: { id: string; version: number; templateBody: string | null; format?: string | null; defaults?: unknown },
    lead: any,
    recipient?: any,
    allowCache = true
  ): Omit<AdaptiveRenderResult, 'cached'> & { cacheable: boolean } {
    if (!artifact.templateBody) throw new Error('This adaptive artifact has no template content.');
    const format = normalizeAdaptiveFormat(artifact.format);
    const defaults =
      artifact.defaults && typeof artifact.defaults === 'object' && !Array.isArray(artifact.defaults)
        ? (artifact.defaults as Record<string, unknown>)
        : null;
    const template = validateAdaptiveTemplate(artifact.templateBody, format);
    const rendered = personalisationService.renderTemplate(lead || {}, template, {
      format,
      defaults,
      recipient,
    });
    const contentText = rendered.content;
    let contentHtml = contentText;
    if (format === 'MARKDOWN') {
      contentHtml = renderMarkdownToHtml(contentText);
    } else if (!contentHtml.trim()) {
      contentHtml = `<p>${escapeHtml(contentText)}</p>`;
    }
    assertSafeRenderedHtml(contentHtml);
    const renderedHash = crypto
      .createHash('sha256')
      .update(`${artifact.id}:${artifact.version}:${format}:${contentHtml}`)
      .digest('hex');

    if (allowCache) {
      const key = this.adaptiveCacheKey(artifact, rendered.values, format);
      adaptiveRenderCache.delete(key);
      adaptiveRenderCache.set(key, {
        contentHtml,
        contentText,
        values: rendered.values,
        unresolved: rendered.unresolved,
        renderedHash,
        format,
      });
      if (adaptiveRenderCache.size > ADAPTIVE_RENDER_CACHE_MAX) {
        const oldest = adaptiveRenderCache.keys().next().value;
        if (oldest) adaptiveRenderCache.delete(oldest);
      }
    }

    return {
      contentHtml,
      contentText,
      values: rendered.values,
      unresolved: rendered.unresolved,
      renderedHash,
      format,
      version: artifact.version || 1,
      cacheable: allowCache,
    };
  }

  async renderAdaptiveArtifact(
    artifact: {
      id: string;
      userId?: string;
      version: number;
      templateBody: string | null;
      format?: string | null;
      defaults?: unknown;
      leadId?: string | null;
      recipientId?: string | null;
    },
    opts?: { leadId?: string | null; recipientId?: string | null }
  ): Promise<AdaptiveRenderResult> {
    if (!artifact.templateBody) throw new Error('This adaptive artifact has no template content.');
    const format = normalizeAdaptiveFormat(artifact.format);
    const leadId = opts?.leadId ?? artifact.leadId ?? null;
    const recipientId = opts?.recipientId ?? artifact.recipientId ?? null;
    const [lead, recipient] = await Promise.all([
      leadId ? prisma.lead.findUnique({ where: { id: leadId } }).catch(() => null) : Promise.resolve(null),
      recipientId
        ? prisma.newsletterRecipient.findUnique({ where: { id: recipientId } }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const previewKey = this.adaptiveCacheKey(artifact, {}, format);
    const snapshot = this.renderAdaptiveTemplateFor(artifact, lead, recipient, false);
    // Recompute the key from the values that actually rendered so identical recipient contexts reuse cached HTML.
    const cacheKey = this.adaptiveCacheKey(artifact, snapshot.values, format);
    const cached = adaptiveRenderCache.get(cacheKey);
    if (cached && cached.renderedHash === snapshot.renderedHash) {
      adaptiveRenderCache.delete(cacheKey);
      adaptiveRenderCache.set(cacheKey, cached);
      return { ...cached, version: snapshot.version, cached: true };
    }
    adaptiveRenderCache.delete(previewKey);
    adaptiveRenderCache.set(cacheKey, {
      contentHtml: snapshot.contentHtml,
      contentText: snapshot.contentText,
      values: snapshot.values,
      unresolved: snapshot.unresolved,
      renderedHash: snapshot.renderedHash,
      format: snapshot.format,
    });
    if (adaptiveRenderCache.size > ADAPTIVE_RENDER_CACHE_MAX) {
      const oldest = adaptiveRenderCache.keys().next().value;
      if (oldest) adaptiveRenderCache.delete(oldest);
    }
    return { ...snapshot, cached: false };
  }

  async previewAdaptiveArtifact(
    userId: string,
    artifactId: string,
    sample?: Record<string, any> | null
  ): Promise<Omit<AdaptiveRenderResult, 'cached'>> {
    const artifact = await prisma.artifact.findFirst({
      where: { id: artifactId, userId },
      select: {
        id: true,
        mode: true,
        version: true,
        templateBody: true,
        format: true,
        defaults: true,
      },
    });
    if (!artifact) throw new Error('Artifact not found');
    if (artifact.mode !== 'ADAPTIVE' || !artifact.templateBody) {
      throw new Error('Only adaptive reader artifacts can be previewed.');
    }
    const input = sample && typeof sample === 'object' && !Array.isArray(sample) ? sample : {};
    const customAttributes: Record<string, any> = {
      ...(input.customAttributes && typeof input.customAttributes === 'object' ? input.customAttributes : {}),
    };
    if (input.niche !== undefined) customAttributes.niche = input.niche;
    if (input.industry !== undefined) customAttributes.industry = input.industry;
    if (input.company !== undefined) customAttributes.company = input.company;
    const signalData: Record<string, any> = {
      ...(input.signalData && typeof input.signalData === 'object' ? input.signalData : {}),
    };
    if (input.niche !== undefined) signalData.niche = input.niche;
    if (input.industry !== undefined) signalData.industry = input.industry;
    const enrichedData: Record<string, any> = {
      ...(input.enrichedData && typeof input.enrichedData === 'object' ? input.enrichedData : {}),
    };
    if (input.industry !== undefined) enrichedData.industry = input.industry;
    const pseudoLead = {
      id: 'preview',
      email: input.email || 'preview@example.com',
      name: input.name || input.fullName || '',
      firstName: input.firstName || undefined,
      company: input.company || undefined,
      position: input.position || input.role || undefined,
      timezone: input.timezone || undefined,
      customAttributes,
      signalData,
      enrichedData,
    };
    const result = this.renderAdaptiveTemplateFor(
      artifact,
      pseudoLead,
      input.recipient && typeof input.recipient === 'object' ? input.recipient : undefined,
      false
    );
    return {
      contentHtml: result.contentHtml,
      contentText: result.contentText,
      values: result.values,
      unresolved: result.unresolved,
      renderedHash: result.renderedHash,
      format: result.format,
      version: result.version,
    };
  }

  async buildArtifactsPromptContext(
    userId: string,
    scope?: { campaignId?: string | null; gongId?: string | null; broadcastId?: string | null }
  ): Promise<string | null> {
    const rows = await prisma.artifact.findMany({
      where: {
        userId,
        ...(scope?.campaignId
          ? { OR: [{ campaignId: scope.campaignId }, { campaignId: null, gongId: null, broadcastId: null }] }
          : scope?.gongId
          ? { OR: [{ gongId: scope.gongId }, { campaignId: null, gongId: null, broadcastId: null }] }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    if (rows.length === 0) return null;

    const lines = [
      'AVAILABLE ARTIFACTS (Insert exact token {{artifact:slug}} when relevant to the recipient):',
      ...rows.map((r) => {
        const desc = r.description ? ` — ${r.description}` : '';
        const rule = r.usagePrompt ? ` | When to use: ${r.usagePrompt}` : '';
        return `- {{artifact:${r.slug}}} [${r.type}] "${r.title}"${desc}${rule}`;
      }),
    ];

    return lines.join('\n');
  }
}

export const artifactService = new ArtifactService();
