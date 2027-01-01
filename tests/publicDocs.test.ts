import { describe, it, expect } from 'vitest';
import { seoRendererService } from '../server/services/seoRenderer.service';
import { APP_VERSION, MCP_PROTOCOL_VERSIONS, MCP_TOOLS } from '../server/registry';

const base = 'https://midas.example.test';

describe('public machine-readable docs stay in sync with the registry', () => {
  it('/docs.md reflects version, protocol versions, tool registry and current endpoints', () => {
    const md = seoRendererService.buildDocsMarkdown(base);
    expect(md).toContain(`v${APP_VERSION}`);
    expect(md).toContain(`${MCP_TOOLS.length} tools`);
    for (const version of MCP_PROTOCOL_VERSIONS) expect(md).toContain(version);
    for (const tool of MCP_TOOLS) expect(md).toContain(`\`${tool.name}\``);
    expect(md).toContain('/api/town-crier/recipients/import');
    expect(md).toContain('/api/artifacts/upload');
    expect(md).toContain('X-Request-Id');
  });

  it('/llms.txt and /llms-full.txt carry the same registry facts', () => {
    const index = seoRendererService.buildLlmsTxt(base);
    expect(index).toContain(`v${APP_VERSION}`);
    expect(index).toContain(`${MCP_TOOLS.length} scope-guarded tools`);
    for (const version of MCP_PROTOCOL_VERSIONS) expect(index).toContain(version);

    const full = seoRendererService.buildLlmsFullTxt(base);
    expect(full).toContain(seoRendererService.buildDocsMarkdown(base));
    expect(index).toContain('Transactional & Operational Email API');
    expect(index).toContain('npx @midas-aem/client login');
  });

  it('/docs.md documents transactional email, workspace roles and the CLI', () => {
    const md = seoRendererService.buildDocsMarkdown(base);
    expect(md).toContain('POST /api/transactional/send');
    expect(md).toContain('transactional:send');
    expect(md).toContain('/api/transactional/members');
    expect(md).toContain('attachmentsEnabled');
    expect(md).toContain('smtp-relay.brevo.com');
    expect(md).toContain('OWNER|ADMIN|DEVELOPER|VIEWER');
    expect(md).toContain('npx @midas-aem/client login');
    expect(md).toContain('/api/integrations/pyro/import');
    expect(md).toContain('MIDAS managed delivery');
    expect(md).toContain('/api/user/webhooks');
    expect(md).toContain('events:write');
  });

  it('/openapi.json exposes version, artifact endpoints, import endpoint and MCP mounts', () => {
    const spec = seoRendererService.buildOpenApiSpec(base) as any;
    expect(spec.info.version).toBe(APP_VERSION);
    expect(spec.paths['/api/artifacts/upload']).toBeTruthy();
    expect(spec.paths['/api/artifacts/link']).toBeTruthy();
    expect(spec.paths['/api/town-crier/recipients/import']).toBeTruthy();
    expect(spec.paths['/mcp']).toBeTruthy();
    expect(spec.paths['/api/mcp']).toBeTruthy();
    expect(spec.paths['/.well-known/mcp.json']).toBeTruthy();
    expect(spec.paths['/api/transactional/send']).toBeTruthy();
    expect(spec.paths['/api/transactional/templates']).toBeTruthy();
    expect(spec.paths['/api/transactional/members']).toBeTruthy();
    expect(spec.paths['/api/transactional/projects/{slug}']).toBeTruthy();
    expect(spec.paths['/api/integrations/pyro/import']).toBeTruthy();
    expect(spec.components.securitySchemes.OAuth2.flows.authorizationCode.scopes['transactional:send']).toBeTruthy();
  });
});
