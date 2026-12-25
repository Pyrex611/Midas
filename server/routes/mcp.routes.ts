import { Router, Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { requireAuthOrApiKey } from '../middleware/dualAuth.middleware';
import { mcpService } from '../services/mcp.service';
import { MCP_SERVER_INFO, MCP_TOOLS, negotiateProtocolVersion } from '../registry';
import { buildMcpAuthChallenge, resolveMcpBaseUrl } from '../lib/mcpAuthChallenge';

const router = Router();

function setWwwAuthenticateChallenge(
  req: Request,
  res: Response,
  options: { error?: 'invalid_token' | 'insufficient_scope'; scope?: string; firstMount?: boolean } = {}
) {
  res.setHeader('WWW-Authenticate', buildMcpAuthChallenge(req, options));
}

router.get('/', (req: Request, res: Response) => {
  const isOAuthFirstMount = req.baseUrl === '/mcp';
  if (isOAuthFirstMount && !req.headers.authorization) {
    setWwwAuthenticateChallenge(req, res, { firstMount: true });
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

  const baseUrl = resolveMcpBaseUrl(req);
  const isOAuthFirstMount = req.baseUrl === '/mcp';
  const { id, method, params } = payload;

  // Interactive AI Clients connecting to /mcp receive a 401 + RFC 9728 PRM challenge on unauthenticated requests
  // so Claude, ChatGPT, Gemini, Cursor & Codex immediately detect OAuth 2.1 and launch browser sign-in.
  if (isOAuthFirstMount && !req.headers.authorization) {
    setWwwAuthenticateChallenge(req, res, { firstMount: true });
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
    const negotiatedVersion = negotiateProtocolVersion(requested);

    return {
      protocolVersion: negotiatedVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: MCP_SERVER_INFO,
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
        setWwwAuthenticateChallenge(req, res, { firstMount: isOAuthFirstMount });
      }

      return requireAuthOrApiKey(req, res, async () => {
        if (res.headersSent) return;

        const authReq = req as AuthRequest & ApiKeyRequest;
        if (!authReq.user) {
          setWwwAuthenticateChallenge(req, res, { error: 'invalid_token', firstMount: isOAuthFirstMount });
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

        const toolDef = MCP_TOOLS.find((tool) => tool.name === toolName);
        if (toolDef && !mcpService.hasToolPermission(toolName, authReq.apiUser?.scopes)) {
          setWwwAuthenticateChallenge(req, res, {
            error: 'insufficient_scope',
            scope: toolDef.requiredScope,
            firstMount: isOAuthFirstMount,
          });
          return res.status(403).json({
            jsonrpc: '2.0',
            id: id ?? null,
            error: {
              code: -32001,
              message: `Forbidden: credentials lack required scope "${toolDef.requiredScope}".`,
            },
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