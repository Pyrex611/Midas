import fs from 'fs';
import path from 'path';
import registryData from './mcp.json';
import webhookEventsData from './events.json';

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

export interface WebhookEventDef {
  name: string;
  label: string;
  category: string;
  description: string;
  example: Record<string, unknown>;
}

interface WebhookEventsFile {
  signatureHeader: string;
  signatureScheme: string;
  events: WebhookEventDef[];
}

const webhookEvents = webhookEventsData as unknown as WebhookEventsFile;

export const WEBHOOK_SIGNATURE_HEADER: string = webhookEvents.signatureHeader;
export const WEBHOOK_SIGNATURE_SCHEME: string = webhookEvents.signatureScheme;
export const WEBHOOK_EVENTS: WebhookEventDef[] = webhookEvents.events;
export const WEBHOOK_EVENT_NAMES: string[] = WEBHOOK_EVENTS.map((event) => event.name);
export const WEBHOOK_EVENT_EXAMPLE_TIMESTAMP = 1768478400;

export function isKnownWebhookEvent(name: string): boolean {
  return WEBHOOK_EVENT_NAMES.includes(name);
}

export function buildWebhookExampleEnvelope(eventName: string) {
  const event = WEBHOOK_EVENTS.find((candidate) => candidate.name === eventName);
  if (!event) return null;
  return {
    id: 'evt_1768478400_ab12cd34',
    event: event.name,
    timestamp: WEBHOOK_EVENT_EXAMPLE_TIMESTAMP,
    data: event.example,
  };
}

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
