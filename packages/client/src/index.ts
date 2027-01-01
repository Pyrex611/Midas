/**
 * Configuration options for initializing {@link MidasClient}.
 */
export interface MidasConfig {
  /** Workspace secret key (`midas_live_...`) or write-only publishable key (`midas_pk_...`). */
  apiKey?: string;
  /** Target MIDAS origin URL (defaults to `https://midas-aem.vercel.app` or `https://midas.pyrexxai.com` via `MIDAS_BASE_URL`). */
  baseUrl?: string;
}

/**
 * Declarative schema item for progressive profiling fields rendered inside Shadow-DOM newsletter embeds.
 */
export interface TownCrierFieldSchema {
  name: string;
  type: 'email' | 'text' | 'url' | 'number' | 'tel' | 'select' | 'boolean' | 'cadence';
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  followUp?: Omit<TownCrierFieldSchema, 'followUp'>;
}

/**
 * Payload accepted by `POST /api/public/town-crier/subscribe`.
 */
export interface SubscribePayload {
  email: string;
  name?: string;
  gongId?: string;
  cadence?: 'daily' | 'weekly' | 'biweekly' | 'monthly';
  tags?: string[];
  campaignId?: string;
  captureSessionToken?: string;
  metadata?: Record<string, any>;
}

/**
 * Broadcast issue payload for publishing to a Town Crier Gong channel.
 */
export interface BroadcastPayload {
  subject: string;
  body: string;
  templateStyle?: 'card' | 'editorial' | 'minimal' | 'plain';
  tagFilter?: string;
  isPublicArchive?: boolean;
}

/**
 * Configuration payload for creating a Town Crier Gong publication channel.
 */
export interface GongPayload {
  name: string;
  slug?: string;
  description?: string;
  cadence?: 'daily' | 'weekly' | 'biweekly' | 'monthly';
  templateStyle?: 'card' | 'editorial' | 'minimal' | 'plain';
  welcomeEmailEnabled?: boolean;
  welcomeSubject?: string;
  welcomeBody?: string;
  embedTheme?: 'minimal' | 'card' | 'dark' | 'floating';
  themeMode?: 'custom' | 'match-host';
  accentColor?: string;
  bgColor?: string;
  textColor?: string;
  buttonTextColor?: string;
  headline?: string;
  buttonText?: string;
}

/**
 * Smart Artifact smart-link registration payload (`{{artifact:slug}}`).
 */
export interface ArtifactLinkPayload {
  title: string;
  url: string;
  slug?: string;
  description?: string;
  usagePrompt?: string;
  type?: 'LINK' | 'DOCUMENT' | 'IMAGE';
  attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
  isOneTime?: boolean;
  campaignId?: string;
  gongId?: string;
  broadcastId?: string;
}

/**
 * Behavioral product event payload for `POST /api/events/track`.
 */
export interface TrackEventPayload {
  email: string;
  eventName: string;
  properties?: Record<string, any>;
  idempotencyKey?: string;
}

/**
 * Payload accepted by `POST /api/transactional/send`.
 */
export interface TransactionalSendPayload {
  to?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  groups?: string[];
  template?: string;
  variables?: Record<string, any>;
  subject?: string;
  html?: string;
  text?: string;
  from?: string | { email?: string; name?: string };
  replyTo?: string;
  category?: 'transactional' | 'operational';
  correlationId?: string;
  metadata?: Record<string, any>;
  idempotencyKey?: string;
  dryRun?: boolean;
  simulate?: boolean;
  projectSlug?: string;
  attachments?: Array<{ filename: string; url: string; contentType?: string }>;
}

export interface TransactionalLogFilters {
  status?: string;
  to?: string;
  template?: string;
  correlationId?: string;
  from?: string;
  toDate?: string;
  limit?: number;
  cursor?: string;
  project?: string;
}

export interface TransactionalTemplateInput {
  slug: string;
  name?: string;
  description?: string;
  category?: 'transactional' | 'operational';
  subject: string;
  htmlBody: string;
  textBody?: string;
  layout?: 'inherit' | 'card' | 'editorial' | 'minimal' | 'plain';
  fromName?: string;
  replyTo?: string;
  variables?: Array<{ key: string; type?: string; required?: boolean; sample?: any; description?: string }>;
  isActive?: boolean;
}

/**
 * Typed HTTP error thrown by {@link MidasClient} when the MIDAS API responds with non-2xx status.
 */
