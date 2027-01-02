import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { recordWorkspaceAudit } from '../lib/workspaceAudit';
import { isValidEmail } from '../lib/transactionalRender';

const VERCEL_API = 'https://api.vercel.com';
const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const PHONE_RE = /^\+[1-9]\d{0,2}\.?\d{4,15}$/;
const RECORD_TYPES = new Set(['A', 'AAAA', 'CNAME', 'MX', 'TXT']);

export class RegistrarError extends Error {
  status: number;
  code: string;
  details?: Record<string, any>;
  constructor(status: number, code: string, message: string, details?: Record<string, any>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function hasCrlf(value: unknown): boolean {
  return /[\r\n]/.test(String(value ?? ''));
}

function normalizeDomain(raw: unknown): string {
  const clean = String(raw ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
  if (!DOMAIN_RE.test(clean)) throw new RegistrarError(422, 'validation_failed', `Invalid domain name: ${raw}`);
  return clean;
}

function validation(field: string, message: string): RegistrarError {
  return new RegistrarError(422, 'validation_failed', message, { field });
}

function validateContact(raw: any): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('contact', 'contactInformation is required');
  const required = ['firstName', 'lastName', 'email', 'phone', 'address1', 'city', 'state', 'zip', 'country'];
  const out: Record<string, any> = {};
  for (const key of required) {
    const value = String(raw[key] ?? '').trim();
    if (!value) throw validation(`contact.${key}`, `${key} is required`);
    if (hasCrlf(value) || value.length > 200) throw validation(`contact.${key}`, `${key} is invalid`);
    out[key] = value;
  }
  if (!isValidEmail(out.email)) throw validation('contact.email', 'email must be a valid email address');
  if (!PHONE_RE.test(out.phone)) throw validation('contact.phone', 'phone must be an E.164 number such as +15551234567');
  if (!/^[A-Za-z]{2}$/.test(out.country)) throw validation('contact.country', 'country must be a 2-letter ISO code');
  for (const key of ['address2', 'companyName', 'fax']) {
    if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim()) {
      const value = String(raw[key]).trim();
      if (hasCrlf(value) || value.length > 200) throw validation(`contact.${key}`, `${key} is invalid`);
      out[key] = value;
    }
  }
  if (raw.additional && typeof raw.additional === 'object' && !Array.isArray(raw.additional)) {
    out.additional = raw.additional;
  }
  return out;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// Transparent customer markup: pass-through Vercel base price + platform fee (15% default, $2 min, $50 cap).
// The Vercel buy/renew expectedPrice stays the base registrar price; billing should charge totalPrice.
export function domainMarkupConfig() {
  const percentRaw = Number(process.env.DOMAIN_MARKUP_PERCENT);
  const minRaw = Number(process.env.DOMAIN_MARKUP_MIN_USD);
  const maxRaw = Number(process.env.DOMAIN_MARKUP_MAX_USD);
  return {
    percent: Number.isFinite(percentRaw) && percentRaw >= 0 ? percentRaw : 15,
    minUsd: Number.isFinite(minRaw) && minRaw >= 0 ? minRaw : 2,
    maxUsd: Number.isFinite(maxRaw) && maxRaw >= 0 ? maxRaw : 50,
  };
}

export function domainPlatformFee(basePrice: number): number {
  const { percent, minUsd, maxUsd } = domainMarkupConfig();
  if (percent === 0) return 0;
  return round2(Math.min(maxUsd, Math.max(minUsd, (basePrice * percent) / 100)));
}

/** Customer total for a multi-year order: base price x years plus one platform fee per order. */
export function domainOrderPrice(pricePerYear: number, years: number) {
  const safeYears = Math.max(1, Math.floor(Number(years) || 1));
  const baseTotal = round2(pricePerYear * safeYears);
  const platformFee = domainPlatformFee(baseTotal);
  return { currency: 'USD' as const, pricePerYear: round2(pricePerYear), years: safeYears, baseTotal, platformFee, totalPrice: round2(baseTotal + platformFee) };
}

function customerPriceFields(price: number | null, renewalPrice: number | null) {
  const platformFee = price === null ? null : domainPlatformFee(price);
  return {
    currency: 'USD' as const,
    platformFee,
    totalPrice: price === null || platformFee === null ? null : round2(price + platformFee),
    renewalPlatformFee: renewalPrice === null ? null : domainPlatformFee(renewalPrice),
    renewalTotalPrice: renewalPrice === null ? null : round2(renewalPrice + domainPlatformFee(renewalPrice)),
  };
}

export class RegistrarService {
  private token(): string | null {
    return (process.env.VERCEL_REGISTRAR_TOKEN || process.env.VERCEL_TOKEN || '').trim() || null;
  }

  private requireToken(): string {
    const token = this.token();
    if (!token) throw new RegistrarError(503, 'registrar_not_configured', 'Vercel registrar credentials are not configured on this server (VERCEL_TOKEN).');
    return token;
  }

  private teamQuery(): string {
    const teamId = (process.env.VERCEL_REGISTRAR_TEAM_ID || process.env.VERCEL_TEAM_ID || '').trim();
    return teamId ? `teamId=${encodeURIComponent(teamId)}` : '';
  }

  private withTeam(path: string): string {
    const qs = this.teamQuery();
    if (!qs) return path;
    return `${path}${path.includes('?') ? '&' : '?'}${qs}`;
  }

  private async vercelRequest(path: string, init: { method?: string; body?: unknown } = {}, opts: { auth?: 'required' | 'optional' | 'none' } = { auth: 'required' }): Promise<any> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.auth !== 'none') {
      const token = opts.auth === 'optional' ? this.token() : this.requireToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${VERCEL_API}${path}`, {
      method: init.method || 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { message: text.slice(0, 300) };
    }
    if (!res.ok) {
      const code = String(data?.error?.code || data?.code || (res.status === 429 ? 'rate_limited' : res.status === 401 || res.status === 403 ? 'auth_failed' : 'provider_error'));
      const message = String(data?.error?.message || data?.message || `Vercel API error (${res.status})`).slice(0, 400);
      const status = res.status === 429 ? 429 : res.status === 400 ? 422 : res.status === 404 ? 404 : res.status === 401 || res.status === 403 ? 403 : 502;
      throw new RegistrarError(status, code, message, data?.error?.details || data?.details ? { details: data?.error?.details || data?.details } : undefined);
    }
    return data;
  }

  private purchaseEnabled(isAdmin?: boolean): boolean {
    return process.env.DOMAIN_PURCHASE_ENABLED === 'true' || isAdmin === true;
  }

  private assertPurchaseEnabled(isAdmin?: boolean) {
    if (!this.purchaseEnabled(isAdmin)) {
      throw new RegistrarError(403, 'domain_purchase_disabled', 'Domain purchase is not enabled for this account yet.');
    }
  }

  async search(input: unknown) {
    const rawList = Array.isArray(input) ? input : [input];
    if (rawList.length === 0 || rawList.length > 200) throw new RegistrarError(422, 'validation_failed', 'Provide between 1 and 200 domain names');
    const domains = Array.from(new Set(rawList.map((d) => normalizeDomain(d))));
    const data = await this.vercelRequest('/v1/registrar/domains/search', { method: 'POST', body: { domains } }, { auth: 'none' });
    const results: any[] = Array.isArray(data?.results) ? data.results : [];
    const byDomain = new Map(results.map((r) => [String(r.domain || '').toLowerCase(), r]));
    return domains
      .map((domain) => {
        const r: any = byDomain.get(domain);
        if (!r) return { domain, available: false, years: 1, price: null, renewalPrice: null, ...customerPriceFields(null, null), premium: false, reason: 'no_result' };
        const price = typeof r.price === 'number' ? r.price : null;
        const renewalPrice = typeof r.renewalPrice === 'number' ? r.renewalPrice : null;
        return {
          domain: r.domain || domain,
          available: Boolean(r.available),
          years: Number(r.years) || 1,
          price,
          renewalPrice,
          ...customerPriceFields(price, renewalPrice),
          premium: Boolean(r.premium),
          ...(r.available ? {} : { reason: r.reason ? String(r.reason) : 'unavailable' }),
        };
      });
  }

  async contactSchema(domainInput: unknown) {
    const domain = normalizeDomain(domainInput);
    return this.vercelRequest(this.withTeam(`/v1/registrar/domains/${encodeURIComponent(domain)}/contact-info/schema`), {}, { auth: 'optional' });
  }

  async buy(userId: string, input: any, opts: { isAdmin?: boolean; headerIdempotencyKey?: string } = {}) {
    this.assertPurchaseEnabled(opts.isAdmin);
    const domain = normalizeDomain(input.domain || input.domainName);
    const years = Number(input.years ?? 1);
    if (!Number.isInteger(years) || years < 1 || years > 10) throw new RegistrarError(422, 'validation_failed', 'years must be an integer between 1 and 10');
    const autoRenew = input.autoRenew === undefined ? true : Boolean(input.autoRenew);
    const contact = validateContact(input.contact || input.contactInformation);
    const expectedPrice = Number(input.expectedPrice);
    if (!Number.isFinite(expectedPrice) || expectedPrice <= 0) throw new RegistrarError(422, 'validation_failed', 'expectedPrice is required');
    const idempotencyKey = String(opts.headerIdempotencyKey || input.idempotencyKey || '').trim();
    if (!idempotencyKey || idempotencyKey.length > 200 || hasCrlf(idempotencyKey)) {
      throw new RegistrarError(422, 'validation_failed', 'idempotencyKey (or Idempotency-Key header) is required');
    }

    const existing = await prisma.registrarOrder.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
    if (existing) return { ...this.serializeOrder(existing), duplicate: true };

    const [quote] = await this.search([domain]);
    if (!quote.available || quote.price === null) {
      throw new RegistrarError(409, 'domain_not_available', `${domain} is not available for registration right now`);
    }
    const actualTotal = round2(quote.price * years);
    if (Math.abs(actualTotal - expectedPrice) > 0.005) {
      throw new RegistrarError(409, 'expected_price_mismatch', `The price for ${domain} is now $${actualTotal.toFixed(2)} for ${years} year(s). Please confirm the new price.`, { expectedPrice: actualTotal, quotedPrice: quote.price });
    }

    const workspace = await prisma.workspace.findUnique({ where: { ownerId: userId }, select: { id: true } }).catch(() => null);
    let order: any;
    try {
      order = await prisma.registrarOrder.create({
        data: {
          userId,
          workspaceId: workspace?.id || null,
          domainName: domain,
          years,
          autoRenew,
          expectedPrice: actualTotal,
          status: 'PENDING',
          idempotencyKey,
          contactEncrypted: encrypt(JSON.stringify(contact)),
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const replay = await prisma.registrarOrder.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
        if (replay) return { ...this.serializeOrder(replay), duplicate: true };
      }
      throw err;
    }

    try {
      const result = await this.vercelRequest(`/v1/registrar/domains/${encodeURIComponent(domain)}/buy${this.teamQuery() ? `?${this.teamQuery()}` : ''}`, {
        method: 'POST',
        body: { autoRenew, years, expectedPrice: actualTotal, contactInformation: contact },
      });
      const updated = await prisma.registrarOrder.update({
        where: { id: order.id },
        data: { status: 'ORDERED', vercelOrderId: result?.orderId ? String(result.orderId) : null, errorCode: null, errorMessage: null },
      });
      if (workspace?.id) {
        await recordWorkspaceAudit({
          workspaceId: workspace.id,
          actorId: userId,
          action: 'domain.purchase_requested',
          targetType: 'domain',
          targetId: domain,
          metadata: { years, autoRenew, expectedPrice: actualTotal, vercelOrderId: updated.vercelOrderId },
        });
      }
      return {
        ...this.serializeOrder(updated),
        registrantVerification: {
          autoVerified: false,
          notice: `If ${contact.email} is not the Vercel account or team owner email, the registrant must confirm the verification email within 15 days or the domain is placed on clientHold.`,
        },
        duplicate: false,
      };
    } catch (err: any) {
      const code = err instanceof RegistrarError ? err.code : 'provider_error';
      const message = String(err?.message || 'Purchase request failed').slice(0, 500);
      await prisma.registrarOrder
        .update({ where: { id: order.id }, data: { status: 'FAILED', errorCode: code, errorMessage: message } })
        .catch(() => {});
      throw err;
    }
  }

  async listOrders(userId: string) {
    const orders = await prisma.registrarOrder.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 });
    return orders.map((o) => this.serializeOrder(o));
  }

  async getOrder(userId: string, id: string, opts: { sync?: boolean } = {}) {
    const order = await prisma.registrarOrder.findFirst({
      where: { userId, OR: [{ id }, { vercelOrderId: id }, { domainName: id.toLowerCase() }] },
    });
    if (!order) throw new RegistrarError(404, 'order_not_found', 'Domain order not found');
    if (!opts.sync && !order.vercelOrderId) return this.serializeOrder(order);
    if (!order.vercelOrderId || ['COMPLETED', 'FAILED'].includes(order.status)) return this.serializeOrder(order);

    const remote = await this.vercelRequest(`/v1/registrar/orders/${encodeURIComponent(order.vercelOrderId)}${this.teamQuery() ? `?${this.teamQuery()}` : ''}`);
    const remoteDomains: any[] = Array.isArray(remote?.domains) ? remote.domains : [];
    const domainEntry = remoteDomains.find((d) => String(d.domainName || '').toLowerCase() === order.domainName.toLowerCase());
    const remoteOrderStatus = String(remote?.status || '').toLowerCase();
    const remoteDomainStatus = String(domainEntry?.status || '').toLowerCase();
    let nextStatus = order.status;
    if (remoteOrderStatus === 'completed' || remoteDomainStatus === 'completed') nextStatus = 'COMPLETED';
    else if (remoteOrderStatus === 'failed' || remoteDomainStatus === 'failed') nextStatus = 'FAILED';
    else if (remoteOrderStatus === 'purchasing' || remoteOrderStatus === 'draft') nextStatus = 'ORDERED';

    let updated = order;
    if (nextStatus !== order.status) {
      updated = await prisma.registrarOrder.update({
        where: { id: order.id },
        data: {
          status: nextStatus,
          ...(nextStatus === 'FAILED'
            ? { errorCode: String(remote?.error?.code || domainEntry?.error?.code || 'order_failed'), errorMessage: String(remote?.error?.code || domainEntry?.error?.code || 'Vercel order failed').slice(0, 500) }
            : {}),
        },
      });
    }
    if (nextStatus === 'COMPLETED') await this.ensurePurchasedDomain(order.userId, order.domainName, order.workspaceId);
    return { ...this.serializeOrder(updated), remote: { orderId: remote?.orderId || order.vercelOrderId, status: remoteOrderStatus || null, domainStatus: remoteDomainStatus || null } };
  }

  private async ensurePurchasedDomain(userId: string, domainName: string, workspaceId?: string | null) {
    const existing = await prisma.domain.findUnique({ where: { domainName }, select: { id: true, userId: true } });
    if (existing) return existing;
    try {
      const created = await prisma.domain.create({
        data: { userId, domainName, espProvider: 'mailgun', status: 'pending_setup' },
        select: { id: true, userId: true },
      });
      if (workspaceId) {
        await recordWorkspaceAudit({
          workspaceId,
          actorId: userId,
          action: 'domain.purchased',
          targetType: 'domain',
          targetId: domainName,
          metadata: { domainId: created.id },
        });
      }
      return created;
    } catch (err: any) {
      if (err?.code === 'P2002') return prisma.domain.findUnique({ where: { domainName }, select: { id: true, userId: true } });
      throw err;
    }
  }

  private serializeOrder(order: any) {
    return {
      id: order.id,
      domainName: order.domainName,
      years: order.years,
      autoRenew: order.autoRenew,
      expectedPrice: order.expectedPrice ?? null,
      status: order.status,
      vercelOrderId: order.vercelOrderId || null,
      errorCode: order.errorCode || null,
      errorMessage: order.errorMessage || null,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  private async assertManagedDomain(userId: string, domainInput: unknown) {
    const domainName = normalizeDomain(domainInput);
    const owned = await prisma.domain.findFirst({ where: { domainName, userId }, select: { id: true } });
    if (!owned) throw new RegistrarError(403, 'domain_not_managed', `Domain "${domainName}" is not connected to this account`);
    return domainName;
  }

  private validateRecord(input: any) {
    const type = String(input?.type || '').trim().toUpperCase();
    if (!RECORD_TYPES.has(type)) throw validation('type', `type must be one of: ${Array.from(RECORD_TYPES).join(', ')}`);
    const name = String(input?.name ?? '').trim();
    if (!name || hasCrlf(name) || name.length > 255) throw validation('name', 'name is required (use @ for the root domain)');
    const value = String(input?.value ?? '').trim();
    if (!value || hasCrlf(value) || value.length > 4096) throw validation('value', 'value is required');
    const record: Record<string, any> = { type, name, value };
    if (input?.ttl !== undefined && input?.ttl !== null && input?.ttl !== '') {
      const ttl = Number(input.ttl);
      if (!Number.isFinite(ttl) || ttl < 60 || ttl > 86400) throw validation('ttl', 'ttl must be between 60 and 86400 seconds');
      record.ttl = Math.round(ttl);
    }
    if (type === 'MX') {
      const priority = Number(input?.priority ?? input?.mxPriority ?? 10);
      if (!Number.isInteger(priority) || priority < 0 || priority > 65535) throw validation('priority', 'priority must be 0-65535');
      record.mxPriority = priority;
    }
    return record;
  }

  async listDnsRecords(userId: string, domainInput: unknown) {
    const domain = await this.assertManagedDomain(userId, domainInput);
    const data = await this.vercelRequest(this.withTeam(`/v5/domains/${encodeURIComponent(domain)}/records?limit=100`));
    const rows: any[] = Array.isArray(data?.records) ? data.records : [];
    return rows.map((r) => ({
      id: String(r.id ?? r.uid ?? ''),
      type: String(r.type || '').toUpperCase(),
      name: String(r.name ?? ''),
      value: String(r.value ?? ''),
      ttl: r.ttl ?? null,
      priority: r.mxPriority ?? r.priority ?? null,
      createdAt: r.createdAt ?? null,
      updatedAt: r.updatedAt ?? null,
    }));
  }

  async createDnsRecord(userId: string, domainInput: unknown, input: any) {
    const domain = await this.assertManagedDomain(userId, domainInput);
    const record = this.validateRecord(input);
    const data = await this.vercelRequest(this.withTeam(`/v2/domains/${encodeURIComponent(domain)}/records`), { method: 'POST', body: record });
    return { id: String(data?.uid ?? data?.id ?? ''), ...record };
  }

  async updateDnsRecord(userId: string, domainInput: unknown, recordId: string, input: any) {
    const domain = await this.assertManagedDomain(userId, domainInput);
    const cleanId = String(recordId || '').trim();
    if (!cleanId || hasCrlf(cleanId)) throw validation('recordId', 'recordId is required');
    const record = this.validateRecord(input);
    await this.vercelRequest(this.withTeam(`/v1/domains/records/${encodeURIComponent(cleanId)}`), { method: 'PATCH', body: record });
    return { id: cleanId, domain, ...record };
  }

  async deleteDnsRecord(userId: string, domainInput: unknown, recordId: string) {
    const domain = await this.assertManagedDomain(userId, domainInput);
    const cleanId = String(recordId || '').trim();
    if (!cleanId || hasCrlf(cleanId)) throw validation('recordId', 'recordId is required');
    await this.vercelRequest(this.withTeam(`/v1/domains/records/${encodeURIComponent(cleanId)}`), { method: 'DELETE' });
    return { success: true, id: cleanId, domain };
  }

  async renew(userId: string, domainInput: unknown, input: any, opts: { isAdmin?: boolean } = {}) {
    this.assertPurchaseEnabled(opts.isAdmin);
    const domain = await this.assertManagedDomain(userId, domainInput);
    const years = Number(input?.years ?? 1);
    if (!Number.isInteger(years) || years < 1 || years > 10) throw validation('years', 'years must be an integer between 1 and 10');
    const expectedPrice = Number(input?.expectedPrice);
    if (!Number.isFinite(expectedPrice) || expectedPrice <= 0) throw validation('expectedPrice', 'expectedPrice is required');
    const contact = validateContact(input?.contact || input?.contactInformation);
    const result = await this.vercelRequest(this.withTeam(`/v1/registrar/domains/${encodeURIComponent(domain)}/renew`), { method: 'POST', body: { years, expectedPrice, contactInformation: contact } });
    const workspace = await prisma.workspace.findUnique({ where: { ownerId: userId }, select: { id: true } }).catch(() => null);
    if (workspace?.id) {
      await recordWorkspaceAudit({ workspaceId: workspace.id, actorId: userId, action: 'domain.renew_requested', targetType: 'domain', targetId: domain, metadata: { years, expectedPrice, vercelOrderId: result?.orderId || null } });
    }
    return { domainName: domain, years, expectedPrice, vercelOrderId: result?.orderId ? String(result.orderId) : null, status: 'ORDERED' };
  }

  /** Advances ORDERED registrar orders so completions create the MIDAS Domain even when the user isn't polling. */
  async syncPendingRegistrarOrders(limit = 10): Promise<{ checked: number; completed: number }> {
    const orders = await prisma.registrarOrder.findMany({
      where: { status: 'ORDERED', vercelOrderId: { not: null } },
      orderBy: { updatedAt: 'asc' },
      take: Math.min(25, Math.max(1, limit)),
      select: { id: true, userId: true },
    });
    let checked = 0;
    let completed = 0;
    for (const order of orders) {
      try {
        const result = await this.getOrder(order.userId, order.id, { sync: true });
        checked++;
        if (result.status === 'COMPLETED') completed++;
      } catch {
        checked++;
      }
    }
    return { checked, completed };
  }

  // Keeps PII helpers referenced for future contact-profile storage; tryDecrypt is used when orders need re-validation.
  decryptStoredContact(encrypted: string | null | undefined): Record<string, any> | null {
    const raw = tryDecrypt(encrypted);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
  }
}

export const registrarService = new RegistrarService();
