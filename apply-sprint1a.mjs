// apply-sprint1a.mjs — Transactional Sprint 1A Patcher (verifies every edit before writing)
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const fileBuffers = new Map();

function readNormalized(relPath) {
  const full = path.join(root, relPath);
  if (!fileBuffers.has(relPath)) {
    const raw = fs.readFileSync(full, 'utf8');
    fileBuffers.set(relPath, {
      hadCrlf: raw.includes('\r\n'),
      content: raw.replace(/\r\n/g, '\n'),
      dirty: false,
    });
  }
  return fileBuffers.get(relPath);
}

function assertReplace(relPath, oldSnippet, newSnippet, label) {
  const rec = readNormalized(relPath);
  const oldNorm = oldSnippet.replace(/\r\n/g, '\n');
  const newNorm = newSnippet.replace(/\r\n/g, '\n');
  const idx = rec.content.indexOf(oldNorm);
  if (idx === -1) {
    throw new Error(`[PATCH FAILED] Could not find target snippet "${label}" in ${relPath}`);
  }
  const secondIdx = rec.content.indexOf(oldNorm, idx + oldNorm.length);
  if (secondIdx !== -1) {
    throw new Error(`[PATCH FAILED] Ambiguous multiple matches for "${label}" in ${relPath}`);
  }
  rec.content = rec.content.slice(0, idx) + newNorm + rec.content.slice(idx + oldNorm.length);
  rec.dirty = true;
}

// 1. Standardize Pyrexx-AI (with hyphen), canonical URLs & Law 1 Option C
assertReplace(
  'AGENTS.md',
  `### Law 1: Full, Unabridged Code Delivery (Zero Truncation)
- **No Partial Snippets:** Never output partial diffs, \`// ... rest unchanged\`, or omitted sections. Every modified or newly created file must be delivered **in full from line 1 to EOF**.`,
  `### Law 1: Deterministic Delivery Format (Full Files + Transactional Node Patcher)
- **New / Heavily Rewritten Files:** Delivered **in full from line 1 to EOF** with zero \`// ... rest unchanged\` placeholders.
- **Surgical Edits on Existing Large Files:** May be delivered via a transactional Node.js \`apply-*.mjs\` exact-match script alongside full files (never fragile raw \`.patch\` unified diffs).`,
  'AGENTS Law 1'
);

assertReplace(
  'README.md',
  `- **MCP Server & Registry Manifest:** [\`github.com/PyrexxAI/midas-mcp\`](https://github.com/PyrexxAI/midas-mcp)
- **TypeScript / React / Next.js SDK:** [\`github.com/PyrexxAI/midas-client\`](https://github.com/PyrexxAI/midas-client)
- **Python SDK (\`httpx\` Sync/Async):** [\`github.com/PyrexxAI/midas-python\`](https://github.com/PyrexxAI/midas-python)`,
  `- **MCP Server & Registry Manifest:** [\`github.com/Pyrexx-AI/midas-mcp\`](https://github.com/Pyrexx-AI/midas-mcp)
- **TypeScript / React / Next.js SDK:** [\`github.com/Pyrexx-AI/midas-client\`](https://github.com/Pyrexx-AI/midas-client)
- **Python SDK (\`httpx\` Sync/Async):** [\`github.com/Pyrexx-AI/midas-python\`](https://github.com/Pyrexx-AI/midas-python)`,
  'README Pyrexx-AI links'
);

assertReplace(
  'GUIDE.md',
  `<button 
  data-town-crier-modal 
  data-key="midas_live_YOUR_KEY"`,
  `<button 
  data-town-crier-modal 
  data-key="midas_pk_YOUR_GONG_KEY"`,
  'GUIDE modal 1 midas_pk_'
);

assertReplace(
  'GUIDE.md',
  `<button 
  data-town-crier-modal 
  data-key="midas_live_YOUR_KEY"
  data-headline="Join Developer Preview"`,
  `<button 
  data-town-crier-modal 
  data-key="midas_pk_YOUR_GONG_KEY"
  data-headline="Join Developer Preview"`,
  'GUIDE modal 2 midas_pk_'
);

assertReplace(
  'INTENT.md',
  `3. **Isomorphic NPM Package (\`@midas/client\`):**`,
  `3. **Isomorphic NPM Package (\`@midas-aem/client\`):**`,
  'INTENT package name'
);

assertReplace(
  'packages/client/package.json',
  `  "name": "@midas-aem/client",
  "mcpName": "io.github.PyrexxAI/midas",`,
  `  "name": "@midas-aem/client",
  "mcpName": "io.github.Pyrexx-AI/midas",`,
  'client package.json mcpName'
);

assertReplace(
  'packages/client/package.json',
  `  "repository": {
    "type": "git",
    "url": "git+https://github.com/PyrexxAI/midas-client.git"
  },
  "bugs": {
    "url": "https://github.com/PyrexxAI/midas-client/issues"
  },`,
  `  "repository": {
    "type": "git",
    "url": "git+https://github.com/Pyrexx-AI/midas-client.git"
  },
  "bugs": {
    "url": "https://github.com/Pyrexx-AI/midas-client/issues"
  },`,
  'client package.json repo URL'
);

assertReplace(
  'packages/python/pyproject.toml',
  `Repository = "https://github.com/PyrexxAI/midas-python"`,
  `Repository = "https://github.com/Pyrexx-AI/midas-python"`,
  'python pyproject repo URL'
);

assertReplace(
  'packages/python/README.md',
  `- **Source Mirror:** [https://github.com/PyrexxAI/midas-python](https://github.com/PyrexxAI/midas-python)`,
  `- **Source Mirror:** [https://github.com/Pyrexx-AI/midas-python](https://github.com/Pyrexx-AI/midas-python)\n\n<!-- mcp-name: io.github.Pyrexx-AI/midas -->`,
  'python README Pyrexx-AI + mcp-name'
);

// 2. Client TS SDK canonical domain defaults + MidasEmbed prop parity
assertReplace(
  'packages/client/src/index.ts',
  `      (typeof process !== 'undefined' ? process.env?.MIDAS_BASE_URL : undefined) ||
      'https://midas-aem.vercel.app';`,
  `      (typeof process !== 'undefined' ? process.env?.MIDAS_BASE_URL : undefined) ||
      'https://midas.pyrexxai.com';`,
  'client index default baseUrl'
);

assertReplace(
  'packages/client/src/cli.ts',
  `  const baseUrl = (flagUrl || process.env.MIDAS_BASE_URL || 'https://midas-aem.vercel.app').replace(/\\/$/, '');`,
  `  const baseUrl = (flagUrl || process.env.MIDAS_BASE_URL || 'https://midas.pyrexxai.com').replace(/\\/$/, '');`,
  'client cli mcp baseUrl'
);

assertReplace(
  'packages/client/src/cli.ts',
  `    const baseUrlInput = await ask(rl, \`\${BOLD}4. Midas Host URL\${RESET} \${DIM}(default: https://midas-aem.vercel.app)\${RESET}: \`);

    const apiKey = apiKeyInput.trim() || 'midas_live_replace_me';
    const pubKey = pubKeyInput.trim() || 'midas_pk_replace_me';
    const gongSlug = gongSlugInput.trim() || 'weekly-alpha';
    const baseUrl = (baseUrlInput.trim() || 'https://midas-aem.vercel.app').replace(/\\/$/, '');`,
  `    const baseUrlInput = await ask(rl, \`\${BOLD}4. Midas Host URL\${RESET} \${DIM}(default: https://midas.pyrexxai.com)\${RESET}: \`);

    const apiKey = apiKeyInput.trim() || 'midas_live_replace_me';
    const pubKey = pubKeyInput.trim() || 'midas_pk_replace_me';
    const gongSlug = gongSlugInput.trim() || 'weekly-alpha';
    const baseUrl = (baseUrlInput.trim() || 'https://midas.pyrexxai.com').replace(/\\/$/, '');`,
  'client cli init baseUrl'
);

assertReplace(
  'packages/client/src/react.tsx',
  `const DEFAULT_BASE_URL = 'https://midas-aem.vercel.app';`,
  `const DEFAULT_BASE_URL = 'https://midas.pyrexxai.com';`,
  'client react default baseUrl'
);

assertReplace(
  'packages/client/src/react.tsx',
  `  showBranding,
  showCount,
  className = '',
}) => {`,
  `  progressiveSteps,
  showBranding,
  showCount,
  onSuccess,
  onError,
  className = '',
}) => {
  const hostRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const onOk = (ev: any) => onSuccess?.(ev?.detail);
    const onErr = (ev: any) => onError?.(ev?.detail);
    el.addEventListener('midas:success', onOk);
    el.addEventListener('midas:error', onErr);
    return () => {
      el.removeEventListener('midas:success', onOk);
      el.removeEventListener('midas:error', onErr);
    };
  }, [onSuccess, onError]);`,
  'client react MidasEmbed event listeners'
);

assertReplace(
  'packages/client/src/react.tsx',
  `  return (
    <div
      data-town-crier-embed
      data-key={apiKey || ''}`,
  `  return (
    <div
      ref={hostRef}
      data-town-crier-embed
      data-key={apiKey || ''}`,
  'client react MidasEmbed ref'
);

assertReplace(
  'packages/client/src/react.tsx',
  `      data-branding={showBranding === false ? 'false' : undefined}
      data-show-count={showCount ? 'true' : undefined}`,
  `      data-progressive-steps={progressiveSteps !== undefined ? String(progressiveSteps) : undefined}
      data-branding={showBranding === false ? 'false' : undefined}
      data-show-count={showCount ? 'true' : undefined}`,
  'client react MidasEmbed progressiveSteps attr'
);

