import dns from 'dns';
import net from 'net';
import http from 'http';
import https from 'https';

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  allowRedirects?: boolean;
  maxRedirects?: number;
}

export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: () => Promise<string>;
  json: <T = any>() => Promise<T>;
  arrayBuffer: () => Promise<ArrayBuffer>;
  buffer: () => Promise<Buffer>;
}

export function isPrivateIpAddress(ip: string): boolean {
  let cleanIp = ip.trim().toLowerCase();
  if (cleanIp.startsWith('::ffff:')) {
    cleanIp = cleanIp.slice(7);
  }

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true;
    if (cleanIp.startsWith('fe80:') || cleanIp.startsWith('fe9') || cleanIp.startsWith('fea') || cleanIp.startsWith('feb')) {
      return true;
    }
    return false;
  }

  return true;
}

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.arpa') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isPrivateIpAddress(h);
  }
  return false;
}

export async function assertSafePublicUrlWithIps(rawUrl: string): Promise<{
  url: URL;
  records: Array<{ address: string; family: number }>;
}> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Include https:// or http://');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http:// and https:// URLs are permitted');
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Private, loopback, or internal hostnames are not allowed');
  }

  let records: Array<{ address: string; family: number }> = [];
  try {
    records = await dns.promises.lookup(parsed.hostname.replace(/^\[|\]$/g, ''), { all: true });
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        throw new Error('Target hostname resolves to a restricted private or metadata IP address');
      }
    }
  } catch (err: any) {
    if (err.message?.includes('restricted private')) throw err;
    throw new Error(`Could not verify public DNS for hostname "${parsed.hostname}"`);
  }

  if (records.length === 0) {
    throw new Error(`No public DNS records resolved for "${parsed.hostname}"`);
  }

  return { url: parsed, records };
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const { url } = await assertSafePublicUrlWithIps(rawUrl);
  return url;
}

/**
 * DNS-pinned HTTP/HTTPS fetch preventing DNS-rebinding TOCTOU attacks.
 * Validates DNS A/AAAA records once and pins the socket directly to the
 * pre-validated public IP with SNI preserved for TLS.
 */
export async function safePublicFetch(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<SafeFetchResponse> {
  const maxRedirects = options.maxRedirects ?? 3;
  const timeoutMs = options.timeoutMs ?? 8_000;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { url, records } = await assertSafePublicUrlWithIps(currentUrl);
    const primary = records[0];

    const res = await new Promise<{
      status: number;
      headers: Record<string, string | string[] | undefined>;
      bodyBuffer: Buffer;
    }>((resolve, reject) => {
      const isHttps = url.protocol === 'https:';
      const mod = isHttps ? https : http;

      const reqOpts: https.RequestOptions = {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: options.method || 'GET',
        headers: options.headers || {},
        servername: isHttps ? url.hostname : undefined,
        lookup: (_host: string, opts: any, cb: any) => {
          if (opts && opts.all) {
            return cb(null, records.map((r) => ({ address: r.address, family: r.family })));
          }
          return cb(null, primary.address, primary.family);
        },
      };

      const req = mod.request(reqOpts, (incoming) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;

        incoming.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes <= maxBytes) {
            chunks.push(chunk);
          } else {
            req.destroy(new Error(`Response body exceeds ${maxBytes} byte limit`));
          }
        });

        incoming.on('end', () => {
          resolve({
            status: incoming.statusCode || 500,
            headers: incoming.headers,
            bodyBuffer: Buffer.concat(chunks),
          });
        });

        incoming.on('error', reject);
      });

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
      });

      req.on('error', reject);

      if (options.body) {
        req.write(options.body);
      }
      req.end();
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.location;
      const locStr = Array.isArray(location) ? location[0] : location;

      if (!options.allowRedirects || !locStr) {
        return {
          ok: false,
          status: res.status,
          headers: res.headers,
          text: async () => res.bodyBuffer.toString('utf8'),
          json: async () => JSON.parse(res.bodyBuffer.toString('utf8')),
          arrayBuffer: async () => Uint8Array.from(res.bodyBuffer).buffer as ArrayBuffer,
          buffer: async () => res.bodyBuffer,
        };
      }

      if (hop === maxRedirects) {
        throw new Error('Too many HTTP redirects');
      }
      currentUrl = new URL(locStr, url).toString();
      continue;
    }

    const textStr = res.bodyBuffer.toString('utf8');
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      headers: res.headers,
      text: async () => textStr,
      json: async () => JSON.parse(textStr),
      arrayBuffer: async () =>
        res.bodyBuffer.buffer.slice(res.bodyBuffer.byteOffset, res.bodyBuffer.byteOffset + res.bodyBuffer.byteLength) as ArrayBuffer,
      buffer: async () => res.bodyBuffer,
    };
  }

  throw new Error('Safe fetch loop exhausted');
}