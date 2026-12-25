import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  MCP_TOOLS,
  MCP_PROTOCOL_VERSIONS,
  DEFAULT_MCP_PROTOCOL_VERSION,
  APP_VERSION,
  negotiateProtocolVersion,
} from '../server/registry';
import { MIDAS_REGISTRY } from '../src/generated/registry';

const root = path.resolve(__dirname, '..');

describe('MCP registry', () => {
  it('matches the generated client/docs snapshot (run npm run docs:generate after editing mcp.json)', () => {
    expect(MIDAS_REGISTRY.tools.map((t) => t.name)).toEqual(MCP_TOOLS.map((t) => t.name));
    expect(MIDAS_REGISTRY.toolCount).toBe(MCP_TOOLS.length);
    expect(MIDAS_REGISTRY.readOnlyToolCount).toBe(MCP_TOOLS.filter((t) => t.annotations.readOnlyHint).length);
    expect(MIDAS_REGISTRY.protocolVersions).toEqual(MCP_PROTOCOL_VERSIONS);
    expect(MIDAS_REGISTRY.defaultProtocolVersion).toBe(DEFAULT_MCP_PROTOCOL_VERSION);
    expect(MIDAS_REGISTRY.version).toBe(APP_VERSION);
  });

  it('uses the root package.json version as the single source', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(APP_VERSION).toBe(pkg.version);
    expect(MIDAS_REGISTRY.clientVersion).toBe(pkg.version);
  });

  it('keeps tool names unique and every protocol version a date string ordered newest first', () => {
    const names = MCP_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    const sorted = [...MCP_PROTOCOL_VERSIONS].sort().reverse();
    expect(MCP_PROTOCOL_VERSIONS).toEqual(sorted);
    for (const v of MCP_PROTOCOL_VERSIONS) expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('negotiates protocol versions per ADR-02 (echo supported, clamp newer/older)', () => {
    for (const v of MCP_PROTOCOL_VERSIONS) expect(negotiateProtocolVersion(v)).toBe(v);
    expect(negotiateProtocolVersion(undefined)).toBe(DEFAULT_MCP_PROTOCOL_VERSION);
    expect(negotiateProtocolVersion('2099-01-01')).toBe(MCP_PROTOCOL_VERSIONS[0]);
    expect(negotiateProtocolVersion('2020-01-01')).toBe(MCP_PROTOCOL_VERSIONS[MCP_PROTOCOL_VERSIONS.length - 1]);
  });

  it('lists every tool in docs/REGISTRY.md', () => {
    const doc = fs.readFileSync(path.join(root, 'docs', 'REGISTRY.md'), 'utf8');
    for (const tool of MCP_TOOLS) expect(doc).toContain(tool.name);
  });
});