// 3. Server URLs, CORS, Timeout Guard & SSRF ArrayBuffer
assertReplace(
  'server/lib/urls.ts',
  `  if (env.APP_URL) return env.APP_URL.replace(/\\/+$/, '');
  return 'https://midas-aem.vercel.app';`,
  `  if (env.APP_URL) return env.APP_URL.replace(/\\/+$/, '');
  return 'https://midas.pyrexxai.com';`,
  'urls.ts getPublicOrigin canonical domain'
);

assertReplace(
  'server/lib/ssrfGuard.ts',
  `export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: () => Promise<string>;
  json: <T = any>() => Promise<T>;
}`,
  `export interface SafeFetchResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: () => Promise<string>;
  json: <T = any>() => Promise<T>;
  arrayBuffer: () => Promise<ArrayBuffer>;
  buffer: () => Promise<Buffer>;
}`,
  'ssrfGuard SafeFetchResponse interface'
);

assertReplace(
  'server/lib/ssrfGuard.ts',
  `    const textStr = res.bodyBuffer.toString('utf8');
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      headers: res.headers,
      text: async () => textStr,
      json: async () => JSON.parse(textStr),
    };`,
  `    const textStr = res.bodyBuffer.toString('utf8');
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      headers: res.headers,
      text: async () => textStr,
      json: async () => JSON.parse(textStr),
      arrayBuffer: async () =>
        res.bodyBuffer.buffer.slice(res.bodyBuffer.byteOffset, res.bodyBuffer.byteOffset + res.bodyBuffer.byteLength) as ArrayBuffer,
      buffer: async () => res.bodyBuffer,
    };`,
  'ssrfGuard SafeFetchResponse arrayBuffer impl'
);

assertReplace(
  'server/app.ts',
  `    req.path === '/pricing' ||
    req.path === '/deliverability-benchmarks' ||`,
  `    req.path === '/architecture' ||
    req.path === '/overview' ||
    req.path === '/pricing' ||
    req.path === '/deliverability-benchmarks' ||`,
  'app.ts publicWildcardCors architecture & overview'
);

assertReplace(
  'server/middleware/requestTimeoutGuard.middleware.ts',
  `export function requestTimeoutGuard(timeoutMs: number = 15000) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Allow long-running one-time database migration requests to use Vercel's full maxDuration
    if (req.originalUrl.startsWith('/api/admin/migration')) {
      return next();
    }

    const timer = setTimeout(() => {`,
  `export function requestTimeoutGuard(timeoutMs: number = 15000) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Allow long-running one-time database migration requests to use Vercel's full maxDuration
    if (req.originalUrl.startsWith('/api/admin/migration')) {
      return next();
    }

    const effectiveTimeoutMs =
      req.originalUrl.startsWith('/api/ai') ||
      req.originalUrl.includes('/drafts/generate') ||
      req.originalUrl.includes('/generate-draft') ||
      req.originalUrl.includes('/generate-reply-draft') ||
      req.originalUrl.includes('/enrich')
        ? 28000
        : timeoutMs;

    const timer = setTimeout(() => {`,
  'requestTimeoutGuard AI route timeout headroom'
);

assertReplace(
  'server/middleware/requestTimeoutGuard.middleware.ts',
  `    }, timeoutMs);`,
  `    }, effectiveTimeoutMs);`,
  'requestTimeoutGuard setTimeout effectiveTimeoutMs'
);

// 4. Hosted /g/ and /p/ origin exemption under allowedOrigins
assertReplace(
  'server/middleware/apiKeyAuth.middleware.ts',
  `      if (!isOriginAllowed(req, gong.allowedOrigins || [])) {
        return res.status(403).json({
          error: 'Forbidden: Missing or unauthorized Origin for this pinned publishable key',
        });
      }`,
  `      const referer = String(req.headers.referer || '');
      let isHostedMidasPage = false;
      try {
        if (referer) {
          const refUrl = new URL(referer);
          const allowedMidasHosts = new Set<string>(['midas.pyrexxai.com', 'midas-aem.vercel.app']);
          const reqHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(':')[0].toLowerCase();
          if (reqHost) allowedMidasHosts.add(reqHost);
          if (process.env.PUBLIC_APP_URL) allowedMidasHosts.add(new URL(process.env.PUBLIC_APP_URL).hostname.toLowerCase());
          if (process.env.APP_URL) allowedMidasHosts.add(new URL(process.env.APP_URL).hostname.toLowerCase());
          if (
            allowedMidasHosts.has(refUrl.hostname.toLowerCase()) &&
            (refUrl.pathname.startsWith('/g/') || refUrl.pathname.startsWith('/p/'))
          ) {
            isHostedMidasPage = true;
          }
        }
      } catch {}

      if (!isHostedMidasPage && !isOriginAllowed(req, gong.allowedOrigins || [])) {
        return res.status(403).json({
          error: 'Forbidden: Missing or unauthorized Origin for this pinned publishable key',
        });
      }`,
  'apiKeyAuth hosted /g/ origin exemption'
);

// 5. MCP & SEO Routes Updates
assertReplace(
  'server/routes/mcp.routes.ts',
  `          serverInfo: {
            name: 'midas-mcp',
            title: 'MIDAS Autonomous Email & Newsletter MCP Server',
            version: '1.3.2',
          },`,
  `          serverInfo: {
            name: 'midas-mcp',
            title: 'MIDAS Autonomous Email & Newsletter MCP Server',
            version: '1.5.0',
          },`,
  'mcp.routes version 1.5.0'
);

assertReplace(
  'server/routes/seo.routes.ts',
  `import { seoRendererService } from '../services/seoRenderer.service';
import { renderArchitectureHtml, renderOzigiComparisonHtml } from '../services/seoExtensions.service';`,
  `import { seoRendererService } from '../services/seoRenderer.service';`,
  'seo.routes remove seoExtensions import'
);

assertReplace(
  'server/routes/seo.routes.ts',
  `    name: 'io.github.PyrexxAI/midas',
    description: 'Cold email outreach, Town Crier newsletters, Shadow-DOM forms & deliverability telemetry.',
    version: '1.3.2',
    protocolVersion: '2025-06-18',
    homepage: \`\${baseUrl}/docs/mcp-server\`,
    packages: [
      {
        registryType: 'npm',
        identifier: '@midas-aem/client',
        version: '1.3.2',`,
  `    name: 'io.github.Pyrexx-AI/midas',
    description: 'Cold email outreach, Town Crier newsletters, Shadow-DOM forms & deliverability telemetry.',
    version: '1.5.0',
    protocolVersion: '2025-06-18',
    homepage: \`\${baseUrl}/docs/mcp-server\`,
    packages: [
      {
        registryType: 'npm',
        identifier: '@midas-aem/client',
        version: '1.5.0',`,
  'seo.routes mcp.json version & Pyrexx-AI'
);

assertReplace(
  'server/routes/seo.routes.ts',
  `router.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req: Request, res: Response) => {`,
  `router.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-protected-resource/api/mcp'], (req: Request, res: Response) => {`,
  'seo.routes mount PRM api/mcp path'
);

assertReplace(
  'server/routes/seo.routes.ts',
  `router.get('/architecture', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(renderArchitectureHtml(resolveBaseUrl(req)));
});`,
  `router.get('/architecture', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderArchitectureHtml(resolveBaseUrl(req)));
});`,
  'seo.routes architecture method call'
);

assertReplace(
  'server/routes/seo.routes.ts',
  `  const html =
    slug === 'ozigi'
      ? renderOzigiComparisonHtml(baseUrl)
      : seoRendererService.renderComparisonHtml(baseUrl, slug);`,
  `  const html = seoRendererService.renderComparisonHtml(baseUrl, slug);`,
  'seo.routes comparison unified call'
);

// 6. Passive AI Diagnostics (stops Home.tsx from burning LLM credits on mount)
assertReplace(
  'server/services/ai.service.ts',
  `  async testActiveProvider(userId?: string): Promise<{`,
  `  async getPassiveDiagnostics(userId?: string): Promise<{
    configuredProvider: string;
    status: 'HEALTHY' | 'ERROR';
    errorDetail?: string;
  }> {
    const provider = await this.resolveUserProvider(userId);
    try {
      const ok = await provider.isAvailable();
      return {
        configuredProvider: provider.name,
        status: ok ? 'HEALTHY' : 'ERROR',
        ...(ok ? {} : { errorDetail: \`Provider "\${provider.name}" is missing credentials or unreachable.\` }),
      };
    } catch (err: any) {
      return {
        configuredProvider: provider.name,
        status: 'ERROR',
        errorDetail: err?.message || String(err),
      };
    }
  }

  async testActiveProvider(userId?: string): Promise<{`,
  'ai.service getPassiveDiagnostics'
);

assertReplace(
  'server/controllers/ai.controller.ts',
  `export const getAIDiagnostics = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const diagnosticResult = await aiService.testActiveProvider(req.user?.id);
    res.json(diagnosticResult);
  } catch (error) {
    next(error);
  }
};`,
  `export const getAIDiagnostics = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const isPassive = req.query.passive === 'true' || req.query.passive === '1';
    const diagnosticResult = isPassive
      ? await aiService.getPassiveDiagnostics(req.user?.id)
      : await aiService.testActiveProvider(req.user?.id);
    res.json(diagnosticResult);
  } catch (error) {
    next(error);
  }
};`,
  'ai.controller passive diagnostics flag'
);

// 7. Artifact & ESP SSRF-Safe MIME Attachment Fetch + Resend domain_id Tag
assertReplace(
  'server/services/artifact.service.ts',
  `    const slug = this.cleanSlug(input.slug || input.title);
    const attachmentMode = input.attachmentMode === 'MIME_ATTACHMENT' ? 'MIME_ATTACHMENT' : 'LINK';`,
  `    const slug = this.cleanSlug(input.slug || input.title);
    // Restrict MIME_ATTACHMENT to trusted file uploads; external links always resolve as tracked links.
    const attachmentMode = 'LINK';`,
  'artifact.service restrict link MIME_ATTACHMENT'
);

