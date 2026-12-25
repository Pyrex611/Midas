import crypto from 'crypto';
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
  } | null> {
    const payload = verifyArtifactToken(token);
    if (!payload) return null;
    const artifact = await prisma.artifact.findFirst({
      where: { id: payload.a },
      select: {
        id: true,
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
      },
    });
    if (!artifact) return null;
    try {
      const parsed = new URL(artifact.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return {
        artifactId: artifact.id,
        url: parsed.toString(),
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
      };
    } catch {
      return null;
    }
  }

  async recordEvent(input: {
    artifactId: string;
    type: 'CLICK' | 'VIEW' | 'DOWNLOAD';
    leadId?: string | null;
    recipientId?: string | null;
    ipHash?: string | null;
    userAgent?: string | null;
  }) {
    await prisma.artifactEvent.create({
      data: {
        artifactId: input.artifactId,
        type: input.type,
        leadId: input.leadId || null,
        recipientId: input.recipientId || null,
        ipHash: input.ipHash || null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 300) : null,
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
