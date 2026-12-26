import { Request, Response } from 'express';
import { env } from '../config/env';

const DEFAULT_MCP_SCOPE = 'campaigns:read campaigns:write town_crier:read town_crier:write events:write integrations:read integrations:write';

export function resolveMcpBaseUrl(req: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return host ? `${proto}://${host}` : 'https://midas.pyrexxai.com';
}

export function isMcpRequest(req: Request): boolean {
  const base = req.baseUrl || req.path || '';
  return base === '/mcp' || base === '/api/mcp' || base.startsWith('/mcp/') || base.startsWith('/api/mcp/');
}

export function isOAuthFirstMount(req: Request): boolean {
  return req.baseUrl === '/mcp';
}

export function resolveMcpResource(req: Request): string {
  const baseUrl = resolveMcpBaseUrl(req);
  return isOAuthFirstMount(req) ? `${baseUrl}/mcp` : `${baseUrl}/api/mcp`;
}

export function buildMcpAuthChallenge(
  req: Request,
  options: {
    error?: 'invalid_token' | 'insufficient_scope';
    scope?: string;
    firstMount?: boolean;
  } = {}
): string {
  const firstMount = options.firstMount ?? isOAuthFirstMount(req);
  const baseUrl = resolveMcpBaseUrl(req);
  const prmPath = firstMount
    ? `${baseUrl}/.well-known/oauth-protected-resource/mcp`
    : `${baseUrl}/.well-known/oauth-protected-resource/api/mcp`;

  const parts = ['Bearer realm="midas-mcp"'];
  if (options.error) parts.push(`error="${options.error}"`);
  parts.push(`resource_metadata="${prmPath}"`);
  parts.push(`scope="${options.scope || DEFAULT_MCP_SCOPE}"`);
  return parts.join(', ');
}

export function setMcpAuthChallenge(
  req: Request,
  res: Response,
  options: {
    error?: 'invalid_token' | 'insufficient_scope';
    scope?: string;
    firstMount?: boolean;
  } = {}
): void {
  if (!isMcpRequest(req)) return;
  res.setHeader('WWW-Authenticate', buildMcpAuthChallenge(req, options));
}

export function sendAuthInfrastructureError(res: Response, message = 'Authentication service temporarily unavailable'): void {
  res.setHeader('Retry-After', '5');
  res.status(503).json({ error: message });
}