assertReplace(
  'server/services/esp/mailgun.provider.ts',
  `import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { domainService } from '../domain.service';`,
  `import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { domainService } from '../domain.service';
import { safePublicFetch } from '../../lib/ssrfGuard';`,
  'mailgun.provider import safePublicFetch'
);

assertReplace(
  'server/services/esp/mailgun.provider.ts',
  `      for (const att of attachments!) {
        const fileRes = await fetch(att.url, { signal: AbortSignal.timeout(8_000) });
        if (fileRes.ok) {
          const buf = await fileRes.arrayBuffer();
          form.append(
            'attachment',
            new Blob([buf], { type: att.contentType || fileRes.headers.get('content-type') || 'application/octet-stream' }),
            att.filename
          );
        }
      }`,
  `      for (const att of attachments!) {
        const fileRes = await safePublicFetch(att.url, { allowRedirects: true, maxRedirects: 2, timeoutMs: 8_000 });
        if (fileRes.ok) {
          const buf = await fileRes.arrayBuffer();
          const ctHeader = fileRes.headers['content-type'];
          const resolvedType = att.contentType || (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader) || 'application/octet-stream';
          form.append('attachment', new Blob([buf], { type: resolvedType }), att.filename);
        }
      }`,
  'mailgun.provider safePublicFetch attachments'
);

assertReplace(
  'server/services/esp/resend.provider.ts',
  `import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { tryDecrypt } from '../../lib/encryption';`,
  `import { ESPProvider, EspSendPayload, EspSendResult } from './types';
import { tryDecrypt } from '../../lib/encryption';
import { safePublicFetch } from '../../lib/ssrfGuard';`,
  'resend.provider import safePublicFetch'
);

assertReplace(
  'server/services/esp/resend.provider.ts',
  `    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        const fileRes = await fetch(att.url, { signal: AbortSignal.timeout(8_000) });
        if (fileRes.ok) {
          const buf = Buffer.from(await fileRes.arrayBuffer());
          resendAttachments.push({ filename: att.filename, content: buf.toString('base64') });
        }
      }
    }`,
  `    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        const fileRes = await safePublicFetch(att.url, { allowRedirects: true, maxRedirects: 2, timeoutMs: 8_000 });
        if (fileRes.ok) {
          const buf = await fileRes.buffer();
          resendAttachments.push({ filename: att.filename, content: buf.toString('base64') });
        }
      }
    }`,
  'resend.provider safePublicFetch attachments'
);

assertReplace(
  'server/services/esp/resend.provider.ts',
  `        tags: [{ name: 'outbound_email_id', value: outboundEmailId }],`,
  `        tags: [
          { name: 'outbound_email_id', value: outboundEmailId },
          ...(domain.id ? [{ name: 'domain_id', value: domain.id }] : []),
        ],`,
  'resend.provider domain_id tag'
);

// 8. PlanGuard Atomic Subscription Upsert
assertReplace(
  'server/services/billing/planGuard.service.ts',
  `    let sub = await prisma.subscription.findUnique({ where: { userId } });

    if (!sub) {
      sub = await prisma.subscription.create({
        data: { userId, plan: 'SCOUT', status: 'ACTIVE', periodResetAt: new Date() },
      });
    }`,
  `    let sub = await prisma.subscription.upsert({
      where: { userId },
      update: {},
      create: { userId, plan: 'SCOUT', status: 'ACTIVE', periodResetAt: new Date() },
    });`,
  'planGuard atomic subscription upsert'
);

// 9. Dodo fallback public URL
assertReplace(
  'server/services/billing/dodo.service.ts',
  `      'https://midas-aem.vercel.app'`,
  `      'https://midas.pyrexxai.com'`,
  'dodo.service canonical public fallback'
);

