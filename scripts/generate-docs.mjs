#!/usr/bin/env node
/**
 * Generates registry-backed reference files from the single source of truth
 * (server/registry/mcp.json + package.json). `--check` fails when committed
 * files are stale, so tools, counts and versions cannot drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRouteManifest, toOpenApiPath } from './route-manifest.mjs';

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


const UI_SCREENS = [
  { route: '/login', file: 'src/pages/Login.tsx', purpose: 'Sign in to an existing workspace account.', tests: ['tests/authProviders.test.ts', 'tests/rateLimitFailClosed.test.ts'] },
  { route: '/signup', file: 'src/pages/SignUp.tsx', purpose: 'Create a new workspace account and start onboarding.', tests: ['tests/authProviders.test.ts', 'tests/signupAlerts.test.ts'] },
  { route: '/oauth/consent', file: 'src/pages/OAuthConsent.tsx', purpose: 'Review and approve scoped OAuth access for MCP clients.', tests: ['tests/oauthConsentScopes.test.ts', 'tests/oauthStrictScopes.test.ts'] },
  { route: '/docs and /developers', file: 'src/pages/DeveloperDocs.tsx', purpose: 'Read generated API, MCP and protocol documentation.', tests: ['tests/registry.test.ts', 'tests/publicDocs.test.ts'] },
  { route: '/', file: 'src/pages/Home.tsx', purpose: 'Workspace command bar, chat, quick actions and operating summary.', tests: ['tests/chatHistory.test.ts', 'tests/agentJobs.test.ts', 'tests/githubJobs.test.ts'] },
  { route: '/leads', file: 'src/pages/Leads.tsx', purpose: 'Import, enrich, filter and manage outreach leads and the blocklist.', tests: ['tests/ownership.test.ts', 'tests/safePersonalisation.test.ts'] },
  { route: '/campaigns', file: 'src/pages/Campaigns.tsx', purpose: 'Create, filter and inspect cold outreach campaigns.', tests: ['tests/ownership.test.ts', 'tests/errorEnvelope.test.ts'] },
  { route: '/campaigns/:id', file: 'src/pages/CampaignDetail.tsx', purpose: 'Edit campaign strategy, drafts, leads, automation and sending status.', tests: ['tests/sendIdempotency.test.ts', 'tests/coldSendGate.test.ts'] },
  { route: '/town-crier', file: 'src/pages/TownCrier.tsx', purpose: 'Manage newsletter channels, issues, triggers, audience and embeds.', tests: ['tests/cartRecovery.test.ts', 'tests/publicTownCrierBeacon.test.ts'] },
  { route: '/domains', file: 'src/pages/Domains.tsx', purpose: 'Connect sending domains, authentication records and mailboxes.', tests: ['tests/domainProvisioning.test.ts', 'tests/securityAndBilling.test.ts'] },
  { route: '/inbox', file: 'src/pages/Inbox.tsx', purpose: 'Triage replies and send reviewed one-to-one responses.', tests: ['tests/replyColdFlag.test.ts', 'tests/oneToOneAndDrafts.test.ts'] },
  { route: '/approvals', file: 'src/pages/Approvals.tsx', purpose: 'Approve pending agent actions such as outside-client sends.', tests: ['tests/approvals.test.ts'] },
  { route: '/profile', file: 'src/pages/Profile.tsx', purpose: 'Manage account, AI settings, API keys, webhooks, artifacts and knowledge bases.', tests: ['tests/securityAndBilling.test.ts', 'tests/artifacts.test.ts', 'tests/errorEnvelope.test.ts'] },
  { route: '/admin', file: 'src/pages/AdminDashboard.tsx', purpose: 'Operate platform-wide accounts, health and circuit controls.', tests: ['tests/sprint2OAuthAndAgent.test.ts', 'tests/cronLock.test.ts'] },
];
for (const screen of UI_SCREENS) {
  if (!fs.existsSync(path.join(root, screen.file))) throw new Error(`ui-inventory: missing screen ${screen.file}`);
  for (const test of screen.tests) {
    if (!fs.existsSync(path.join(root, test))) throw new Error(`ui-inventory: missing test ${test} for ${screen.file}`);
  }
}
const listedFiles = new Set(UI_SCREENS.map((s) => s.file));
for (const file of fs.readdirSync(path.join(root, 'src', 'pages'))) {
  if (file.endsWith('.tsx') && !listedFiles.has(`src/pages/${file}`)) {
    throw new Error(`ui-inventory: ${file} is missing from UI_SCREENS`);
  }
}
const uiInventoryMd = [
  '<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: scripts/generate-docs.mjs + src/pages -->',
  '# UI Screen Inventory',
  '',
  '| Route | Screen | Purpose | Tests |',
  '| --- | --- | --- | --- |',
  ...UI_SCREENS.map((s) => `| \`${s.route}\` | \`${s.file}\` | ${mdEscape(s.purpose)} | ${s.tests.map((t) => `\`${t}\``).join(', ')} |`),
  '',
].join('\n');


const routeManifest = buildRouteManifest(root);
if (!Array.isArray(routeManifest.routes) || routeManifest.routes.length === 0) throw new Error('routes: manifest is empty');
for (const route of routeManifest.routes) {
  for (const field of ['method', 'path', 'auth', 'description', 'source']) {
    if (typeof route[field] !== 'string' || !route[field].trim()) throw new Error(`routes: ${route.method || '?'} ${route.path || '?'} missing ${field}`);
  }
  if (!Array.isArray(route.scopes) || !route.requestSchema || !route.responseSchema) {
    throw new Error(`routes: ${route.method} ${route.path} needs scopes, requestSchema and responseSchema`);
  }
}
const routeManifestJson = JSON.stringify(routeManifest, null, 2) + '\n';
const routesMd = [
  '<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: server/app.ts + server/routes/**/*.ts -->',
  '# MIDAS Route Manifest',
  '',
  `- Routes: ${routeManifest.routes.length}`,
  '',
  '| Method | Path | Auth | Scopes | Description | Source |',
  '| --- | --- | --- | --- | --- | --- |',
  ...routeManifest.routes.map((r) => `| ${r.method} | \`${mdEscape(r.path)}\` | ${mdEscape(r.auth)} | ${r.scopes.length ? r.scopes.map((sc) => `\`${mdEscape(sc)}\``).join(', ') : '—'} | ${mdEscape(r.description)} | \`${mdEscape(r.source)}\` |`),
  '',
].join('\n');
const openApiSecuritySchemes = {
  OAuth2: {
    type: 'oauth2',
    flows: {
      authorizationCode: {
        authorizationUrl: '{baseUrl}/api/oauth/authorize',
        tokenUrl: '{baseUrl}/api/oauth/token',
        scopes: { '*': 'Full workspace access' },
      },
    },
  },
  SecretBearerAuth: { type: 'http', scheme: 'bearer', description: 'Workspace secret API key (midas_live_...).' },
  PublishableBearerAuth: { type: 'http', scheme: 'bearer', description: 'Write-only channel Publishable Key (midas_pk_...).' },
  CronSecretAuth: { type: 'apiKey', in: 'header', name: 'Authorization', description: 'Cron secret as a Bearer token.' },
};
const openApiSecurityFor = (auth) => {
  switch (auth) {
    case 'user_or_api_key':
    case 'oauth_or_bearer':
      return [{ OAuth2: [] }, { SecretBearerAuth: [] }];
    case 'user':
      return [{ OAuth2: [] }];
    case 'admin':
      return [{ OAuth2: [] }, { SecretBearerAuth: [] }];
    case 'api_key':
      return [{ SecretBearerAuth: [] }];
    case 'publishable_or_api_key':
      return [{ PublishableBearerAuth: [] }, { SecretBearerAuth: [] }];
    case 'publishable_key_optional':
      return [{ PublishableBearerAuth: [] }];
    case 'cron_secret':
      return [{ CronSecretAuth: [] }];
    default:
      return [];
  }
};
const openApiPaths = {};
for (const route of routeManifest.routes) {
  const oaPath = toOpenApiPath(route.path);
  const method = route.method.toLowerCase();
  const security = openApiSecurityFor(route.auth);
  const operation = {
    operationId: `${method}${oaPath.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''))}`,
    summary: route.description,
    ...(security.length ? { security } : {}),
    ...(['post', 'put', 'patch'].includes(method)
      ? { requestBody: { required: false, content: { 'application/json': { schema: route.requestSchema } } } }
      : {}),
    responses: {
      '200': { description: 'Successful response', content: { 'application/json': { schema: route.responseSchema } } },
    },
    'x-midas-auth': route.auth,
    ...(route.scopes.length ? { 'x-midas-scopes': route.scopes } : {}),
  };
  openApiPaths[oaPath] = openApiPaths[oaPath] || {};
  openApiPaths[oaPath][method] = operation;
}
const openApiJson = JSON.stringify({
  openapi: '3.1.0',
  info: {
    title: 'MIDAS API',
    version,
    description: 'Generated REST route manifest for MIDAS. Runtime /openapi.json adds richer public endpoint descriptions.',
  },
  servers: [{ url: 'https://midas.pyrexxai.com', description: 'MIDAS API Gateway' }],
  components: { securitySchemes: openApiSecuritySchemes },
  paths: openApiPaths,
}, null, 2) + '\n';

const outputs = new Map([
  ['docs/REGISTRY.md', registryMd],
  ['src/generated/registry.ts', registryTs],
  ['docs/ui-inventory.md', uiInventoryMd],
  ['server/registry/routes.json', routeManifestJson],
  ['docs/ROUTES.md', routesMd],
  ['docs/openapi.json', openApiJson],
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

console.log(check ? `Docs match the registry (${tools.length} tools, ${routeManifest.routes.length} routes, v${version}).` : `Generated ${outputs.size} files from the registry (${tools.length} tools, ${routeManifest.routes.length} routes, v${version}).`);
