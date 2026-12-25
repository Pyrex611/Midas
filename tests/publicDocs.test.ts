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
  });
});