// 10. Webhooks: tc_* bounce/complaint suppression + domain health + References split + OOO before CRM webhook
assertReplace(
  'server/services/webhooks.service.ts',
  `    const tags = data.tags;
    let outboundEmailId: string | undefined;
    if (tags && typeof tags === 'object' && !Array.isArray(tags)) {
      outboundEmailId = tags.outbound_email_id;
    } else if (Array.isArray(tags)) {
      outboundEmailId = tags.find((t: any) => t.name === 'outbound_email_id')?.value;
    }

    if (!outboundEmailId) return;

    const eventMap: Record<string, string> = {
      'email.opened': 'opened',
      'email.clicked': 'clicked',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.delivery_delayed': 'failed',
    };

    const mapped = eventMap[eventType];
    if (!mapped) return;

    await this.processDeliverabilityEvent({
      'event-data': {
        event: mapped,
        timestamp: Math.floor(new Date(payload.created_at || Date.now()).getTime() / 1000),
        'user-variables': { outbound_email_id: outboundEmailId },
        'delivery-status': { message: data.bounce?.message || data.reason || eventType },
      },
    });`,
  `    const tags = data.tags;
    let outboundEmailId: string | undefined;
    let domainId: string | undefined;
    if (tags && typeof tags === 'object' && !Array.isArray(tags)) {
      outboundEmailId = tags.outbound_email_id;
      domainId = tags.domain_id;
    } else if (Array.isArray(tags)) {
      outboundEmailId = tags.find((t: any) => t.name === 'outbound_email_id')?.value;
      domainId = tags.find((t: any) => t.name === 'domain_id')?.value;
    }

    if (!outboundEmailId) return;

    const eventMap: Record<string, string> = {
      'email.opened': 'opened',
      'email.clicked': 'clicked',
      'email.bounced': 'bounced',
      'email.complained': 'complained',
      'email.delivery_delayed': 'failed',
    };

    const mapped = eventMap[eventType];
    if (!mapped) return;

    const rawTo = Array.isArray(data.to) ? data.to[0] : data.to;
    const recipient = rawTo ? (String(rawTo).match(/<(.+)>/)?.[1] || String(rawTo)).trim().toLowerCase() : undefined;
    const fromStr = String(data.from || '');
    const fromDomain = fromStr.includes('@') ? (fromStr.match(/@([a-z0-9.-]+)/i)?.[1] || '').toLowerCase() : undefined;

    await this.processDeliverabilityEvent({
      'event-data': {
        event: mapped,
        recipient,
        domain: fromDomain,
        timestamp: Math.floor(new Date(payload.created_at || Date.now()).getTime() / 1000),
        'user-variables': { outbound_email_id: outboundEmailId, ...(domainId ? { domain_id: domainId } : {}) },
        'delivery-status': { message: data.bounce?.message || data.reason || eventType },
      },
    });`,
  'webhooks.service Resend domain_id & recipient propagation'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `    try {
      if (outboundEmailId.startsWith('tc_')) {
        const queueItemId = outboundEmailId.replace(/^tc_/, '');
        const queueItem = await prisma.newsletterQueueItem.findUnique({ where: { id: queueItemId } });
        if (!queueItem) return;

        let resolvedDomainId = eventData['user-variables']?.domain_id;
        if (!resolvedDomainId && eventData.domain) {
          const domain = await prisma.domain.findFirst({ where: { domainName: eventData.domain }, select: { id: true } });
          resolvedDomainId = domain?.id;
        }

        if (eventType === 'bounced' || eventType === 'failed') {
          await prisma.newsletterQueueItem.update({
            where: { id: queueItemId },
            data: { status: 'FAILED', error: eventData['delivery-status']?.message || 'Bounced' },
          });
          await prisma.newsletterRecipient.update({ where: { id: queueItem.recipientId }, data: { status: 'BOUNCED' } });
          await prisma.newsletterQueueItem.deleteMany({ where: { recipientId: queueItem.recipientId, status: 'PENDING' } });
          if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, 'bounce');
        } else if (eventType === 'complained') {
          await prisma.newsletterRecipient.update({ where: { id: queueItem.recipientId }, data: { status: 'UNSUBSCRIBED' } });
          await prisma.newsletterQueueItem.deleteMany({ where: { recipientId: queueItem.recipientId, status: 'PENDING' } });
          if (resolvedDomainId) await this.updateDomainHealth(resolvedDomainId, 'complaint');
        }
        return;
      }`,
  `    try {
      if (outboundEmailId.startsWith('tc_')) {
        const isBounceOrFail = eventType === 'bounced' || eventType === 'failed';
        const isComplaint = eventType === 'complained';
        if (!isBounceOrFail && !isComplaint) return;

        let resolvedDomainId: string | undefined = eventData['user-variables']?.domain_id;
        let resolvedUserId: string | undefined;

        if (!resolvedDomainId && eventData.domain) {
          const dom = await prisma.domain.findFirst({
            where: { domainName: String(eventData.domain).toLowerCase().trim() },
            select: { id: true, userId: true },
          });
          resolvedDomainId = dom?.id;
          resolvedUserId = dom?.userId;
        } else if (resolvedDomainId) {
          const dom = await prisma.domain.findUnique({
            where: { id: resolvedDomainId },
            select: { userId: true },
          });
          resolvedUserId = dom?.userId;
        }

        const recipientEmail = String(eventData.recipient || eventData['recipient-email'] || '').trim().toLowerCase();
        const nextStatus = isBounceOrFail ? 'BOUNCED' : 'UNSUBSCRIBED';
        let targetRecipientId: string | null = null;

        if (outboundEmailId.startsWith('tc_welcome_')) {
          targetRecipientId = outboundEmailId.replace(/^tc_welcome_/, '');
        } else if (outboundEmailId.startsWith('tc_recover_')) {
          const sessionId = outboundEmailId.replace(/^tc_recover_/, '');
          const sess = await prisma.captureSession.findUnique({
            where: { id: sessionId },
            select: { userId: true, email: true },
          });
          if (sess) {
            resolvedUserId = resolvedUserId || sess.userId;
            await prisma.captureSession.update({ where: { id: sessionId }, data: { status: 'SUPPRESSED' } });
            await prisma.newsletterRecipient.updateMany({
              where: { userId: sess.userId, email: sess.email },
              data: { status: nextStatus },
            });
          }
        } else if (
          !outboundEmailId.startsWith('tc_evt_') &&
          !outboundEmailId.startsWith('tc_digest_') &&
          !outboundEmailId.startsWith('tc_preview_') &&
          !outboundEmailId.startsWith('tc_cprev_')
        ) {
          const queueItemId = outboundEmailId.replace(/^tc_/, '');
          const queueItem = await prisma.newsletterQueueItem.findUnique({
            where: { id: queueItemId },
            include: { broadcast: { include: { gong: { include: { dedicatedSender: true } } } } },
          });
          if (queueItem) {
            targetRecipientId = queueItem.recipientId;
            resolvedUserId = resolvedUserId || queueItem.userId;
            resolvedDomainId = resolvedDomainId || queueItem.broadcast?.gong?.dedicatedSender?.domainId || undefined;
            if (isBounceOrFail) {
              await prisma.newsletterQueueItem.update({
                where: { id: queueItemId },
                data: { status: 'FAILED', error: eventData['delivery-status']?.message || 'Bounced' },
              });
            }
          }
        }

        if (targetRecipientId) {
          await prisma.newsletterRecipient.updateMany({
            where: { id: targetRecipientId },
            data: { status: nextStatus },
          });
          await prisma.gongSubscription.updateMany({
            where: { recipientId: targetRecipientId },
            data: { status: 'UNSUBSCRIBED' },
          });
          await prisma.newsletterQueueItem.deleteMany({
            where: { recipientId: targetRecipientId, status: 'PENDING' },
          });
        } else if (
          resolvedUserId &&
          recipientEmail &&
          !outboundEmailId.startsWith('tc_preview_') &&
          !outboundEmailId.startsWith('tc_cprev_') &&
          !outboundEmailId.startsWith('tc_digest_')
        ) {
          const recs = await prisma.newsletterRecipient.findMany({
            where: { userId: resolvedUserId, email: recipientEmail },
            select: { id: true },
          });
          if (recs.length > 0) {
            const recIds = recs.map((r) => r.id);
            await prisma.newsletterRecipient.updateMany({
              where: { id: { in: recIds } },
              data: { status: nextStatus },
            });
            await prisma.gongSubscription.updateMany({
              where: { recipientId: { in: recIds } },
              data: { status: 'UNSUBSCRIBED' },
            });
            await prisma.newsletterQueueItem.deleteMany({
              where: { recipientId: { in: recIds }, status: 'PENDING' },
            });
          }
          await prisma.lead.updateMany({
            where: { userId: resolvedUserId, email: recipientEmail },
            data: { status: nextStatus, outreachStatus: nextStatus },
          });
        }

        if (resolvedDomainId) {
          await this.updateDomainHealth(resolvedDomainId, isBounceOrFail ? 'bounce' : 'complaint', true);
        }
        return;
      }`,
  'webhooks.service comprehensive tc_* bounce/complaint handler'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `  private async updateDomainHealth(domainId: string, _type: 'bounce' | 'complaint') {
    const domain = await prisma.domain.findUnique({ where: { id: domainId } });
    if (!domain) return;

    const [totalSentRaw, bouncedCount, complaintCount] = await Promise.all([
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: { in: ['SENT', 'BOUNCED'] } } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: 'BOUNCED' } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, spamComplaint: true } }),
    ]);

    const totalSent = Math.max(1, totalSentRaw);
    const newBounceRate = Number((bouncedCount / totalSent).toFixed(4));
    const newComplaintRate = Number((complaintCount / totalSent).toFixed(4));`,
  `  private async updateDomainHealth(domainId: string, type: 'bounce' | 'complaint', isTc: boolean = false) {
    const domain = await prisma.domain.findUnique({ where: { id: domainId } });
    if (!domain) return;

    const [totalSentRaw, bouncedCount, complaintCount, tcSentCount] = await Promise.all([
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: { in: ['SENT', 'BOUNCED'] } } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, status: 'BOUNCED' } }),
      prisma.outboundEmail.count({ where: { domainId, isIncoming: false, spamComplaint: true } }),
      isTc ? prisma.newsletterQueueItem.count({ where: { userId: domain.userId, status: { in: ['SENT', 'FAILED'] } } }) : Promise.resolve(0),
    ]);

    const effectiveBounced = isTc
      ? Math.max(bouncedCount, domain.bounceCount + (type === 'bounce' ? 1 : 0))
      : bouncedCount;
    const effectiveComplaints = isTc && type === 'complaint'
      ? Math.max(1, complaintCount + 1)
      : complaintCount;

    const totalSent = Math.max(1, totalSentRaw + (isTc ? tcSentCount : 0));
    const newBounceRate = Number((effectiveBounced / totalSent).toFixed(4));
    const newComplaintRate = Number((effectiveComplaints / totalSent).toFixed(4));`,
  'webhooks.service updateDomainHealth include tc volume'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `        bounceCount: bouncedCount,`,
  `        bounceCount: effectiveBounced,`,
  'webhooks.service persist effectiveBounced'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `      const cleanInReplyTo = rawInReplyTo ? String(rawInReplyTo).replace(/^<|>$/g, '').trim() : null;`,
  `      const refTokens = String(rawInReplyTo || '')
        .split(/[\\s,]+/)
        .map((s) => s.replace(/^<|>$/g, '').trim())
        .filter(Boolean);
      const cleanInReplyTo = refTokens[0] || null;`,
  'webhooks.service tokenize multi-hop References'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `      let originalEmail: any = null;
      if (cleanInReplyTo) {
        originalEmail = await prisma.outboundEmail.findFirst({
          where: { isIncoming: false, OR: [{ messageId: cleanInReplyTo }, { messageId: \`<\${cleanInReplyTo}>\` }] },
          select: { id: true, leadId: true, campaignId: true, userId: true, domainId: true, senderId: true, draftId: true },
        });
      }`,
  `      let originalEmail: any = null;
      if (refTokens.length > 0) {
        const msgIdCandidates = Array.from(new Set([...refTokens, ...refTokens.map((t) => \`<\${t}>\`)]));
        originalEmail = await prisma.outboundEmail.findFirst({
          where: { isIncoming: false, messageId: { in: msgIdCandidates } },
          orderBy: { sentAt: 'desc' },
          select: { id: true, leadId: true, campaignId: true, userId: true, domainId: true, senderId: true, draftId: true },
        });
      }`,
  'webhooks.service lookup candidate Message-IDs'
);

assertReplace(
  'server/services/webhooks.service.ts',
  `      await prisma.outboundEmail.update({ where: { id: originalEmail.id }, data: { repliedAt: new Date() } });

      if (originalEmail.draftId) {
        await prisma.draft.update({ where: { id: originalEmail.draftId }, data: { replyCount: { increment: 1 } } }).catch(() => {});
      }

      const lead = await prisma.lead.update({
        where: { id: originalEmail.leadId },
        data: { outreachStatus: 'REPLIED', status: 'REPLIED' },
      });

      await prisma.leadActivityEvent.create({
        data: {
          leadId: lead.id,
          campaignId: originalEmail.campaignId || null,
          eventType: 'EMAIL_REPLIED',
          metadata: { inboundEmailId: inboundEmail.id, subject, fromAddress: from },
        },
      }).catch(() => {});

      await Promise.allSettled([
        notificationService.create({
          userId: originalEmail.userId,
          title: \`New Reply from \${lead.name}\`,
          message: \`\${subject}: "\${body.slice(0, 90).replace(/\\s+/g, ' ')}..."\`,
          type: 'INBOUND_REPLY',
          link: \`/inbox\`,
          metadata: { leadId: lead.id, emailId: inboundEmail.id },
        }),
        webhookDispatchService.dispatch({
          userId: originalEmail.userId,
          event: 'lead.replied',
          payload: {
            leadId: lead.id,
            leadEmail: lead.email,
            leadName: lead.name,
            campaignId: originalEmail.campaignId || null,
            emailId: inboundEmail.id,
            subject,
            snippet: body.slice(0, 240),
            repliedAt: inboundEmail.sentAt.toISOString(),
          },
        }),
      ]);

      if (originalEmail.campaignId) {
        await sequenceAgentService
          .processInboundTransition(originalEmail.leadId, originalEmail.campaignId, inboundEmail.id, body)
          .catch((err) => {
            logger.error({ err: err?.message }, '[STATE-GRAPH] Transition execution failure');
          });
      } else {
        await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
      }`,
  `      await prisma.outboundEmail.update({ where: { id: originalEmail.id }, data: { repliedAt: new Date() } });

      let detectedIntent: string | null = null;
      if (originalEmail.campaignId) {
        await sequenceAgentService
          .processInboundTransition(originalEmail.leadId, originalEmail.campaignId, inboundEmail.id, body)
          .catch((err) => {
            logger.error({ err: err?.message }, '[STATE-GRAPH] Transition execution failure');
          });
        const refreshed = await prisma.outboundEmail.findUnique({
          where: { id: inboundEmail.id },
          select: { intent: true },
        });
        detectedIntent = refreshed?.intent || null;
      }

      if (detectedIntent === 'OUT_OF_OFFICE') {
        const oooLead = await prisma.lead.findUnique({ where: { id: originalEmail.leadId } });
        if (oooLead) {
          notificationService.create({
            userId: originalEmail.userId,
            title: \`Out-of-Office Auto-Freeze: \${oooLead.name}\`,
            message: \`Sequence paused automatically until prospect returns.\`,
            type: 'INFO',
            link: '/inbox',
            metadata: { leadId: oooLead.id, emailId: inboundEmail.id, intent: 'OUT_OF_OFFICE' },
          }).catch(() => {});
        }
        return;
      }

      if (originalEmail.draftId) {
        await prisma.draft.update({ where: { id: originalEmail.draftId }, data: { replyCount: { increment: 1 } } }).catch(() => {});
      }

      const lead =
        detectedIntent === 'UNSUBSCRIBE_REQUEST'
          ? await prisma.lead.findUnique({ where: { id: originalEmail.leadId } })
          : await prisma.lead.update({
              where: { id: originalEmail.leadId },
              data: { outreachStatus: 'REPLIED', status: 'REPLIED' },
            });

      if (!lead) return;

      if (!originalEmail.campaignId) {
        await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
      }

      await prisma.leadActivityEvent.create({
        data: {
          leadId: lead.id,
          campaignId: originalEmail.campaignId || null,
          eventType: 'EMAIL_REPLIED',
          metadata: { inboundEmailId: inboundEmail.id, subject, fromAddress: from, intent: detectedIntent },
        },
      }).catch(() => {});

      await Promise.allSettled([
        notificationService.create({
          userId: originalEmail.userId,
          title: \`New Reply from \${lead.name}\`,
          message: \`\${subject}: "\${body.slice(0, 90).replace(/\\s+/g, ' ')}..."\`,
          type: 'INBOUND_REPLY',
          link: \`/inbox\`,
          metadata: { leadId: lead.id, emailId: inboundEmail.id },
        }),
        webhookDispatchService.dispatch({
          userId: originalEmail.userId,
          event: 'lead.replied',
          payload: {
            leadId: lead.id,
            leadEmail: lead.email,
            leadName: lead.name,
            campaignId: originalEmail.campaignId || null,
            emailId: inboundEmail.id,
            subject,
            intent: detectedIntent,
            snippet: body.slice(0, 240),
            repliedAt: inboundEmail.sentAt.toISOString(),
          },
        }),
      ]);`,
  'webhooks.service OOO pre-classification before REPLIED webhook'
);

