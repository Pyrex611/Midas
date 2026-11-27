export interface MidasConfig {
  apiKey?: string;
  baseUrl?: string;
}

export interface TownCrierFieldSchema {
  name: string;
  type: 'email' | 'text' | 'url' | 'number' | 'tel' | 'select' | 'boolean' | 'cadence';
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  followUp?: Omit<TownCrierFieldSchema, 'followUp'>;
}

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

export interface BroadcastPayload {
  subject: string;
  body: string;
  templateStyle?: 'card' | 'editorial' | 'minimal' | 'plain';
  tagFilter?: string;
  isPublicArchive?: boolean;
}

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

export interface TrackEventPayload {
  email: string;
  eventName: string;
  properties?: Record<string, any>;
  idempotencyKey?: string;
}

export class MidasAPIError extends Error {
  constructor(public status: number, message: string, public payload?: any) {
    super(message);
    this.name = 'MidasAPIError';
  }
}

function getNodeCrypto(): any {
  try {
    if (typeof window !== 'undefined') return null;
    // Dynamic indirect require prevents Vite/Webpack client bundlers from choking on 'crypto'
    const dynamicRequire = Function('return typeof require !== "undefined" ? require : null')();
    return dynamicRequire ? dynamicRequire('crypto') : null;
  } catch {
    return null;
  }
}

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
      'https://midas-aem.vercel.app';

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

  async subscribe(payload: SubscribePayload) {
    return this.request('/api/public/town-crier/subscribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async bulkSubscribe(subscribers: SubscribePayload[]) {
    return this.request('/api/public/town-crier/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscribers }),
    });
  }

  async getStats() {
    return this.request('/api/public/town-crier/stats', { method: 'GET' });
  }

  async listGongs() {
    return this.request('/api/public/town-crier/gongs', { method: 'GET' });
  }

  async createGong(payload: GongPayload) {
    return this.request('/api/public/town-crier/gongs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async broadcast(gongIdOrSlug: string, payload: BroadcastPayload) {
    return this.request(`/api/public/town-crier/gongs/${encodeURIComponent(gongIdOrSlug)}/broadcast`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getSubscriberStatus(email: string, gongIdOrSlug?: string) {
    const qs = new URLSearchParams({ email });
    if (gongIdOrSlug) qs.set('gong', gongIdOrSlug);
    return this.request(`/api/public/town-crier/subscribers/status?${qs.toString()}`, { method: 'GET' });
  }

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

  async trackEvent(payload: TrackEventPayload) {
    return this.request('/api/events/track', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getCampaigns() {
    return this.request('/api/campaigns', { method: 'GET' });
  }

  async dispatchCampaign(campaignId: string) {
    return this.request(`/api/campaigns/${encodeURIComponent(campaignId)}/dispatch-now`, { method: 'POST' });
  }

  async addLeadsToCampaign(campaignId: string, leadIds: string[]) {
    return this.request(`/api/campaigns/${encodeURIComponent(campaignId)}/leads`, {
      method: 'POST',
      body: JSON.stringify({ leadIds }),
    });
  }

  async enrichLead(leadId: string) {
    return this.request(`/api/leads/${encodeURIComponent(leadId)}/enrich`, { method: 'POST' });
  }

  async listArtifacts(filters?: { campaignId?: string; gongId?: string; broadcastId?: string }) {
    const qs = new URLSearchParams();
    if (filters?.campaignId) qs.set('campaignId', filters.campaignId);
    if (filters?.gongId) qs.set('gongId', filters.gongId);
    if (filters?.broadcastId) qs.set('broadcastId', filters.broadcastId);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/api/artifacts${query}`, { method: 'GET' });
  }

  async createArtifactLink(payload: ArtifactLinkPayload) {
    return this.request('/api/artifacts/link', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteArtifact(artifactId: string) {
    return this.request(`/api/artifacts/${encodeURIComponent(artifactId)}`, { method: 'DELETE' });
  }

  async getSandboxStatus() {
    return this.request('/api/sandbox/status', { method: 'GET' });
  }

  async sendSandboxTest(payload?: { subject?: string; body?: string }) {
    return this.request('/api/sandbox/test-send', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  }

  static verifyWebhookSignature(rawBody: string | Uint8Array, signatureHeader: string, secret: string): boolean {
    if (!signatureHeader || !secret) return false;
    const cryptoMod = getNodeCrypto();
    if (!cryptoMod) {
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

      if (!timestamp || !signature) return false;

      const now = Math.floor(Date.now() / 1000);
      if (Math.abs(now - parseInt(timestamp, 10)) > 300) {
        return false;
      }

      const bodyString = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');
      const expectedSignature = cryptoMod
        .createHmac('sha256', secret)
        .update(`${timestamp}.${bodyString}`)
        .digest('hex');

      return cryptoMod.timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expectedSignature, 'hex'));
    } catch {
      return false;
    }
  }
}

export const TownCrierClient = MidasClient;
export default MidasClient;