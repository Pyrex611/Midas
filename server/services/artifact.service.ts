import prisma from '../lib/prisma';
import { blobService } from './blob.service';
import { planGuardService } from './billing/planGuard.service';
import { assertSafePublicUrl } from '../lib/ssrfGuard';
import { EspAttachment } from './esp/types';
import { inspectUploadBytes, stripImageMetadata, cleanUploadFilename } from './fileSafety.service';
import { buildSmartLink, createArtifactToken, resolvePublicBaseUrl, verifyArtifactToken } from '../lib/artifactLinks';

// shortcut: inline upload cap under Vercel's 4.5MB request-body limit; move to direct-to-blob signed uploads to honor the 10/50/100MB plan ladder.
export const MAX_ARTIFACT_UPLOAD_BYTES = 4 * 1024 * 1024;

export interface ArtifactMapEntry {
  id?: string;
  url: string;
  type: string;
  title: string;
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
  async resolveSmartLink(token: string): Promise<{ artifactId: string; url: string; leadId?: string; recipientId?: string } | null> {
    const payload = verifyArtifactToken(token);
    if (!payload) return null;
    const artifact = await prisma.artifact.findFirst({ where: { id: payload.a }, select: { id: true, url: true } });
    if (!artifact) return null;
    try {
      const parsed = new URL(artifact.url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return { artifactId: artifact.id, url: parsed.toString(), leadId: payload.l, recipientId: payload.r };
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

  async listArtifacts(
    userId: string,
    filters?: { campaignId?: string; gongId?: string; broadcastId?: string }
  ) {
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
      throw new Error('Files must be 4MB or smaller. Host larger files externally and add them as a tracked link artifact.');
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

    const inspected = inspectUploadBytes(file.buffer, file.originalname);
    const payload = stripImageMetadata(file.buffer, inspected.mimeType);
    const wantsAttachment = input.attachmentMode === 'MIME_ATTACHMENT';
    if (wantsAttachment) {
      if (!input.broadcastId && !input.gongId) {
        throw new Error('Attachments are only available for newsletters and Gong broadcasts. Campaigns send tracked links.');
      }
      if (inspected.kind === 'VIDEO') {
        throw new Error('Video files are link-only and cannot be attached to emails.');
      }
      if (payload.length > MAX_ARTIFACT_UPLOAD_BYTES) {
        throw new Error('Email attachments must be 4MB or smaller. Host larger files as a tracked link instead.');
      }
    }

    const artifactType = inspected.kind === 'IMAGE' ? 'IMAGE' : inspected.kind === 'VIDEO' ? 'VIDEO' : 'DOCUMENT';
    const cleanName = cleanUploadFilename(file.originalname);
    const title = input.title?.trim() || cleanName.replace(/\.[^.]+$/, '');
    const slug = this.cleanSlug(input.slug || title);
    const safePath = `artifacts/${userId}/${Date.now()}-${slug}.${inspected.extension}`;

    const blobUrl = await blobService.uploadFile(safePath, payload);
    const attachmentMode = wantsAttachment ? 'MIME_ATTACHMENT' : 'LINK';

    return prisma.artifact.create({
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
        attachmentMode,
        isOneTime: Boolean(input.isOneTime),
        url: blobUrl,
        mimeType: inspected.mimeType,
        sizeBytes: payload.length,
        kind: 'FILE',
        storagePath: safePath,
        mode: 'STATIC',
        scanStatus: 'CLEAN',
        version: 1,
      },
    });
  }

  async deleteArtifact(userId: string, id: string) {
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
      .filter((r) => (r.sizeBytes || 0) <= MAX_ARTIFACT_UPLOAD_BYTES && r.mimeType !== 'video/mp4' && r.scanStatus === 'CLEAN')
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