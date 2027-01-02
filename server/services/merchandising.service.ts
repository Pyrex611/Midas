import prisma from '../lib/prisma';
import { safePublicFetch } from '../lib/ssrfGuard';
import { transactionalService } from './transactional.service';

const MAX_CATALOG_ITEMS = 2000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;

export class MerchandisingError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_MAPPING = {
  externalId: 'id',
  name: 'name',
  description: 'description',
  category: 'category',
  price: 'price',
  currency: 'currency',
  imageUrl: 'image',
  deepLink: 'link',
  available: 'isAvailable',
  tags: 'tags',
};

function readPath(source: any, path?: string): unknown {
  if (!path) return undefined;
  let current: any = source;
  for (const part of String(path).split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

function absoluteUrl(raw: unknown, baseUrl: string): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  try {
    const resolved = new URL(value, baseUrl);
    return resolved.protocol === 'https:' || resolved.protocol === 'http:' ? resolved.toString() : null;
  } catch {
    return null;
  }
}

function normalizeTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return Array.from(new Set(raw.map((t) => String(t).trim()).filter(Boolean))).slice(0, 30);
  if (typeof raw === 'string') return Array.from(new Set(raw.split(',').map((t) => t.trim()).filter(Boolean))).slice(0, 30);
  return [];
}

export interface CatalogHeadlineResult {
  sourceId: string;
  sourceName: string;
  itemCount: number;
  mediaAssetCount: number;
}

export class MerchandisingService {
  private async context(userId: string, userEmail?: string) {
    const ctx = await transactionalService.resolveContext(userId, { userEmail });
    return ctx;
  }

  private assertManageRole(role: string) {
    if (!['OWNER', 'ADMIN', 'DEVELOPER'].includes(role)) {
      throw new MerchandisingError(403, 'insufficient_role', `Workspace role ${role} cannot manage catalog sources`);
    }
  }

  private serializeSource(source: any) {
    return {
      id: source.id,
      name: source.name,
      type: source.type,
      url: source.url || null,
      currency: source.currency,
      fieldMapping: source.fieldMappingJson || null,
      isActive: source.isActive,
      lastSyncedAt: source.lastSyncedAt || null,
      lastSyncError: source.lastSyncError || null,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
    };
  }

  private serializeItem(item: any) {
    return {
      id: item.id,
      sourceId: item.sourceId,
      externalId: item.externalId,
      name: item.name,
      description: item.description || null,
      category: item.category || null,
      price: item.price ?? null,
      currency: item.currency,
      imageUrl: item.imageUrl || null,
      deepLink: item.deepLink || null,
      isAvailable: item.isAvailable,
      tags: item.tags || [],
      updatedAt: item.updatedAt,
    };
  }

