import fs from 'fs';
import path from 'path';
import registryData from './mcp.json';

export interface McpToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface McpToolDef {
  name: string;
  title: string;
  description: string;
  requiredScope: string;
  fallbackScopes?: string[];
  annotations: McpToolAnnotations;
  inputSchema: object;
  outputSchema?: object;
}

interface RegistryFile {
  protocolVersions: string[];
  server: { name: string; title: string };
  tools: McpToolDef[];
}

const registry = registryData as unknown as RegistryFile;

export const MCP_TOOLS: McpToolDef[] = registry.tools;
/** Ordered newest → oldest. */
export const MCP_PROTOCOL_VERSIONS: string[] = registry.protocolVersions;
export const DEFAULT_MCP_PROTOCOL_VERSION: string = registry.protocolVersions[0];
export const MCP_SERVER_NAME: string = registry.server.name;
export const MCP_SERVER_TITLE: string = registry.server.title;

/** Root package.json is the single version source; scripts/sync-version.mjs keeps the rest in line. */
export function readAppVersion(): string {
  const candidates = [
    path.resolve(process.cwd(), 'package.json'),
    path.resolve(__dirname, '../../../../package.json'),
    path.resolve(__dirname, '../../../package.json'),
    path.resolve(__dirname, '../../package.json'),
  ];
  for (const file of candidates) {
    try {
      const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (pkg?.name === 'midas-unified' && typeof pkg.version === 'string') return pkg.version;
    } catch {
      // try the next candidate
    }
  }
  return '0.0.0';
}

export const APP_VERSION: string = readAppVersion();

export const MCP_SERVER_INFO = {
  name: MCP_SERVER_NAME,
  title: MCP_SERVER_TITLE,
  version: APP_VERSION,
};

/** Negotiates per ADR-02: echo supported versions, clamp newer to newest and older to oldest. */
export function negotiateProtocolVersion(requested: string | undefined | null): string {
  if (!requested) return DEFAULT_MCP_PROTOCOL_VERSION;
  if (MCP_PROTOCOL_VERSIONS.includes(requested)) return requested;
  const newest = MCP_PROTOCOL_VERSIONS[0];
  const oldest = MCP_PROTOCOL_VERSIONS[MCP_PROTOCOL_VERSIONS.length - 1];
  return requested > newest ? newest : oldest;
}
