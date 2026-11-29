import { MidasClient, MidasAPIError } from './index';

export interface MidasNextHandlerOptions {
  /** Override secret `midas_live_...` API key (defaults to `process.env.MIDAS_API_KEY`). */
  apiKey?: string;
  /** Override target MIDAS origin (defaults to `process.env.MIDAS_BASE_URL`). */
  baseUrl?: string;
  /** Fallback Gong slug or ID when omitted in incoming client requests. */
  defaultGongId?: string;
}

/**
 * Creates a zero-boilerplate Next.js App Router POST route handler that keeps
 * `MIDAS_API_KEY` strictly on the server.
 *
 * @example
 * // app/api/midas/subscribe/route.ts
 * export { POST } from '@midas-aem/client/next';
 */
export function createMidasSubscribeHandler(options?: MidasNextHandlerOptions) {
  return async function POST(req: Request): Promise<Response> {
    try {
      const client = new MidasClient({
        apiKey: options?.apiKey || process.env.MIDAS_API_KEY,
        baseUrl: options?.baseUrl || process.env.MIDAS_BASE_URL,
      });

      const body = (await req.json()) as Record<string, any>;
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
  };
}

/** Pre-configured Next.js App Router POST handler reading `process.env.MIDAS_API_KEY`. */
export const POST = createMidasSubscribeHandler();