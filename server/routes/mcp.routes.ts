import { Router, Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { requireAuthOrApiKey } from '../middleware/dualAuth.middleware';
import { mcpService } from '../services/mcp.service';
import { env } from '../config/env';

const router = Router();

const SUPPORTED_PROTOCOL_VERSIONS = ['2026-07-28', '2025-06-18', '2025-03-26'];

function resolveBaseUrl(req: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return host ? `${proto}://${host}` : 'https://midas.pyrexxai.com';
}

function setWwwAuthenticateChallenge(res: Response, baseUrl: string, isOAuthFirstMount: boolean) {
  const prmPath = isOAuthFirstMount
    ? `${baseUrl}/.well-known/oauth-protected-resource/mcp`
    : `${baseUrl}/.well-known/oauth-protected-resource/api/mcp`;

  res.setHeader(
    'WWW-Authenticate',
    `Bearer realm="midas-mcp", resource_metadata="${prmPath}", scope="campaigns:read campaigns:write town_crier:read town_crier:write events:write"`
  );
}

router.get('/', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  const isOAuthFirstMount = req.baseUrl === '/mcp';
  if (isOAuthFirstMount && !req.headers.authorization) {
    setWwwAuthenticateChallenge(res, baseUrl, true);
    return res.status(401).json({ error: 'Authentication required for MIDAS MCP' });
  }
  res.setHeader('Allow', 'POST');
  res.status(405).json({
    error: 'Method Not Allowed: Send MCP Streamable HTTP JSON-RPC 2.0 requests via POST.',
  });
});

router.post('/', async (req: Request, res: Response) => {
  const payload = req.body;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return res.status(400).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 Request' },
    });
  }

  const baseUrl = resolveBaseUrl(req);
  const isOAuthFirstMount = req.baseUrl === '/mcp';
  const { id, method, params } = payload;

  // Interactive AI Clients connecting to /mcp receive a 401 + RFC 9728 PRM challenge on unauthenticated requests
  // so Claude, ChatGPT, Gemini, Cursor & Codex immediately detect OAuth 2.1 and launch browser sign-in.
  if (isOAuthFirstMount && !req.headers.authorization) {
    setWwwAuthenticateChallenge(res, baseUrl, true);
    return res.status(401).json({
      jsonrpc: '2.0',
      id: id ?? null,
      error: { code: -32001, message: 'Unauthorized: Sign in with MIDAS OAuth 2.1 or pass a Bearer token.' },
    });
  }

  if (id === undefined && typeof method === 'string' && method.startsWith('notifications/')) {
    return res.status(202).send();
  }

  const buildInitializeResult = () => {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
    const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : '2026-07-28';

    return {
      protocolVersion: negotiatedVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: 'midas-mcp',
        title: 'MIDAS Autonomous Email & Newsletter MCP Server',
        version: '2.9.0',
      },
      instructions:
        'MIDAS exposes tools for cold email outreach, Town Crier Shadow-DOM newsletters, behavioral event triggers, and sandbox verification.',
    };
  };

  switch (method) {
    case 'initialize': {
      if (isOAuthFirstMount) {
        return requireAuthOrApiKey(req, res, () => {
          if (res.headersSent) return;
          return res.json({ jsonrpc: '2.0', id: id ?? null, result: buildInitializeResult() });
        });
      }
      return res.json({ jsonrpc: '2.0', id: id ?? null, result: buildInitializeResult() });
    }

    case 'server/discover': {
      const discoverPayload = {
        ...buildInitializeResult(),
        tools: mcpService.listTools(),
      };
      if (isOAuthFirstMount) {
        return requireAuthOrApiKey(req, res, () => {
          if (res.headersSent) return;
          return res.json({ jsonrpc: '2.0', id: id ?? null, result: discoverPayload });
        });
      }
      return res.json({ jsonrpc: '2.0', id: id ?? null, result: discoverPayload });
    }

    case 'ping': {
      return res.json({ jsonrpc: '2.0', id: id ?? null, result: {} });
    }

    case 'tools/list': {
      if (isOAuthFirstMount) {
        return requireAuthOrApiKey(req, res, () => {
          if (res.headersSent) return;
          return res.json({ jsonrpc: '2.0', id: id ?? null, result: { tools: mcpService.listTools() } });
        });
      }
      return res.json({
        jsonrpc: '2.0',
        id: id ?? null,
        result: { tools: mcpService.listTools() },
      });
    }

    case 'tools/call': {
      if (!req.headers.authorization) {
        setWwwAuthenticateChallenge(res, baseUrl, isOAuthFirstMount);
      }

      return requireAuthOrApiKey(req, res, async () => {
        if (res.headersSent) return;

        const authReq = req as AuthRequest & ApiKeyRequest;
        if (!authReq.user) {
          setWwwAuthenticateChallenge(res, baseUrl, isOAuthFirstMount);
          return res.status(401).json({
            jsonrpc: '2.0',
            id: id ?? null,
            error: { code: -32001, message: 'Unauthorized' },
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
          baseUrl,
        });

        return res.json({
          jsonrpc: '2.0',
          id: id ?? null,
          result: toolResult,
        });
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