  async createSource(userId: string, input: any, opts: { userEmail?: string } = {}) {
    const ctx = await this.context(userId, opts.userEmail);
    this.assertManageRole(ctx.role);
    const name = String(input?.name || '').trim().slice(0, 120);
    if (!name) throw new MerchandisingError(422, 'validation_failed', 'name is required');
    const type = String(input?.type || 'json_url').trim().toLowerCase();
    if (!['json_url', 'api', 'manual'].includes(type)) throw new MerchandisingError(422, 'validation_failed', 'type must be json_url, api or manual');
    let url: string | null = null;
    if (type !== 'manual') {
      const rawUrl = String(input?.url || '').trim();
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('scheme');
        url = parsed.toString();
      } catch {
        throw new MerchandisingError(422, 'validation_failed', 'url must be a valid http(s) URL');
      }
    }
    const currency = String(input?.currency || 'USD').trim().toUpperCase().slice(0, 3) || 'USD';
    if (!/^[A-Z]{3}$/.test(currency)) throw new MerchandisingError(422, 'validation_failed', 'currency must be a 3-letter ISO code');
    const mapping = input?.fieldMapping && typeof input.fieldMapping === 'object' && !Array.isArray(input.fieldMapping) ? input.fieldMapping : {};
    const created = await prisma.catalogSource.create({
      data: {
        workspaceId: ctx.workspaceId,
        projectId: ctx.project.id,
        name,
        type,
        url,
        currency,
        fieldMappingJson: mapping as any,
        isActive: true,
      },
    });
    return this.serializeSource(created);
  }

  async listSources(userId: string, opts: { userEmail?: string } = {}) {
    const ctx = await this.context(userId, opts.userEmail);
    const sources = await prisma.catalogSource.findMany({ where: { workspaceId: ctx.workspaceId }, orderBy: { createdAt: 'desc' } });
    return sources.map((s) => this.serializeSource(s));
  }

  async syncSource(userId: string, sourceId: string, opts: { userEmail?: string } = {}): Promise<{ source: any; synced: number; mediaCreated: number }> {
    const ctx = await this.context(userId, opts.userEmail);
    this.assertManageRole(ctx.role);
    const source = await prisma.catalogSource.findFirst({ where: { id: String(sourceId || ''), workspaceId: ctx.workspaceId } });
    if (!source) throw new MerchandisingError(404, 'source_not_found', 'Catalog source not found');
    if (!source.url) throw new MerchandisingError(422, 'validation_failed', 'Catalog source has no URL to sync');
    try {
      const res = await safePublicFetch(source.url, {
        timeoutMs: 12_000,
        allowRedirects: true,
        maxRedirects: 2,
        maxBytes: MAX_CATALOG_BYTES,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`Catalog URL returned HTTP ${res.status}`);
      const data = await res.json<any>();
      const rawItems: any[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.menu)
            ? data.menu
            : Array.isArray(data?.products)
              ? data.products
              : Array.isArray(data?.data)
                ? data.data
                : [];
      if (rawItems.length > MAX_CATALOG_ITEMS) throw new Error(`Catalog has more than ${MAX_CATALOG_ITEMS} items`);
      const mapping = { ...DEFAULT_MAPPING, ...((source.fieldMappingJson as any) || {}) };
      const prepared: Array<{ externalId: string; name: string; description: string | null; category: string | null; price: number | null; currency: string; imageUrl: string | null; deepLink: string | null; isAvailable: boolean; tags: string[]; metadataJson: any }> = [];
      const imageAlt = new Map<string, string>();
      for (const raw of rawItems) {
        if (!raw || typeof raw !== 'object') continue;
        const externalId = String(readPath(raw, mapping.externalId) ?? '').trim();
        const name = String(readPath(raw, mapping.name) ?? '').trim();
        if (!externalId || !name) continue;
        const rawPrice = readPath(raw, mapping.price);
        const priceNum = rawPrice === undefined || rawPrice === null || rawPrice === '' ? null : Number(rawPrice);
        const rawAvailable = readPath(raw, mapping.available);
        const isAvailable =
          rawAvailable === undefined || rawAvailable === null
            ? raw.isActive === undefined ? true : Boolean(raw.isActive)
            : typeof rawAvailable === 'string' ? !['false', '0', 'no', 'unavailable'].includes(rawAvailable.toLowerCase()) : Boolean(rawAvailable);
        const imageUrl = absoluteUrl(readPath(raw, mapping.imageUrl), source.url);
        if (imageUrl && !imageAlt.has(imageUrl)) imageAlt.set(imageUrl, name);
        const deepLinkRaw = readPath(raw, mapping.deepLink) ?? raw.deepLink ?? raw.link ?? raw.url;
        const deepLink = deepLinkRaw ? absoluteUrl(deepLinkRaw, source.url) ?? String(deepLinkRaw).slice(0, 2048) : null;
        const currencyRaw = readPath(raw, mapping.currency);
        const currency = typeof currencyRaw === 'string' && /^[A-Za-z]{3}$/.test(currencyRaw.trim()) ? currencyRaw.trim().toUpperCase() : source.currency;
        prepared.push({
          externalId: externalId.slice(0, 200),
          name: name.slice(0, 300),
          description: readPath(raw, mapping.description) ? String(readPath(raw, mapping.description)).slice(0, 4000) : null,
          category: readPath(raw, mapping.category) ? String(readPath(raw, mapping.category)).slice(0, 120) : null,
          price: priceNum !== null && Number.isFinite(priceNum) ? priceNum : null,
          currency,
          imageUrl,
          deepLink,
          isAvailable,
          tags: normalizeTags(readPath(raw, mapping.tags)),
          metadataJson: raw,
        });
      }

      let synced = 0;
      for (const item of prepared) {
        await prisma.catalogItem.upsert({
          where: { sourceId_externalId: { sourceId: source.id, externalId: item.externalId } },
          update: { ...item, workspaceId: ctx.workspaceId },
          create: { ...item, sourceId: source.id, workspaceId: ctx.workspaceId },
        });
        synced++;
      }

      let mediaCreated = 0;
      const imageUrls = Array.from(imageAlt.keys());
      if (imageUrls.length > 0) {
        const existing = await prisma.mediaAsset.findMany({ where: { workspaceId: ctx.workspaceId, url: { in: imageUrls } }, select: { url: true } });
        const existingUrls = new Set(existing.map((m: any) => String(m.url)));
        for (const url of imageUrls) {
          if (existingUrls.has(url)) continue;
          await prisma.mediaAsset.create({
            data: {
              workspaceId: ctx.workspaceId,
              projectId: ctx.project.id,
              url,
              kind: 'IMAGE',
              altText: imageAlt.get(url) || null,
              tags: [],
              provenance: 'catalog_photo',
              metadataJson: { sourceId: source.id } as any,
            },
          });
          mediaCreated++;
        }
      }

      const updated = await prisma.catalogSource.update({
        where: { id: source.id },
        data: { lastSyncedAt: new Date(), lastSyncError: null },
      });
      return { source: this.serializeSource(updated), synced, mediaCreated };
    } catch (err: any) {
      const message = String(err?.message || 'Catalog sync failed').slice(0, 500);
      await prisma.catalogSource.update({ where: { id: source.id }, data: { lastSyncError: message } }).catch(() => {});
      throw new MerchandisingError(502, 'catalog_sync_failed', message);
    }
  }

  async listItems(userId: string, filters: { sourceId?: string; q?: string; category?: string; available?: boolean } = {}, opts: { userEmail?: string } = {}) {
    const ctx = await this.context(userId, opts.userEmail);
    const where: any = { workspaceId: ctx.workspaceId };
    if (filters.sourceId) where.sourceId = String(filters.sourceId);
    if (filters.category) where.category = String(filters.category);
    if (filters.available !== undefined) where.isAvailable = Boolean(filters.available);
    if (filters.q) where.name = { contains: String(filters.q), mode: 'insensitive' };
    const items = await prisma.catalogItem.findMany({ where, orderBy: [{ category: 'asc' }, { name: 'asc' }], take: 500 });
    return items.map((i) => this.serializeItem(i));
  }

  async listMediaAssets(userId: string, opts: { userEmail?: string } = {}) {
    const ctx = await this.context(userId, opts.userEmail);
    const assets = await prisma.mediaAsset.findMany({ where: { workspaceId: ctx.workspaceId }, orderBy: { createdAt: 'desc' }, take: 500 });
    return assets.map((a) => ({
      id: a.id,
      url: a.url,
      kind: a.kind,
      altText: a.altText || null,
      tags: a.tags || [],
      provenance: a.provenance,
      createdAt: a.createdAt,
    }));
  }
}

export const merchandisingService = new MerchandisingService();
