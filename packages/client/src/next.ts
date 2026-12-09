import { MidasClient, MidasAPIError } from './index';

export interface MidasNextHandlerOptions {
  /** Override `process.env.MIDAS_API_KEY`. */
  apiKey?: string;
  /** Override `process.env.MIDAS_BASE_URL`. */
  baseUrl?: string;
  /** Default Gong channel slug or ID if omitted from incoming client POST/GET params. */
  defaultGongId?: string;
}

function resolveEnv(options?: MidasNextHandlerOptions) {
  const apiKey = options?.apiKey || process.env.MIDAS_API_KEY || process.env.TOWN_CRIER_API_KEY;
  if (!apiKey) {
    throw new Error('MIDAS_API_KEY is not configured in server environment variables.');
  }
  const baseUrl = (
    options?.baseUrl ||
    process.env.MIDAS_BASE_URL ||
    'https://midas.pyrexxai.com'
  ).replace(/\/$/, '');

  return { apiKey: apiKey.trim(), baseUrl };
}

/**
 * Creates App Router `GET` and `POST` handlers keeping `MIDAS_API_KEY` strictly on your server
 * while supporting live Gong palette/config sync, reader counts, partial capture, and subscriptions.
 */
export function createMidasProxyHandlers(options?: MidasNextHandlerOptions) {
  async function GET(req: Request): Promise<Response> {
    try {
      const { apiKey, baseUrl } = resolveEnv(options);
      const url = new URL(req.url);
      const action = (url.searchParams.get('action') || 'config').toLowerCase();
      const gongId = (url.searchParams.get('gong') || options?.defaultGongId || '').trim();

      if (!gongId) {
        return Response.json({ error: 'gong parameter or defaultGongId is required' }, { status: 400 });
      }

      const subPath = action === 'count' ? 'count' : 'config';
      const upstream = await fetch(
        `${baseUrl}/api/public/town-crier/gongs/${encodeURIComponent(gongId)}/${subPath}`,
        {
          headers: { Authorization: `Bearer ${apiKey}` },
        }
      );

      const text = await upstream.text();
      let data: any = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }

      return Response.json(data, { status: upstream.status });
    } catch (err: any) {
      return Response.json(
        { error: err?.message || 'Failed to resolve Gong metadata' },
        { status: 500 }
      );
    }
  }

  async function POST(req: Request): Promise<Response> {
    try {
      const { apiKey, baseUrl } = resolveEnv(options);
      const body = (await req.json()) as Record<string, any>;
      const actionHeader = (req.headers.get('x-midas-action') || '').toLowerCase();
      const action = String(body._action || actionHeader || 'subscribe').toLowerCase();

      if (action === 'capture-partial') {
        const upstream = await fetch(`${baseUrl}/api/public/town-crier/capture-partial`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            email: String(body.email || ''),
            gongId: body.gongId ? String(body.gongId) : options?.defaultGongId,
            clientToken: body.clientToken,
            _hp: body._hp,
            partialData: body.partialData || body.metadata,
          }),
        });
        const data = await upstream.json().catch(() => ({}));
        return Response.json(data, { status: upstream.status });
      }

      const client = new MidasClient({ apiKey, baseUrl });
      const result = await client.subscribe({
        email: String(body.email || ''),
        name: body.name ? String(body.name) : undefined,
        gongId: body.gongId ? String(body.gongId) : options?.defaultGongId,
        cadence: body.cadence,
        tags: Array.isArray(body.tags) ? body.tags : undefined,
        captureSessionToken: body.captureSessionToken,
        metadata: body.metadata,
      });

      return Response.json(result, { status: 201 });
    } catch (err: any) {
      const status = err instanceof MidasAPIError ? err.status : 400;
      return Response.json(
        { error: err?.message || 'Subscription failed' },
        { status }
      );
    }
  }

  return { GET, POST };
}

export function createMidasSubscribeHandler(options?: MidasNextHandlerOptions) {
  return createMidasProxyHandlers(options).POST;
}

const defaultHandlers = createMidasProxyHandlers();
export const GET = defaultHandlers.GET;
export const POST = defaultHandlers.POST;