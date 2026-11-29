import { Request } from 'express';
import { env } from '../config/env';

export function getEffectiveHost(req?: Request): string {
  if (!req) return '';
  const raw = req.get('x-forwarded-host') || req.get('host') || '';
  return raw.split(',')[0].trim().toLowerCase();
}

export function isVercelOriginHost(req?: Request): boolean {
  const host = getEffectiveHost(req);
  if (!host) return false;
  const hostWithoutPort = host.split(':')[0];
  return hostWithoutPort.endsWith('.vercel.app');
}

export function getDashboardBasePath(): string {
  const raw = (env.DASHBOARD_BASE_PATH || '').trim();
  if (!raw || raw === '/') return '';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.replace(/\/+$/, '');
}

export function getInfraOrigin(): string {
  return (
    env.INFRA_BASE_URL ||
    env.APP_URL ||
    process.env.APP_BASE_URL ||
    'https://midas-aem.vercel.app'
  ).replace(/\/+$/, '');
}

export function getPublicOrigin(req?: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/+$/, '');
  if (req) {
    const host = getEffectiveHost(req);
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    if (host) return `${proto}://${host}`;
  }
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, '');
  return 'https://midas-aem.vercel.app';
}

export function buildDashboardUrl(subPath: string, req?: Request): string {
  const origin = getPublicOrigin(req);
  const dashBase = getDashboardBasePath();
  const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${origin}${dashBase}${cleanSub}`;
}