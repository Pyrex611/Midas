import { describe, it, expect, vi } from 'vitest';

const prismaMock = vi.hoisted(() => ({
  blocklist: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock('../server/lib/prisma', () => ({ default: prismaMock }));

import { MCP_TOOLS } from '../server/registry';
import { mcpService } from '../server/services/mcp.service';
import { MIDAS_REGISTRY } from '../src/generated/registry';

const actor = { userId: 'u1', userEmail: 'a@b.com', scopes: ['leads:read'], baseUrl: 'https://midas.pyrexxai.com' };

describe('MCP read/write tool split (F12)', () => {
  it('marks every read tool read-only, non-destructive and read-scoped', () => {
    const readTools = MCP_TOOLS.filter((t) => t.annotations.readOnlyHint);
    expect(readTools.length).toBeGreaterThan(0);
    for (const tool of readTools) {
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.requiredScope).toMatch(/:read$/);
    }
  });

  it('never marks a write tool read-only and pairs write tools with write/send scopes', () => {
    for (const tool of MCP_TOOLS.filter((t) => !t.annotations.readOnlyHint)) {
      expect(tool.requiredScope).toMatch(/:(write|send)$/);
    }
    for (const tool of MCP_TOOLS.filter((t) => t.annotations.destructiveHint)) {
      expect(tool.annotations.readOnlyHint).toBe(false);
    }
  });

  it('splits suppression listing into its own read-only tool while keeping the legacy tool additive', async () => {
    const listTool = MCP_TOOLS.find((t) => t.name === 'midas_list_suppression');
    const manageTool = MCP_TOOLS.find((t) => t.name === 'midas_manage_suppression');
    expect(listTool).toBeTruthy();
    expect(listTool!.annotations.readOnlyHint).toBe(true);
    expect(listTool!.requiredScope).toBe('leads:read');
    expect(manageTool).toBeTruthy();
    expect(manageTool!.inputSchema.properties.action.enum).toContain('list');
    expect(MIDAS_REGISTRY.tools.some((t) => t.name === 'midas_list_suppression' && t.readOnly)).toBe(true);

    prismaMock.blocklist.findMany.mockResolvedValue([{ pattern: 'competitor.com' }]);
    const viaList = await mcpService.callTool('midas_list_suppression', {}, actor);
    expect(viaList.isError).toBeFalsy();
    expect(viaList.structuredContent).toEqual({ blocklist: [{ pattern: 'competitor.com' }] });
    expect(prismaMock.blocklist.findMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });

    const viaLegacy = await mcpService.callTool('midas_manage_suppression', { action: 'list' }, { ...actor, scopes: ['leads:write'] });
    expect(viaLegacy.structuredContent).toEqual({ blocklist: [{ pattern: 'competitor.com' }] });
  });

  it('denies the read tool to credentials without leads:read', async () => {
    const denied = await mcpService.callTool('midas_list_suppression', {}, { ...actor, scopes: ['campaigns:read'] });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toMatch(/leads:read/);
  });
});