export class MidasAPIError extends Error {
  constructor(public status: number, message: string, public payload?: any) {
    super(message);
    this.name = 'MidasAPIError';
  }
}

function getNodeCrypto(): any {
  try {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') return null;
    if (typeof process !== 'undefined' && typeof (process as any).getBuiltinModule === 'function') {
      const mod = (process as any).getBuiltinModule('crypto');
      if (mod) return mod;
    }
    const dynamicRequire = Function('return typeof require !== "undefined" ? require : null')();
    if (dynamicRequire) return dynamicRequire('crypto');
    const evalRequire = (0, eval)('typeof require === "function" ? require : null');
    return evalRequire ? evalRequire('crypto') : null;
  } catch {
    return null;
  }
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(input: Uint8Array): Uint8Array {
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  const paddedLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input);
  padded[input.length] = 0x80;

  const view = new DataView(padded.buffer);
  const bitLen = input.length * 8;
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function pureHmacSha256Hex(secret: string, message: string): string {
  const encoder = new TextEncoder();
  let keyBytes: Uint8Array = encoder.encode(secret);
  if (keyBytes.length > 64) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const paddedKey = new Uint8Array(64);
  paddedKey.set(keyBytes);

  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    ipad[i] = paddedKey[i] ^ 0x36;
    opad[i] = paddedKey[i] ^ 0x5c;
  }

  const msgBytes: Uint8Array = encoder.encode(message);
  const innerInput = new Uint8Array(64 + msgBytes.length);
  innerInput.set(ipad);
  innerInput.set(msgBytes, 64);
  const innerHash = sha256Bytes(innerInput);

  const outerInput = new Uint8Array(64 + 32);
  outerInput.set(opad);
  outerInput.set(innerHash, 64);
  const digest = sha256Bytes(outerInput);

  let hex = '';
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function timingSafeHexCompare(aHex: string, bHex: string): boolean {
  const normA = aHex.toLowerCase();
  const normB = bHex.toLowerCase();
  if (normA.length !== normB.length) return false;
  let diff = 0;
  for (let i = 0; i < normA.length; i++) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Official isomorphic SDK client for **MIDAS** Cold Email, Town Crier Newsletters,
 * Behavioral Events, Artifacts, and Webhook Signature Verification.
 *
 * @example
 * ```ts
 * import { MidasClient } from '@midas-aem/client';
 * const midas = new MidasClient(); // Reads process.env.MIDAS_API_KEY
 * await midas.subscribe({ email: 'founder@acme.com', gongId: 'weekly-alpha' });
 * ```
 */
export class MidasClient {
  private apiKey: string;
  private baseUrl: string;

  constructor(config?: MidasConfig) {
    const resolvedKey =
      config?.apiKey ||
      (typeof process !== 'undefined'
        ? process.env?.MIDAS_API_KEY ||
          process.env?.TOWN_CRIER_API_KEY ||
          process.env?.MIDAS_PUBLISHABLE_KEY
        : undefined);

    if (!resolvedKey) {
      throw new Error(
        'MidasClient requires an API Key (midas_live_... or midas_pk_...). Pass { apiKey } or set MIDAS_API_KEY in environment.'
      );
    }

    this.apiKey = resolvedKey.trim();
    const rawUrl =
      config?.baseUrl ||
      (typeof process !== 'undefined' ? process.env?.MIDAS_BASE_URL : undefined) ||
      'https://midas.pyrexxai.com';

    this.baseUrl = rawUrl.replace(/\/$/, '');
  }

  private async request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
        ...(options.headers || {}),
      },
    });

    const text = await res.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }

    if (!res.ok) {
      throw new MidasAPIError(res.status, data.error || data.message || `HTTP Error ${res.status}`, data);
    }

    return data as T;
  }

  /** Subscribes a single contact to a Town Crier Gong channel and triggers welcome/cross-engine rules. */
  async subscribe(payload: SubscribePayload) {
    return this.request('/api/public/town-crier/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Bulk-ingests subscribers (requires a server secret `midas_live_` key). */
  async bulkSubscribe(subscribers: SubscribePayload[]) {
    return this.request('/api/public/town-crier/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscribers }),
    });
  }

  /** Fetches real-time subscriber and delivery telemetry (`analytics:read`). */
  async getStats() {
    return this.request('/api/public/town-crier/stats', { method: 'GET' });
  }

  /** Lists all Gong publication channels for the workspace (`town_crier:read`). */
  async listGongs() {
    return this.request('/api/public/town-crier/gongs', { method: 'GET' });
  }

  /** Creates a new Town Crier Gong publication channel (`town_crier:write`). */
  async createGong(payload: GongPayload) {
    return this.request('/api/public/town-crier/gongs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Publishes an issue to a Gong channel's bounded queue drainer (`town_crier:send`). */
  async broadcast(gongIdOrSlug: string, payload: BroadcastPayload) {
    return this.request(`/api/public/town-crier/gongs/${encodeURIComponent(gongIdOrSlug)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Inspects subscription status and active Gong channels for an email (`town_crier:read`). */
  async getSubscriberStatus(email: string, gongIdOrSlug?: string) {
    const qs = new URLSearchParams({ email });
    if (gongIdOrSlug) qs.set('gong', gongIdOrSlug);
    return this.request(`/api/public/town-crier/subscribers/status?${qs.toString()}`, { method: 'GET' });
  }

  /** Updates subscriber cadence, tags, and multi-Gong subscriptions (`town_crier:write`). */
  async updateSubscriberPreferences(payload: {
    email: string;
    name?: string;
    cadence?: string;
    tags?: string[];
    gongIds?: string[];
  }) {
    return this.request('/api/public/town-crier/subscribers/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  /** Emits a behavioral product event to trigger transactional emails or workflows (`events:write`). */
  async trackEvent(payload: TrackEventPayload) {
    return this.request('/api/events/track', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Pushes a 3rd-party buying signal (Clay, Stripe, GitHub, n8n) onto a Lead + evaluates triggers. */
  async ingestSignal(payload: {
    email: string;
    eventName: string;
    source?: string;
    summary?: string;
    properties?: Record<string, any>;
    campaignId?: string;
    idempotencyKey?: string;
  }) {
    return this.request('/api/signals/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Lists cold outbound sequences (`campaigns:read`). */
  async getCampaigns() {
    return this.request('/api/campaigns', { method: 'GET' });
  }

  /** Triggers a bounded `<= 5` send sweep for an active cold campaign (`campaigns:write`). */
  async dispatchCampaign(campaignId: string) {
    return this.request(`/api/campaigns/${encodeURIComponent(campaignId)}/dispatch-now`, { method: 'POST' });
  }

  /** Enrolls owned leads into a campaign and reconciles its queue (`campaigns:write`). */
  async addLeadsToCampaign(campaignId: string, leadIds: string[]) {
    return this.request(`/api/campaigns/${encodeURIComponent(campaignId)}/leads`, {
      method: 'POST',
      body: JSON.stringify({ leadIds }),
    });
  }

  /** Enriches a B2B lead with company summary & opener hooks (`leads:write`). */
  async enrichLead(leadId: string) {
    return this.request(`/api/leads/${encodeURIComponent(leadId)}/enrich`, { method: 'POST' });
  }

  /** Lists tracked smart Artifacts (`campaigns:read`). */
  async listArtifacts(filters?: { campaignId?: string; gongId?: string; broadcastId?: string }) {
    const qs = new URLSearchParams();
    if (filters?.campaignId) qs.set('campaignId', filters.campaignId);
    if (filters?.gongId) qs.set('gongId', filters.gongId);
    if (filters?.broadcastId) qs.set('broadcastId', filters.broadcastId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/artifacts${query}`, { method: 'GET' });
  }

  /** Creates a tracked `{{artifact:slug}}` smart link (`campaigns:write`). */
  async createArtifactLink(payload: ArtifactLinkPayload) {
    return this.request('/api/artifacts/link', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Deletes an artifact by ID (`campaigns:write`). */
  async deleteArtifact(artifactId: string) {
    return this.request(`/api/artifacts/${encodeURIComponent(artifactId)}`, { method: 'DELETE' });
  }

  /** Sends a transactional/operational email or preview (`dryRun`/`simulate`) (`transactional:send`). */
  async transactionalSend(payload: TransactionalSendPayload, options?: { idempotencyKey?: string }) {
    return this.request('/api/transactional/send', {
      method: 'POST',
      headers: options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  }

  /** Sends a transactional test email to the workspace owner's own verified address (`transactional:send`). */
  async transactionalSendTest(payload: TransactionalSendPayload) {
    return this.request('/api/transactional/send-test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /** Lists transactional/operational email delivery logs with filters (`transactional:read`). */
  async transactionalLogs(filters: TransactionalLogFilters = {}) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null || value === '') continue;
      qs.set(key === 'toDate' ? 'to_date' : key, String(value));
    }
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/transactional/logs${query}`, { method: 'GET' });
  }

  /** Fetches one transactional delivery log (`transactional:read`). */
  async transactionalLog(id: string) {
    return this.request(`/api/transactional/logs/${encodeURIComponent(id)}`, { method: 'GET' });
  }

  /** Lists transactional email templates in the active project (`templates:read`). */
  async transactionalTemplates(projectSlug?: string) {
    const qs = projectSlug ? `?project=${encodeURIComponent(projectSlug)}` : '';
    return this.request(`/api/transactional/templates${qs}`, { method: 'GET' });
  }

  /** Creates a transactional email template (`templates:write`). */
  async createTransactionalTemplate(payload: TransactionalTemplateInput, projectSlug?: string) {
    return this.request('/api/transactional/templates', {
      method: 'POST',
      body: JSON.stringify({ ...payload, ...(projectSlug ? { projectSlug } : {}) }),
    });
  }

  /** Previews a transactional template rendered with supplied or sample variables (`templates:read`). */
  async transactionalPreview(slug: string, variables: Record<string, any> = {}) {
    return this.request(`/api/transactional/templates/${encodeURIComponent(slug)}/preview`, {
      method: 'POST',
      body: JSON.stringify({ variables }),
    });
  }

  /** Convenience namespace: `midas.transactional.send / preview / logs / templates`. */
  readonly transactional = {
    send: (payload: TransactionalSendPayload, options?: { idempotencyKey?: string }) => this.transactionalSend(payload, options),
    sendTest: (payload: TransactionalSendPayload) => this.transactionalSendTest(payload),
    preview: (slug: string, variables: Record<string, any> = {}) => this.transactionalPreview(slug, variables),
    logs: (filters: TransactionalLogFilters = {}) => this.transactionalLogs(filters),
    log: (id: string) => this.transactionalLog(id),
    templates: (projectSlug?: string) => this.transactionalTemplates(projectSlug),
    createTemplate: (payload: TransactionalTemplateInput, projectSlug?: string) => this.createTransactionalTemplate(payload, projectSlug),
  };

  /** Checks Zero-Setup Sandbox quota status (`campaigns:read`). */
  async getSandboxStatus() {
    return this.request('/api/sandbox/status', { method: 'GET' });
  }

  /** Sends a guarded live test email strictly to the workspace owner's verified email (`campaigns:write`). */
  async sendSandboxTest(payload?: { subject?: string; body?: string }) {
    return this.request('/api/sandbox/test-send', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  }

  /**
   * Verifies an outbound MIDAS webhook `X-Midas-Signature` (`t=<unix>,v1=<hex>`) using constant-time HMAC-SHA256
   * and a 5-minute replay window. Safe in Node CJS, Node ESM, Vitest, and Edge runtimes.
   */
  static verifyWebhookSignature(rawBody: string | Uint8Array, signatureHeader: string, secret: string): boolean {
    if (!signatureHeader || !secret) return false;
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      throw new Error('verifyWebhookSignature must be executed in a Node.js server environment.');
    }

    try {
      const parts = signatureHeader.split(',');
      let timestamp = '';
      let signature = '';

      for (const part of parts) {
        const [k, v] = part.split('=');
        if (k === 't') timestamp = v;
        if (k === 'v1') signature = v;
      }

      if (!timestamp || !signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;

      const now = Math.floor(Date.now() / 1000);
      if (Math.abs(now - parseInt(timestamp, 10)) > 300) {
        return false;
      }

      const bodyString =
        typeof rawBody === 'string'
          ? rawBody
          : typeof Buffer !== 'undefined'
          ? Buffer.from(rawBody).toString('utf8')
          : new TextDecoder().decode(rawBody);

      const cryptoMod = getNodeCrypto();
      if (cryptoMod) {
        const expectedSignature = cryptoMod
          .createHmac('sha256', secret)
          .update(`${timestamp}.${bodyString}`)
          .digest('hex');

        return cryptoMod.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSignature, 'hex'));
      }

      const expectedHex = pureHmacSha256Hex(secret, `${timestamp}.${bodyString}`);
      return timingSafeHexCompare(signature, expectedHex);
    } catch {
      return false;
    }
  }
}

export const TownCrierClient = MidasClient;
export default MidasClient;