// 11. EmailQueue UTC quota + decrement + transient retry backoff
assertReplace(
  'server/services/emailQueue.service.ts',
  `  private async isOverUserSendLimit(userId: string): Promise<boolean> {
    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    if (!settings?.sendLimit || !settings?.sendPeriod) return false;

    const periodStart = new Date();
    if (settings.sendPeriod === 'hour') {
      periodStart.setMinutes(0, 0, 0);
    } else {
      periodStart.setHours(0, 0, 0, 0);
    }

    const sentInPeriod = await prisma.outboundEmail.count({
      where: { userId, isIncoming: false, sentAt: { gte: periodStart } },
    });

    return sentInPeriod >= settings.sendLimit;
  }`,
  `  private async getRemainingUserSendQuota(userId: string): Promise<number> {
    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    if (!settings?.sendLimit || !settings?.sendPeriod) return Number.MAX_SAFE_INTEGER;

    const periodStart = new Date();
    if (settings.sendPeriod === 'hour') {
      periodStart.setUTCMinutes(0, 0, 0);
    } else {
      periodStart.setUTCHours(0, 0, 0, 0);
    }

    const sentInPeriod = await prisma.outboundEmail.count({
      where: { userId, isIncoming: false, sentAt: { gte: periodStart } },
    });

    return Math.max(0, settings.sendLimit - sentInPeriod);
  }`,
  'emailQueue getRemainingUserSendQuota UTC'
);

assertReplace(
  'server/services/emailQueue.service.ts',
  `    const userLimitCache = new Map<string, boolean>();`,
  `    const userRemainingLimitCache = new Map<string, number>();`,
  'emailQueue userRemainingLimitCache'
);

assertReplace(
  'server/services/emailQueue.service.ts',
  `            if (!userLimitCache.has(pending.userId)) {
              userLimitCache.set(pending.userId, await this.isOverUserSendLimit(pending.userId));
            }
            if (userLimitCache.get(pending.userId)) {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 60 * 60 * 1000) },
              });
              summary.deferred++;
              continue;
            }`,
  `            if (!userRemainingLimitCache.has(pending.userId)) {
              userRemainingLimitCache.set(pending.userId, await this.getRemainingUserSendQuota(pending.userId));
            }
            if ((userRemainingLimitCache.get(pending.userId) ?? 0) <= 0) {
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'PENDING', scheduledAt: new Date(Date.now() + 60 * 60 * 1000) },
              });
              summary.deferred++;
              continue;
            }`,
  'emailQueue check remaining user quota'
);

assertReplace(
  'server/services/emailQueue.service.ts',
  `              await prisma.pendingEmail.delete({ where: { id: pending.id } });
              summary.sent++;`,
  `              userRemainingLimitCache.set(
                pending.userId,
                Math.max(0, (userRemainingLimitCache.get(pending.userId) ?? 1) - 1)
              );
              await prisma.pendingEmail.delete({ where: { id: pending.id } });
              summary.sent++;`,
  'emailQueue decrement remaining user quota'
);

assertReplace(
  'server/services/emailQueue.service.ts',
  `          } catch (error: any) {
            summary.failed++;
            logger.error({ error: error.message, pendingId: pending.id }, 'Queue processing failed for email');
            await prisma.pendingEmail.update({
              where: { id: pending.id },
              data: { status: 'FAILED', error: error.message },
            });
          }`,
  `          } catch (error: any) {
            const errMsg = error?.message || 'Unknown send failure';
            const isTransient = /\\b(429|500|502|503|504)\\b|timeout|timed out|ECONNRESET|ETIMEDOUT|fetch failed/i.test(errMsg);
            const match = String(pending.error || '').match(/^\\[retry:(\\d+)\\]/);
            const prevRetries = match ? parseInt(match[1], 10) : 0;

            if (isTransient && prevRetries < 2) {
              const nextRetry = prevRetries + 1;
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: {
                  status: 'PENDING',
                  scheduledAt: new Date(Date.now() + nextRetry * 5 * 60 * 1000),
                  error: \`[retry:\${nextRetry}] \${errMsg}\`,
                },
              });
              summary.deferred++;
              logger.warn({ error: errMsg, pendingId: pending.id, nextRetry }, 'Transient send error — scheduled retry');
            } else {
              summary.failed++;
              logger.error({ error: errMsg, pendingId: pending.id }, 'Queue processing failed for email');
              await prisma.pendingEmail.update({
                where: { id: pending.id },
                data: { status: 'FAILED', error: errMsg },
              });
            }
          }`,
  'emailQueue transient ESP retry backoff'
);

// 12. NewsletterQueue Broadcast Failed Status & Accurate Completion Notification
assertReplace(
  'server/services/newsletterQueue.service.ts',
  `            if (remaining === 0) {
              await prisma.newsletterBroadcast.update({
                where: { id: item.broadcastId },
                data: { status: 'COMPLETED' },
              });

              notificationService.create({
                userId: item.userId,
                title: 'Newsletter Broadcast Completed',
                message: \`"\${item.broadcast.subject}" has finished sending to all queued subscribers.\`,
                type: 'SUCCESS',
                link: '/town-crier',
              }).catch(() => {});
            } else {`,
  `            if (remaining === 0) {
              const [sentCount, failedCount] = await Promise.all([
                prisma.newsletterQueueItem.count({ where: { broadcastId: item.broadcastId, status: 'SENT' } }),
                prisma.newsletterQueueItem.count({ where: { broadcastId: item.broadcastId, status: 'FAILED' } }),
              ]);
              const finalStatus = sentCount === 0 && failedCount > 0 ? 'FAILED' : 'COMPLETED';

              await prisma.newsletterBroadcast.update({
                where: { id: item.broadcastId },
                data: { status: finalStatus },
              });

              notificationService.create({
                userId: item.userId,
                title: finalStatus === 'FAILED' ? 'Newsletter Broadcast Failed' : 'Newsletter Broadcast Completed',
                message:
                  failedCount > 0
                    ? \`"\${item.broadcast.subject}" finished: \${sentCount} sent, \${failedCount} failed.\`
                    : \`"\${item.broadcast.subject}" has finished sending to all \${sentCount} subscriber(s).\`,
                type: finalStatus === 'FAILED' ? 'URGENT' : failedCount > 0 ? 'WARNING' : 'SUCCESS',
                link: '/town-crier',
              }).catch(() => {});
            } else {`,
  'newsletterQueue accurate final broadcast status'
);

// 13. Collaborator Owner Attribution Fixes (Campaign Controllers & Reconciler)
assertReplace(
  'server/services/queueReconciliation.service.ts',
  `  if (!campaign) throw new Error('Campaign not found');

  let initialDraft = campaign.drafts.find(d => d.useCase === 'initial') || campaign.drafts[0];`,
  `  if (!campaign) throw new Error('Campaign not found');
  const ownerId = campaign.userId || userId;

  let initialDraft = campaign.drafts.find(d => d.useCase === 'initial') || campaign.drafts[0];`,
  'reconciler ownerId declaration'
);

assertReplace(
  'server/services/queueReconciliation.service.ts',
  `    initialDraft = await prisma.draft.create({
      data: {
        userId,`,
  `    initialDraft = await prisma.draft.create({
      data: {
        userId: ownerId,`,
  'reconciler default draft userId'
);

