import { Request } from 'express';
import prisma from './prisma';
import { env } from '../config/env';

export function resolveBaseUrl(req: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return host ? `${proto}://${host}` : 'https://midas.pyrexxai.com';
}

export async function resolveHostedGong(handleOrId: string, gongSlug?: string) {
  if (gongSlug) {
    const ownerSettings = await prisma.userSettings.findUnique({
      where: { publicHandle: handleOrId.toLowerCase() },
      include: { user: { select: { name: true } } },
    });
    if (!ownerSettings) return null;
    const gong = await prisma.gong.findFirst({
      where: { userId: ownerSettings.userId, slug: gongSlug.toLowerCase(), archiveEnabled: true },
    });
    if (!gong) return null;
    return { gong, ownerSettings, canonicalPath: `/g/${ownerSettings.publicHandle}/${gong.slug}` };
  }

  const byId = await prisma.gong.findFirst({
    where: { id: handleOrId, archiveEnabled: true },
  });
  if (byId) {
    const ownerSettings = await prisma.userSettings.findUnique({ where: { userId: byId.userId }, include: { user: { select: { name: true } } } });
    const canonicalPath = ownerSettings?.publicHandle
      ? `/g/${ownerSettings.publicHandle}/${byId.slug}`
      : `/g/${byId.id}`;
    return { gong: byId, ownerSettings, canonicalPath };
  }

  const bySlug = await prisma.gong.findMany({
    where: { slug: handleOrId.toLowerCase(), archiveEnabled: true },
    take: 2,
  });
  if (bySlug.length === 1) {
    const gong = bySlug[0];
    const ownerSettings = await prisma.userSettings.findUnique({ where: { userId: gong.userId }, include: { user: { select: { name: true } } } });
    const canonicalPath = ownerSettings?.publicHandle
      ? `/g/${ownerSettings.publicHandle}/${gong.slug}`
      : `/g/${gong.id}`;
    return { gong, ownerSettings, canonicalPath };
  }

  return null;
}

export function cleanPublicIssueBody(body: unknown, brandName: string): string {
  return String(body || '')
    .replace(/\{\{firstName\|([^}]+)\}\}/gi, 'there')
    .replace(/\{\{firstName\}\}/gi, 'there')
    .replace(/\{\{name\|([^}]+)\}\}/gi, 'there')
    .replace(/\{\{name\}\}/gi, 'there')
    .replace(/\{\{company\|([^}]+)\}\}/gi, 'your team')
    .replace(/\{\{company\}\}/gi, 'your team')
    .replace(/\{\{senderName\}\}/gi, brandName)
    .replace(/\{([^{}]+?\|[^{}]+?)\}/g, (_, choices) => choices.split('|')[0] || '');
}
