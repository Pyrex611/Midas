import { Router, Request, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { requireAuthOrApiKey } from '../middleware/dualAuth.middleware';
import { mcpService } from '../services/mcp.service';
import { env } from '../config/env';

const router = Router();

function resolveBaseUrl(req: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return host ? `${proto}://${host}` : 'https://midas.pyrexxai.com';
}

/**
 * Allows public unauthenticated MCP capability discovery (initialize, ping,
 * notifications/*, tools/list) so MCP registries, Glama, Smithery, and IDE
 * inspectors can enumerate tools while enforcing Bearer authentication on tools/call.
 */
function mcpAuthGate(req: Request, res: Response, next: NextFunction) {
  const payload = req.body;
  const method = payload && typeof payload === 'object' ? payload.method : undefined;

  if (
    method === 'initialize' ||
    method === 'ping' ||
    method === 'tools/list' ||
    (typeof method === 'string' && method.startsWith('notifications/'))
  ) {
    return next();
  }

  return requireAuthOrApiKey(req, res, next);
}

router.get('/', (_req: Request, res: Response) => {
  res.setHeader('Allow', 'POST');
  res.status(405).json({
    error: 'Method Not Allowed: Send MCP Streamable HTTP JSON-RPC 2.0 requests via POST.',
    discoveryUrl: '/.well-known/mcp.json',
  });
});

router.post('/', mcpAuthGate, async (req: Request, res: Response) => {
  const payload = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' },
    });
  }

  const { id, method, params } = payload;

  if (id === undefined && typeof method === 'string' && method.startsWith('notifications/')) {
    return res.status(202).send();
  }

  switch (method) {
    case 'initialize': {
      return res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: 'midas-mcp',
            version: '1.3.2',
          },
        },
      });
    }

    case 'ping': {
      return res.json({ jsonrpc: '2.0', id: id ?? null, result: {} });
    }

    case 'tools/list': {
      return res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        result: { tools: mcpService.listTools() },
      });
    }

    case 'tools/call': {
      const authReq = req as AuthRequest & ApiKeyRequest;
      if (!authReq.user) {
        return res.status(401).json({
          jsonrpc: '2.0',
          id: id ?? null,
          error: { code: -32001, message: 'Unauthorized: Bearer midas_live_ API Key required' },
        });
      }

      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      if (!toolName || typeof toolName !== 'string') {
        return res.json({
          jsonrpc: '2.0',
          id: id ?? null,
          error: { code: -32602, message: 'Missing params.name for tools/call' },
        });
      }

      const toolResult = await mcpService.callTool(toolName, toolArgs, {
        userId: authReq.user.id,
        userEmail: authReq.user.email,
        scopes: authReq.apiUser?.scopes,
        baseUrl: resolveBaseUrl(req),
      });

      return res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        result: toolResult,
      });
    }

    default:
      return res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
  }
});

export default router;