assertReplace(
  'server/services/queueReconciliation.service.ts',
  `      await prisma.pendingEmail.create({
        data: {
          userId,`,
  `      await prisma.pendingEmail.create({
        data: {
          userId: ownerId,`,
  'reconciler initial pendingEmail userId'
);

assertReplace(
  'server/services/queueReconciliation.service.ts',
  `            await prisma.pendingEmail.create({
              data: {
                userId,`,
  `            await prisma.pendingEmail.create({
              data: {
                userId: ownerId,`,
  'reconciler followup pendingEmail userId'
);

assertReplace(
  'server/controllers/campaign/campaign.collab.controller.ts',
  `    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    // SECURITY: Leads a user adds must belong to that user (prevents cross-tenant IDOR).
    const claimResult = await prisma.lead.updateMany({
      where: { id: { in: leadIds }, userId },
      data: { campaignId: id, outreachStatus: 'PENDING' },
    });`,
  `    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });
    const ownerId = campaign.userId;
    const allowedLeadOwners = Array.from(new Set([ownerId, userId]));

    // SECURITY: Only leads belonging to the campaign owner or acting collaborator may be attached.
    const claimResult = await prisma.lead.updateMany({
      where: { id: { in: leadIds }, userId: { in: allowedLeadOwners } },
      data: { campaignId: id, outreachStatus: 'PENDING' },
    });`,
  'collab addLeadsToCampaign ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.collab.controller.ts',
  `    const reconciliation = await reconcileCampaignQueue(id, userId);`,
  `    const reconciliation = await reconcileCampaignQueue(id, ownerId);`,
  'collab reconcile with ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.collab.controller.ts',
  `export const addSenderToCampaign = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const userId = req.user!.id;
    const { senderId } = req.body;

    const sender = await prisma.sender.findFirst({ where: { id: senderId, userId } });
    if (!sender) return res.status(404).json({ error: 'Sender not found on your account' });`,
  `export const addSenderToCampaign = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const { senderId } = req.body;

    const sender = await prisma.sender.findFirst({ where: { id: senderId, userId: ownerId } });
    if (!sender) return res.status(404).json({ error: 'Sender not found on the campaign owner workspace' });`,
  'collab addSenderToCampaign ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.queue.controller.ts',
  `export const resumeCampaign = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const userId = req.user!.id;

    const updated = await prisma.campaign.update({
      where: { id },
      data: { status: 'ACTIVE' },
    });

    const reconciliation = await reconcileCampaignQueue(id, userId);`,
  `export const resumeCampaign = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;

    const updated = await prisma.campaign.update({
      where: { id },
      data: { status: 'ACTIVE' },
    });

    const reconciliation = await reconcileCampaignQueue(id, ownerId);`,
  'queue resumeCampaign ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.queue.controller.ts',
  `export const reconcileQueueEndpoint = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const userId = req.user!.id;
    const result = await reconcileCampaignQueue(id, userId);`,
  `export const reconcileQueueEndpoint = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const result = await reconcileCampaignQueue(id, ownerId);`,
  'queue reconcileQueueEndpoint ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.queue.controller.ts',
  `export const dispatchCampaignNow = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const userId = req.user!.id;
    await reconcileCampaignQueue(id, userId);`,
  `export const dispatchCampaignNow = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    await reconcileCampaignQueue(id, ownerId);`,
  'queue dispatchCampaignNow ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `import { AuthRequest } from '../../middleware/auth.middleware';`,
  `import { AuthRequest } from '../../middleware/auth.middleware';
import { CampaignRequest } from '../../middleware/campaignAccess.middleware';`,
  'drafts controller import CampaignRequest'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `export const createCustomDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const { subject, body } = req.body;
    const draft = await prisma.draft.create({
      data: {
        userId: req.user!.id,`,
  `export const createCustomDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const ownerId = req.campaign?.userId || req.user!.id;
    const { subject, body } = req.body;
    const draft = await prisma.draft.create({
      data: {
        userId: ownerId,`,
  'drafts createCustomDraft ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `    const draft = await prisma.draft.create({
      data: {
        userId: req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'initial',
      },
    });`,
  `    const draft = await prisma.draft.create({
      data: {
        userId: campaign.userId || req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'initial',
      },
    });`,
  'drafts generateCampaignDraft ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `    const draft = await prisma.draft.create({
      data: {
        userId: req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'followup',
        stepNumber: stepNum,
      },
    });`,
  `    const draft = await prisma.draft.create({
      data: {
        userId: campaign.userId || req.user!.id,
        campaignId,
        subject: draftData.subject,
        body: draftData.body,
        tone: 'professional',
        useCase: 'followup',
        stepNumber: stepNum,
      },
    });`,
  'drafts generateStepDraft ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `export const gradeCampaignDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;`,
  `export const gradeCampaignDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.campaign?.userId || req.user!.id;`,
  'drafts gradeCampaignDraft ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `export const sendCampaignDraftPreviewToSelf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const userEmail = req.user!.email;`,
  `export const sendCampaignDraftPreviewToSelf = async (req: CampaignRequest, res: Response) => {
  try {
    const userId = req.campaign?.userId || req.user!.id;
    const userEmail = req.user!.email;`,
  'drafts sendCampaignDraftPreviewToSelf ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.drafts.controller.ts',
  `    const savedDraft = await prisma.draft.create({
      data: {
        userId,
        leadId,`,
  `    const savedDraft = await prisma.draft.create({
      data: {
        userId: campaign?.userId || userId,
        leadId,`,
  'drafts generateReplyDraft ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.leads.controller.ts',
  `export const sendScheduledEmailNow = async (req: CampaignRequest, res: Response) => {
  try {
    const campaignId = req.params.campaignId as string;
    const pendingId = req.params.pendingId as string;
    const userId = req.user!.id;`,
  `export const sendScheduledEmailNow = async (req: CampaignRequest, res: Response) => {
  try {
    const campaignId = req.params.campaignId as string;
    const pendingId = req.params.pendingId as string;
    const userId = req.campaign?.userId || req.user!.id;`,
  'campaign.leads sendScheduledEmailNow ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.leads.controller.ts',
  `export const sendLeadEmail = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const userId = req.user!.id;`,
  `export const sendLeadEmail = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const userId = req.campaign?.userId || req.user!.id;`,
  'campaign.leads sendLeadEmail ownerId'
);

assertReplace(
  'server/controllers/campaign/campaign.leads.controller.ts',
  `export const sendReplyDraft = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const { subject, body } = req.body;
    const userId = req.user!.id;`,
  `export const sendReplyDraft = async (req: CampaignRequest, res: Response, next: NextFunction) => {
  try {
    const campaignId = req.params.campaignId as string;
    const leadId = req.params.leadId as string;
    const { subject, body } = req.body;
    const userId = req.campaign?.userId || req.user!.id;`,
  'campaign.leads sendReplyDraft ownerId'
);

// 14. Campaign Core Analytics (Exclude OOO from replyCount + Full Drilldown Lead IDs)
assertReplace(
  'server/controllers/campaign/campaign.core.controller.ts',
  `    const [queuedCount, sentCount, openedCount, clickedCount, replyCount, bounceCount, unsubscribedCount] = await Promise.all([
      prisma.pendingEmail.count({ where: { campaignId: id, status: 'PENDING' } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, openedAt: { not: null } } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, clickedAt: { not: null } } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: true } }),
      prisma.outboundEmail.count({ where: { campaignId: id, status: 'BOUNCED' } }),
      prisma.lead.count({ where: { campaignId: id, status: 'UNSUBSCRIBED' } }),
    ]);

    const totalLeads = campaign.leads.length;
    const contactedCount = campaign.leads.filter(l => l.outreachStatus === 'SENT' || l.status === 'CONTACTED' || l.status === 'REPLIED').length;

    const analytics = {
      totalLeads,
      contactedCount,
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      replyCount,
      bounceCount,
      unsubscribedCount,
      openRate: sentCount > 0 ? Math.round((openedCount / sentCount) * 100) : 0,
      clickRate: sentCount > 0 ? Math.round((clickedCount / sentCount) * 100) : 0,
      replyRate: sentCount > 0 ? Math.round((replyCount / sentCount) * 100) : 0,
      bounceRate: sentCount > 0 ? Number(((bounceCount / sentCount) * 100).toFixed(1)) : 0,
    };`,
  `    const [
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      replyCount,
      bounceCount,
      unsubscribedCount,
      openedLeads,
      clickedLeads,
      repliedLeads,
    ] = await Promise.all([
      prisma.pendingEmail.count({ where: { campaignId: id, status: 'PENDING' } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, openedAt: { not: null } } }),
      prisma.outboundEmail.count({ where: { campaignId: id, isIncoming: false, clickedAt: { not: null } } }),
      prisma.outboundEmail.count({
        where: { campaignId: id, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
      }),
      prisma.outboundEmail.count({ where: { campaignId: id, status: 'BOUNCED' } }),
      prisma.lead.count({ where: { campaignId: id, status: 'UNSUBSCRIBED' } }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: false, openedAt: { not: null } },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: false, clickedAt: { not: null } },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
      prisma.outboundEmail.findMany({
        where: { campaignId: id, isIncoming: true, OR: [{ intent: null }, { intent: { not: 'OUT_OF_OFFICE' } }] },
        distinct: ['leadId'],
        select: { leadId: true },
      }),
    ]);

    const totalLeads = campaign.leads.length;
    const contactedCount = campaign.leads.filter(l => l.outreachStatus === 'SENT' || l.status === 'CONTACTED' || l.status === 'REPLIED').length;

    const analytics = {
      totalLeads,
      contactedCount,
      queuedCount,
      sentCount,
      openedCount,
      clickedCount,
      replyCount,
      bounceCount,
      unsubscribedCount,
      openedLeadIds: openedLeads.map((r) => r.leadId),
      clickedLeadIds: clickedLeads.map((r) => r.leadId),
      repliedLeadIds: repliedLeads.map((r) => r.leadId),
      openRate: sentCount > 0 ? Math.round((openedCount / sentCount) * 100) : 0,
      clickRate: sentCount > 0 ? Math.round((clickedCount / sentCount) * 100) : 0,
      replyRate: sentCount > 0 ? Math.round((replyCount / sentCount) * 100) : 0,
      bounceRate: sentCount > 0 ? Number(((bounceCount / sentCount) * 100).toFixed(1)) : 0,
    };`,
  'campaign.core non-OOO replyCount & full drilldown lead IDs'
);

// 15. Inbox Controller: Include OOO_FROZEN Leads
assertReplace(
  'server/controllers/inbox.controller.ts',
  `    const activeThreads = await prisma.lead.findMany({
      where: {
        userId,
        OR: [{ status: 'REPLIED' }, { status: 'CONTACTED' }],
        sentEmails: emailFilter || { some: {} },
      },`,
  `    const activeThreads = await prisma.lead.findMany({
      where: {
        userId,
        OR: [
          { status: 'REPLIED' },
          { status: 'CONTACTED' },
          { status: 'FOLLOW_UP', outreachStatus: 'OOO_FROZEN' },
        ],
        sentEmails: emailFilter || { some: {} },
      },`,
  'inbox.controller include OOO_FROZEN threads'
);

// 16. Public Town Crier Routes: widget.js Next.js proxy sync + /config & /count midas_live_ + HTML /recover/:token
assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `import {
  requireApiKey,
  requirePublishableOrApiKey,
  requireApiKeyScope,
  ApiKeyRequest,
} from '../../middleware/apiKeyAuth.middleware';`,
  `import { verifyApiKey } from '../../lib/apiKeys';
import {
  requireApiKey,
  requirePublishableOrApiKey,
  requireApiKeyScope,
  ApiKeyRequest,
} from '../../middleware/apiKeyAuth.middleware';`,
  'townCrier.public import verifyApiKey'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `  async function fetchRemoteGongConfig(key, gongId) {
    if (!key && !gongId) return null;
    var cacheKey = String(key || gongId);
    if (configCache[cacheKey]) return configCache[cacheKey];
    try {
      var target = encodeURIComponent((key && key.indexOf('midas_pk_') === 0) ? key : (gongId || 'default'));
      var res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/config', {
        headers: key ? { 'Authorization': 'Bearer ' + key } : {}
      });
      if (!res.ok) return null;
      var data = await res.json();
      configCache[cacheKey] = data;
      return data;
    } catch (e) {
      return null;
    }
  }`,
  `  async function fetchRemoteGongConfig(key, gongId, endpoint) {
    if (!key && !gongId && !endpoint) return null;
    var cacheKey = String(key || gongId || endpoint);
    if (configCache[cacheKey]) return configCache[cacheKey];
    try {
      if (!key && endpoint && endpoint.indexOf('/') === 0) {
        var proxyUrl = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'action=config' + (gongId ? '&gong=' + encodeURIComponent(gongId) : '');
        var pRes = await fetch(proxyUrl);
        if (!pRes.ok) return null;
        var pData = await pRes.json();
        configCache[cacheKey] = pData;
        return pData;
      }
      var target = encodeURIComponent((key && key.indexOf('midas_pk_') === 0) ? key : (gongId || 'default'));
      var res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/config', {
        headers: key ? { 'Authorization': 'Bearer ' + key } : {}
      });
      if (!res.ok) return null;
      var data = await res.json();
      configCache[cacheKey] = data;
      return data;
    } catch (e) {
      return null;
    }
  }`,
  'widget.js fetchRemoteGongConfig Next proxy fallback'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `  window.TownCrier.capturePartial = async function(options) {
    if (!options || !options.email || !isValidEmail(options.email)) return;
    if (!options.apiKey && !options.captureEndpoint) return;
    var endpoint = options.captureEndpoint || (defaultBackend + '/api/public/town-crier/capture-partial');
    var mergedMeta = Object.assign({}, collectUtmAndReferrer(), options.metadata || {});
    try {
      await fetch(endpoint, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + (options.apiKey || '')
        },
        body: JSON.stringify({
          email: options.email,
          gongId: options.gongId || options.gong || undefined,
          clientToken: options.clientToken,
          _hp: options._hp || undefined,
          partialData: Object.assign({}, mergedMeta, {
            name: options.name || undefined,
            cadence: options.cadence || undefined
          })
        })
      });
    } catch (e) {}
  };`,
  `  window.TownCrier.capturePartial = async function(options) {
    if (!options || !options.email || !isValidEmail(options.email)) return;
    if (!options.apiKey && !options.captureEndpoint) return;
    var endpoint = options.captureEndpoint || (defaultBackend + '/api/public/town-crier/capture-partial');
    var mergedMeta = Object.assign({}, collectUtmAndReferrer(), options.metadata || {});
    try {
      await fetch(endpoint, {
        method: 'POST',
        keepalive: true,
        headers: Object.assign(
          { 'Content-Type': 'application/json', 'x-midas-action': 'capture-partial' },
          options.apiKey ? { 'Authorization': 'Bearer ' + options.apiKey } : {}
        ),
        body: JSON.stringify({
          _action: 'capture-partial',
          email: options.email,
          gongId: options.gongId || options.gong || undefined,
          clientToken: options.clientToken,
          _hp: options._hp || undefined,
          partialData: Object.assign({}, mergedMeta, {
            name: options.name || undefined,
            cadence: options.cadence || undefined
          })
        })
      });
    } catch (e) {}
  };`,
  'widget.js capturePartial Next proxy support'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `      return {
        apiKey: options.apiKey,
        gongId: options.gongId,
        clientToken: clientToken,`,
  `      return {
        apiKey: options.apiKey,
        captureEndpoint: (!options.apiKey && options.endpoint && options.endpoint.indexOf('/') === 0) ? options.endpoint : undefined,
        gongId: options.gongId,
        clientToken: clientToken,`,
  'widget.js wireEmailHelperAndCapture captureEndpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `  async function hydrateReaderCount(apiKey, gongId, targetEl, prefixText) {
    if (!apiKey && !gongId) return;
    try {
      var target = encodeURIComponent((apiKey && apiKey.indexOf('midas_pk_') === 0) ? apiKey : (gongId || 'default'));
      var res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/count', {
        headers: apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {}
      });`,
  `  async function hydrateReaderCount(apiKey, gongId, targetEl, prefixText, endpoint) {
    if (!apiKey && !gongId && !endpoint) return;
    try {
      var res;
      if (!apiKey && endpoint && endpoint.indexOf('/') === 0) {
        var proxyCountUrl = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'action=count' + (gongId ? '&gong=' + encodeURIComponent(gongId) : '');
        res = await fetch(proxyCountUrl);
      } else {
        var target = encodeURIComponent((apiKey && apiKey.indexOf('midas_pk_') === 0) ? apiKey : (gongId || 'default'));
        res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/count', {
          headers: apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {}
        });
      }`,
  'widget.js hydrateReaderCount Next proxy fallback'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `    var key = options.apiKey || options.key || '';
    var gongId = options.gongId || options.gong || '';
    var remoteCfg = await fetchRemoteGongConfig(key, gongId);`,
  `    var key = options.apiKey || options.key || '';
    var gongId = options.gongId || options.gong || '';
    var remoteCfg = await fetchRemoteGongConfig(key, gongId, options.endpoint);`,
  'widget.js openModal fetchRemoteGongConfig endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `    if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '');`,
  `    if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '', endpoint);`,
  'widget.js openModal hydrateReaderCount endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `    var helper = wireEmailHelperAndCapture(shadow, {
      apiKey: key,
      gongId: gongId,
      getCadence: function() { return chosenCadence; }
    });`,
  `    var helper = wireEmailHelperAndCapture(shadow, {
      apiKey: key,
      endpoint: options.endpoint,
      gongId: gongId,
      getCadence: function() { return chosenCadence; }
    });`,
  'widget.js openModal wireEmailHelperAndCapture endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `      var key = el.getAttribute('data-key') || '';
      var gongId = el.getAttribute('data-gong') || el.getAttribute('data-gong-id') || '';
      var remoteCfg = await fetchRemoteGongConfig(key, gongId);`,
  `      var key = el.getAttribute('data-key') || '';
      var gongId = el.getAttribute('data-gong') || el.getAttribute('data-gong-id') || '';
      var inlineEndpoint = el.getAttribute('data-endpoint') || undefined;
      var remoteCfg = await fetchRemoteGongConfig(key, gongId, inlineEndpoint);`,
  'widget.js inline fetchRemoteGongConfig endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `      if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '');`,
  `      if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '', inlineEndpoint);`,
  'widget.js inline hydrateReaderCount endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `      var helper = wireEmailHelperAndCapture(shadow, {
        apiKey: key,
        gongId: gongId,
        getCadence: function() { return chosenCadence; }
      });`,
  `      var helper = wireEmailHelperAndCapture(shadow, {
        apiKey: key,
        endpoint: inlineEndpoint,
        gongId: gongId,
        getCadence: function() { return chosenCadence; }
      });`,
  'widget.js inline wireEmailHelperAndCapture endpoint'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `        form.onsubmit = async function(e) {`,
  `        form.onsubmit = async function(e) {`,
  'noop check'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `        try {
          await window.TownCrier.subscribe({
            endpoint: endpoint,
            apiKey: key,
            email: emailVal,
            name: nameVal,
            cadence: chosenCadence,
            gongId: gongId || undefined,
            captureSessionToken: helper.clientToken,
            _hp: hpEl ? hpEl.value : undefined,
            metadata: Object.keys(meta).length ? meta : undefined,
            tags: tags
          });
          form.style.display = 'none';
          shadow.querySelector('#tc-ok').style.display = 'block';
          if (redirectUrl) setTimeout(function() { window.location.href = redirectUrl; }, 650);
        } catch (err) {
          errEl.innerText = err.message || 'Subscription failed';
          errEl.style.display = 'block';
        }`,
  `        try {
          var subRes = await window.TownCrier.subscribe({
            endpoint: endpoint,
            apiKey: key,
            email: emailVal,
            name: nameVal,
            cadence: chosenCadence,
            gongId: gongId || undefined,
            captureSessionToken: helper.clientToken,
            _hp: hpEl ? hpEl.value : undefined,
            metadata: Object.keys(meta).length ? meta : undefined,
            tags: tags
          });
          form.style.display = 'none';
          shadow.querySelector('#tc-ok').style.display = 'block';
          el.dispatchEvent(new CustomEvent('midas:success', { detail: subRes }));
          if (redirectUrl) setTimeout(function() { window.location.href = redirectUrl; }, 650);
        } catch (err) {
          errEl.innerText = err.message || 'Subscription failed';
          errEl.style.display = 'block';
          el.dispatchEvent(new CustomEvent('midas:error', { detail: err }));
        }`,
  'widget.js inline MidasEmbed custom events'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `router.get('/gongs/:identifier/config', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const identifier = decodeURIComponent(req.params.identifier || '').trim();
    const pk = authHeader.startsWith('Bearer midas_pk_')
      ? authHeader.replace(/^Bearer\\s+/i, '').trim()
      : identifier.startsWith('midas_pk_')
      ? identifier
      : null;

    if (!pk) {
      return res.status(401).json({ error: 'Publishable key (midas_pk_) required' });
    }

    const gong = await prisma.gong.findUnique({
      where: { publishableKey: pk },`,
  `async function resolveSecretKeyUserId(authHeader: string): Promise<string | null> {
  if (!authHeader.startsWith('Bearer midas_live_') && !authHeader.startsWith('Bearer tc_live_')) return null;
  const rawKey = authHeader.replace(/^Bearer\\s+/i, '').trim();
  const prefix = rawKey.startsWith('midas_live_') ? rawKey.slice(0, 19) : rawKey.slice(0, 16);
  const keyRecord = await prisma.apiKey.findFirst({ where: { keyPrefix: prefix, revokedAt: null } });
  if (!keyRecord || !verifyApiKey(rawKey, keyRecord.keyHash)) return null;
  return keyRecord.userId;
}

router.get('/gongs/:identifier/config', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const identifier = decodeURIComponent(req.params.identifier || '').trim();
    const pk = authHeader.startsWith('Bearer midas_pk_')
      ? authHeader.replace(/^Bearer\\s+/i, '').trim()
      : identifier.startsWith('midas_pk_')
      ? identifier
      : null;

    let gong: any = null;
    if (pk) {
      gong = await prisma.gong.findUnique({
        where: { publishableKey: pk },`,
  'townCrier.public config support midas_live_ 1'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `        cartRecoveryEnabled: true,
      },
    });

    if (!gong) return res.status(404).json({ error: 'Gong configuration not found' });`,
  `        cartRecoveryEnabled: true,
      },
      });
    } else {
      const secretUserId = await resolveSecretKeyUserId(authHeader);
      if (!secretUserId) {
        return res.status(401).json({ error: 'Publishable key (midas_pk_) or secret key required' });
      }
      gong = await prisma.gong.findFirst({
        where: { userId: secretUserId, OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
        select: {
          slug: true,
          name: true,
          cadence: true,
          themeMode: true,
          accentColor: true,
          bgColor: true,
          textColor: true,
          buttonTextColor: true,
          headline: true,
          subheadline: true,
          buttonText: true,
          showMidasBranding: true,
          cartRecoveryEnabled: true,
        },
      });
    }

    if (!gong) return res.status(404).json({ error: 'Gong configuration not found' });`,
  'townCrier.public config support midas_live_ 2'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `    if (authHeader.startsWith('Bearer midas_pk_')) {
      const pk = authHeader.replace(/^Bearer\\s+/i, '').trim();
      gong = await prisma.gong.findUnique({ where: { publishableKey: pk }, select: { id: true, slug: true, name: true } });
    } else if (identifier.startsWith('midas_pk_')) {
      gong = await prisma.gong.findUnique({ where: { publishableKey: identifier }, select: { id: true, slug: true, name: true } });
    }`,
  `    if (authHeader.startsWith('Bearer midas_pk_')) {
      const pk = authHeader.replace(/^Bearer\\s+/i, '').trim();
      gong = await prisma.gong.findUnique({ where: { publishableKey: pk }, select: { id: true, slug: true, name: true } });
    } else if (identifier.startsWith('midas_pk_')) {
      gong = await prisma.gong.findUnique({ where: { publishableKey: identifier }, select: { id: true, slug: true, name: true } });
    } else {
      const secretUserId = await resolveSecretKeyUserId(authHeader);
      if (secretUserId) {
        gong = await prisma.gong.findFirst({
          where: { userId: secretUserId, OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
          select: { id: true, slug: true, name: true },
        });
      }
    }`,
  'townCrier.public count support midas_live_'
);

assertReplace(
  'server/routes/public/townCrier.public.routes.ts',
  `    res.json({
      success: true,
      gong: { id: outcome.gong.id, slug: outcome.gong.slug, name: outcome.gong.name, publishableKey: outcome.gong.publishableKey },
      email: outcome.session.email,
      partialData: outcome.session.partialData,
      completeUrl: \`/api/public/town-crier/recover/\${resumeToken}?complete=1\`,
    });`,
  `    const wantsHtml = (req.headers.accept || '').includes('text/html') && req.query.format !== 'json';
    if (wantsHtml) {
      const partial = (outcome.session.partialData as Record<string, any>) || {};
      const accent = escHtml(outcome.gong.accentColor || '#4A2559');
      const bg = escHtml(outcome.gong.bgColor || '#FFFFFF');
      const text = escHtml(outcome.gong.textColor || '#1F1124');
      const prefillName = escHtml(typeof partial.name === 'string' ? partial.name : '');
      const originUrl = getPublicOrigin(req);

      return res.send(\`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Finish Subscribing — \${escHtml(outcome.gong.name)}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F3EBF6;font-family:-apple-system,sans-serif;color:\${text};">
  <div style="max-width:440px;width:100%;background:\${bg};border:1px solid rgba(212,175,55,0.45);border-radius:20px;padding:32px;box-shadow:0 20px 45px rgba(31,17,36,0.12);">
    <h2 style="margin:0 0 6px 0;font-size:20px;">Finish joining \${escHtml(outcome.gong.name)}</h2>
    <p style="margin:0 0 18px 0;font-size:13px;opacity:0.8;">Confirm your details below or complete signup in one click.</p>
    <script src="\${escHtml(originUrl)}/api/public/town-crier/widget.js" async></script>
    <form id="tc-recover-form" style="display:flex;flex-direction:column;gap:10px;">
      <input type="email" id="rec-email" value="\${escHtml(outcome.session.email)}" readonly style="padding:10px 14px;border-radius:10px;border:1px solid rgba(128,128,140,0.35);background:#f9f5fa;font-size:13px;" />
      <input type="text" id="rec-name" value="\${prefillName}" placeholder="Full Name" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(128,128,140,0.35);font-size:13px;" />
      <button type="submit" style="padding:11px;border-radius:10px;border:none;background:\${accent};color:#fff;font-size:13px;font-weight:700;cursor:pointer;">Complete Subscription</button>
    </form>
    <p id="rec-ok" style="display:none;color:#059669;font-size:13px;font-weight:700;margin-top:12px;">✓ Subscription confirmed!</p>
    <p style="margin-top:14px;font-size:12px;text-align:center;"><a href="/api/public/town-crier/recover/\${escHtml(resumeToken)}?complete=1" style="color:\${accent};font-weight:700;">Or finish in 1 click without editing &rarr;</a></p>
    <script>
      document.getElementById('tc-recover-form').onsubmit = async function(e) {
        e.preventDefault();
        var res = await fetch('/api/public/town-crier/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer \${escHtml(outcome.gong.publishableKey || '')}' },
          body: JSON.stringify({
            email: document.getElementById('rec-email').value,
            name: document.getElementById('rec-name').value || undefined,
            captureSessionToken: '\${escHtml(outcome.session.clientToken)}'
          })
        });
        if (res.ok) {
          document.getElementById('tc-recover-form').style.display = 'none';
          document.getElementById('rec-ok').style.display = 'block';
        }
      };
    </script>
  </div>
</body></html>\`);
    }

    res.json({
      success: true,
      gong: { id: outcome.gong.id, slug: outcome.gong.slug, name: outcome.gong.name, publishableKey: outcome.gong.publishableKey },
      email: outcome.session.email,
      partialData: outcome.session.partialData,
      completeUrl: \`/api/public/town-crier/recover/\${resumeToken}?complete=1\`,
    });`,
  'townCrier.public SSR HTML resume form'
);

// Commit phase: write only after ALL replacements matched cleanly!
let changedCount = 0;
for (const [relPath, rec] of fileBuffers.entries()) {
  if (!rec.dirty) continue;
  const out = rec.hadCrlf ? rec.content.replace(/\n/g, '\r\n') : rec.content;
  fs.writeFileSync(path.join(root, relPath), out, 'utf8');
  console.log(`✓ Patched ${relPath}`);
  changedCount++;
}
console.log(`\nSprint 1A patcher completed cleanly (${changedCount} file(s) updated).`);