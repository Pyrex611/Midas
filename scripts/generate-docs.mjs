#!/usr/bin/env node
/**
 * Generates registry-backed reference files from the single source of truth
 * (server/registry/mcp.json + package.json). `--check` fails when committed
 * files are stale, so tools, counts and versions cannot drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

const pkg = readJson('package.json');
const clientPkg = readJson('packages/client/package.json');
const registry = readJson('server/registry/mcp.json');

const version = pkg.version;
if (clientPkg.version !== version) {
  console.error(`packages/client version (${clientPkg.version}) differs from root (${version}). Run: npm run version:sync`);
  process.exit(1);
}

const protocols = registry?.protocolVersions;
const tools = registry?.tools;
if (!Array.isArray(protocols) || protocols.length === 0) throw new Error('registry: protocolVersions must be a non-empty array');
if (!Array.isArray(tools) || tools.length === 0) throw new Error('registry: tools must be a non-empty array');

const seen = new Set();
for (const tool of tools) {
  for (const field of ['name', 'title', 'description', 'requiredScope']) {
    if (typeof tool[field] !== 'string' || !tool[field].trim()) {
      throw new Error(`registry: tool "${tool.name || '(unnamed)'}" is missing ${field}`);
    }
  }
  if (tool.description.trim().length < 10) throw new Error(`registry: tool "${tool.name}" needs a real description`);
  if (!tool.annotations || typeof tool.annotations.readOnlyHint !== 'boolean') {
    throw new Error(`registry: tool "${tool.name}" is missing annotations`);
  }
  if (seen.has(tool.name)) throw new Error(`registry: duplicate tool name "${tool.name}"`);
  seen.add(tool.name);
}

const accessOf = (tool) => (tool.annotations.destructiveHint ? 'destructive' : tool.annotations.readOnlyHint ? 'read' : 'write');
const readOnlyCount = tools.filter((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint).length;
const writeCount = tools.filter((t) => !t.annotations.readOnlyHint || t.annotations.destructiveHint).length;

const mdEscape = (value) => String(value).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

const registryMd = [
  '<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: server/registry/mcp.json + package.json -->',
  '# MIDAS Registry Reference',
  '',
  `- App version: \`${version}\``,
  `- Client SDK version: \`${clientPkg.version}\``,
  `- Default MCP protocol version: \`${protocols[0]}\``,
  `- Supported MCP protocol versions: ${protocols.map((v) => `\`${v}\``).join(', ')}`,
  `- MCP tools: ${tools.length} (read-only: ${readOnlyCount}, write/destructive: ${writeCount})`,
  '',
  '## MCP tools',
  '',
  '| Tool | Access | Required scope | Description |',
  '| --- | --- | --- | --- |',
  ...tools.map((t) => `| \`${t.name}\` | ${accessOf(t)} | \`${t.requiredScope}\` | ${mdEscape(t.description)} |`),
  '',
].join('\n');

const registryTs = [
  '// GENERATED. DO NOT EDIT. Run `npm run docs:generate`.',
  '',
  'export const MIDAS_REGISTRY = {',
  `  version: ${JSON.stringify(version)},`,
  `  clientVersion: ${JSON.stringify(clientPkg.version)},`,
  `  protocolVersions: ${JSON.stringify(protocols)},`,
  `  defaultProtocolVersion: ${JSON.stringify(protocols[0])},`,
  `  toolCount: ${tools.length},`,
  `  readOnlyToolCount: ${readOnlyCount},`,
  `  writeToolCount: ${writeCount},`,
  '  tools: [',
  ...tools.map((t) =>
    `    { name: ${JSON.stringify(t.name)}, title: ${JSON.stringify(t.title)}, description: ${JSON.stringify(t.description)}, scope: ${JSON.stringify(t.requiredScope)}, readOnly: ${t.annotations.readOnlyHint && !t.annotations.destructiveHint} },`
  ),
  '  ],',
  '} as const;',
  '',
].join('\n');

const outputs = new Map([
  ['docs/REGISTRY.md', registryMd],
  ['src/generated/registry.ts', registryTs],
]);

const check = process.argv.includes('--check');
const stale = [];
for (const [rel, content] of outputs) {
  const file = path.join(root, rel);
  const has = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (has === content) continue;
  if (check) stale.push(rel);
  else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

if (check && stale.length > 0) {
  console.error(`Generated docs are stale: ${stale.join(', ')} — run: npm run docs:generate`);
  process.exit(1);
}

console.log(check ? `Docs match the registry (${tools.length} tools, v${version}).` : `Generated ${outputs.size} files from the registry (${tools.length} tools, v${version}).`);
