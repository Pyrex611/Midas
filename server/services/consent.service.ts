import crypto from 'crypto';
import { Request } from 'express';
import prisma from '../lib/prisma';

export const DEFAULT_CONSENT_TEXT =
  'By subscribing, you agree to receive email updates. You can unsubscribe at any time.';

const MAX_FIELD_KEYS = 40;
const MAX_FIELD_STRING = 500;
const MAX_FIELD_ARRAY = 20;
const RESERVED_FIELD_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '_hp',
  'captureSessionToken',
  'campaignId',
  'consentText',
]);

export function resolveConsentText(gong?: { consentText?: string | null; name?: string | null } | null): string {
  const custom = typeof gong?.consentText === 'string' ? gong.consentText.trim() : '';
  if (custom) return custom.slice(0, 4000);
  const name = typeof gong?.name === 'string' ? gong.name.trim() : '';
  return name ? `By subscribing, you agree to receive emails from ${name}. You can unsubscribe at any time.` : DEFAULT_CONSENT_TEXT;
}

export function hashIp(ip?: string | null): string | null {
  const raw = typeof ip === 'string' ? ip.trim() : '';
  if (!raw) return null;
  const secret = process.env.CONSENT_IP_HASH_SECRET || process.env.ENCRYPTION_KEY || '';
  if (secret) return crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function extractRequestIp(req: Pick<Request, 'headers' | 'socket'>): string | null {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim();
  const forwarded = req.headers['x-forwarded-for'];
  const forwardedValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof forwardedValue === 'string' && forwardedValue.split(',')[0]?.trim()) {
    return forwardedValue.split(',')[0].trim();
  }
  const remote = req.socket?.remoteAddress;
  return typeof remote === 'string' && remote.trim() ? remote.trim() : null;
}

export function extractRequestUserAgent(req: Pick<Request, 'headers'>): string | null {
  const ua = req.headers['user-agent'];
  const value = Array.isArray(ua) ? ua[0] : ua;
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 500) : null;
}

export function extractPhone(payload: Record<string, any> | null | undefined): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidates = [
    payload.phone,
    payload.phoneNumber,
    payload.phone_number,
    payload.formFields?.phone,
    payload.metadata?.phone,
    payload.partialData?.phone,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().slice(0, 60);
  }
  return null;
}

function sanitizeValue(value: any, depth: number): any {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') return value.trim().slice(0, MAX_FIELD_STRING);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 2) return undefined;
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_FIELD_ARRAY)
      .map((item) => sanitizeValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    return sanitizeObject(value, depth + 1);
  }
  return undefined;
}

function sanitizeObject(source: Record<string, any>, depth: number): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(source)) {
    if (Object.keys(out).length >= MAX_FIELD_KEYS) break;
    if (!key || RESERVED_FIELD_KEYS.has(key)) continue;
    const clean = sanitizeValue(value, depth);
    if (clean === undefined || (typeof clean === 'string' && !clean)) continue;
    out[key.slice(0, 80)] = clean;
  }
  return out;
}

export function buildConsentFormFields(payload: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!payload || typeof payload !== 'object') return null;
  const merged: Record<string, any> = {};
  const merge = (candidate: any) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
    Object.assign(merged, sanitizeObject(candidate, 0));
  };

  merge(payload.formFields);
  merge(payload.metadata);
  merge(payload.partialData);
  for (const key of ['name', 'phone', 'phoneNumber', 'company', 'role', 'cadence', 'website']) {
    if (payload[key] !== undefined && payload[key] !== null && payload[key] !== '') {
      const clean = sanitizeValue(payload[key], 0);
      if (clean !== undefined) merged[key] = clean;
    }
  }
  if (Array.isArray(payload.tags) && payload.tags.length > 0) {
    merged.tags = payload.tags.slice(0, MAX_FIELD_ARRAY).map((tag: any) => String(tag).slice(0, 80));
  }
  return Object.keys(merged).length > 0 ? merged : null;
}

export interface ConsentRecordInput {
  userId: string;
  gongId?: string | null;
  recipientId?: string | null;
  email: string;
  phone?: string | null;
  consentText?: string | null;
  source: string;
  formFields?: Record<string, any> | null;
  ip?: string | null;
  userAgent?: string | null;
}

export const consentService = {
  hashIp,
  resolveConsentText,
  extractRequestIp,
  extractRequestUserAgent,
  extractPhone,
  buildConsentFormFields,

  async recordConsent(input: ConsentRecordInput) {
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    if (!cleanEmail) throw new Error('Consent record requires an email address');
    const consentText = typeof input.consentText === 'string' ? input.consentText.trim().slice(0, 4000) : null;
    const source = String(input.source || 'unknown').trim().slice(0, 80) || 'unknown';
    const fields = input.formFields && Object.keys(input.formFields).length > 0 ? input.formFields : undefined;

    return prisma.consentRecord.create({
      data: {
        userId: input.userId,
        gongId: input.gongId || null,
        recipientId: input.recipientId || null,
        email: cleanEmail,
        phone: typeof input.phone === 'string' && input.phone.trim() ? input.phone.trim().slice(0, 60) : null,
        consentText: consentText || null,
        source,
        formFields: fields,
        ipHash: hashIp(input.ip),
        userAgent: typeof input.userAgent === 'string' && input.userAgent.trim() ? input.userAgent.trim().slice(0, 500) : null,
      },
    });
  },

  async listConsentRecords(
    userId: string,
    options?: { email?: string; gongId?: string; limit?: number; offset?: number }
  ) {
    const limit = Math.max(1, Math.min(Number(options?.limit) || 25, 100));
    const offset = Math.max(0, Number(options?.offset) || 0);
    const where: Record<string, any> = { userId };
    if (options?.email && options.email.trim()) where.email = options.email.trim().toLowerCase();
    if (options?.gongId && options.gongId.trim()) where.gongId = options.gongId.trim();

    const [records, total] = await Promise.all([
      prisma.consentRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      prisma.consentRecord.count({ where }),
    ]);
    return { records, total, limit, offset };
  },
};
