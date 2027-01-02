#!/usr/bin/env node
import * as fs from 'fs/promises';
import * as path from 'path';
import * as readline from 'readline';
import * as os from 'os';
import { stdin as input, stdout as output } from 'process';

const GOLD = '\x1b[33m';
const PURPLE = '\x1b[35m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';

function ask(rl: readline.Interface, prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => resolve(answer));
  });
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function detectFramework(cwd: string): Promise<'nextjs-app' | 'nextjs-pages' | 'vite-react' | 'node'> {
  const pkgPath = path.join(cwd, 'package.json');
  if (await fileExists(pkgPath)) {
    try {
      const raw = await fs.readFile(pkgPath, 'utf8');
      const pkg = JSON.parse(raw);
      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (allDeps.next) {
        if (
          (await fileExists(path.join(cwd, 'src/app'))) ||
          (await fileExists(path.join(cwd, 'app')))
        ) {
          return 'nextjs-app';
        }
        return 'nextjs-pages';
      }
      if (allDeps.react && allDeps.vite) {
        return 'vite-react';
      }
    } catch {}
  }
  return 'node';
}

async function appendEnvKeys(cwd: string, apiKey: string, pubKey: string, baseUrl: string) {
  const envFile = (await fileExists(path.join(cwd, '.env.local')))
    ? path.join(cwd, '.env.local')
    : path.join(cwd, '.env');

  let content = '';
  if (await fileExists(envFile)) {
    content = await fs.readFile(envFile, 'utf8');
  }

  const linesToAppend: string[] = [];
  if (!content.includes('MIDAS_API_KEY=')) {
    linesToAppend.push(`MIDAS_API_KEY=${apiKey}`);
  }
  if (pubKey && !content.includes('MIDAS_PUBLISHABLE_KEY=')) {
    linesToAppend.push(`MIDAS_PUBLISHABLE_KEY=${pubKey}`);
  }
  if (!content.includes('MIDAS_BASE_URL=')) {
    linesToAppend.push(`MIDAS_BASE_URL=${baseUrl}`);
  }

  if (linesToAppend.length > 0) {
    const prefix = content.length > 0 && !content.endsWith('\n') ? '\n' : '';
    await fs.writeFile(envFile, `${content}${prefix}${linesToAppend.join('\n')}\n`, 'utf8');
    console.log(`${GREEN}✓ Updated ${path.basename(envFile)} with MIDAS variables${RESET}`);
  } else {
    console.log(`${DIM}• ${path.basename(envFile)} already contains MIDAS variables (left untouched)${RESET}`);
  }
}

async function runMcpStdioBridge() {
  const args = process.argv.slice(3);
  let flagKey: string | undefined;
  let flagUrl: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--key' && args[i + 1]) {
      flagKey = args[i + 1];
      i++;
    } else if (args[i] === '--url' && args[i + 1]) {
      flagUrl = args[i + 1];
      i++;
    }
  }

  const apiKey = (flagKey || process.env.MIDAS_API_KEY || process.env.TOWN_CRIER_API_KEY || '').trim();
  const baseUrl = (flagUrl || process.env.MIDAS_BASE_URL || 'https://midas.pyrexxai.com').replace(/\/$/, '');

  if (!apiKey) {
    process.stderr.write('MIDAS MCP bridge error: Set MIDAS_API_KEY or pass --key midas_live_...\n');
    process.exit(1);
  }

  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  rl.on('line', async (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;

    let parsedId: any = null;
    try {
      const msg = JSON.parse(line);
      parsedId = msg.id ?? null;

      const res = await fetch(`${baseUrl}/api/mcp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: line,
      });

      if (res.status === 202) return;

      const text = await res.text();
      if (!res.ok) {
        output.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: parsedId,
            error: { code: -32000, message: text || `HTTP ${res.status}` },
          })}\n`
        );
        return;
      }

      if (text.trim()) {
        output.write(`${text.trim()}\n`);
      }
    } catch (err: any) {
      if (parsedId !== null) {
        output.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: parsedId,
            error: { code: -32603, message: err?.message || 'MCP bridge request failed' },
          })}\n`
        );
      }
    }
  });
}

async function scaffoldInit() {
  const cwd = process.cwd();
  const rl = readline.createInterface({ input, output });

  console.log(`\n${PURPLE}${BOLD}MIDAS${RESET} ${GOLD}Golden Email Infrastructure — Project Scaffolder${RESET}\n`);

  try {
    const detected = await detectFramework(cwd);
    console.log(`${DIM}Detected environment:${RESET} ${BOLD}${detected}${RESET}\n`);

    const apiKeyInput = await ask(rl, `${BOLD}1. Server Secret Key (midas_live_...)${RESET} ${DIM}(leave blank for placeholder)${RESET}: `);
    const pubKeyInput = await ask(rl, `${BOLD}2. Gong Publishable Key (midas_pk_...)${RESET} ${DIM}(optional for direct browser embeds)${RESET}: `);
    const gongSlugInput = await ask(rl, `${BOLD}3. Target Gong Slug${RESET} ${DIM}(default: weekly-alpha)${RESET}: `);
    const baseUrlInput = await ask(rl, `${BOLD}4. Midas Host URL${RESET} ${DIM}(default: https://midas.pyrexxai.com)${RESET}: `);

    const apiKey = apiKeyInput.trim() || 'midas_live_replace_me';
    const pubKey = pubKeyInput.trim() || 'midas_pk_replace_me';
    const gongSlug = gongSlugInput.trim() || 'weekly-alpha';
    const baseUrl = (baseUrlInput.trim() || 'https://midas.pyrexxai.com').replace(/\/$/, '');

    await appendEnvKeys(cwd, apiKey, pubKey, baseUrl);

    if (detected === 'nextjs-app') {
      const appBase = (await fileExists(path.join(cwd, 'src/app'))) ? 'src/app' : 'app';
      const routeDir = path.join(cwd, appBase, 'api', 'midas', 'subscribe');
      await fs.mkdir(routeDir, { recursive: true });
      const routePath = path.join(routeDir, 'route.ts');

      if (!(await fileExists(routePath))) {
        await fs.writeFile(
          routePath,
          `export { POST } from '@midas-aem/client/next';\n`,
          'utf8'
        );
        console.log(`${GREEN}✓ Created 1-line Next.js App Router proxy: ${appBase}/api/midas/subscribe/route.ts${RESET}`);
      }

      const compDir = (await fileExists(path.join(cwd, 'src')))
        ? path.join(cwd, 'src', 'components')
        : path.join(cwd, 'components');
      await fs.mkdir(compDir, { recursive: true });
      const compPath = path.join(compDir, 'MidasNewsletterButton.tsx');

      if (!(await fileExists(compPath))) {
        await fs.writeFile(
          compPath,
          `'use client';
import React from 'react';
import { MidasModal } from '@midas-aem/client/react';

export function MidasNewsletterButton() {
  return (
    <MidasModal
      endpoint="/api/midas/subscribe"
      baseUrl="${baseUrl}"
      gongId="${gongSlug}"
      themeMode="match-host"
      headline="Join Our Weekly Dispatch"
      developerToggle
      className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold hover:opacity-90 transition"
    >
      Subscribe to Newsletter
    </MidasModal>
  );
}
`,
          'utf8'
        );
        console.log(`${GREEN}✓ Created zero-secret React component: ${path.relative(cwd, compPath)}${RESET}`);
      }
    } else if (detected === 'vite-react') {
      const compDir = path.join(cwd, 'src', 'components');
      await fs.mkdir(compDir, { recursive: true });
      const compPath = path.join(compDir, 'MidasNewsletterButton.tsx');
      if (!(await fileExists(compPath))) {
        await fs.writeFile(
          compPath,
          `import React from 'react';
import { MidasModal } from '@midas-aem/client/react';

export function MidasNewsletterButton() {
  return (
    <MidasModal
      apiKey={import.meta.env.VITE_MIDAS_PUBLISHABLE_KEY || '${pubKey}'}
      baseUrl="${baseUrl}"
      gongId="${gongSlug}"
      themeMode="match-host"
      headline="Join Our Newsletter"
      developerToggle
      className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
    >
      Subscribe
    </MidasModal>
  );
}
`,
          'utf8'
        );
        console.log(`${GREEN}✓ Created Vite React component using publishable key: src/components/MidasNewsletterButton.tsx${RESET}`);
      }
    } else {
      const demoPath = path.join(cwd, 'midas-quickstart.mjs');
      if (!(await fileExists(demoPath))) {
        await fs.writeFile(
          demoPath,
          `import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient({
  apiKey: process.env.MIDAS_API_KEY || '${apiKey}',
  baseUrl: process.env.MIDAS_BASE_URL || '${baseUrl}',
});

const stats = await midas.getStats();
console.log('Connected to MIDAS:', stats);
`,
          'utf8'
        );
        console.log(`${GREEN}✓ Created Node quickstart script: midas-quickstart.mjs${RESET}`);
      }
    }

    console.log(`\n${GOLD}${BOLD}Next steps:${RESET}`);
    console.log(`  1. Never expose midas_live_ keys in client code; use midas_pk_ or @midas-aem/client/next.`);
    console.log(`  2. Read full docs at ${baseUrl}/docs\n`);
  } finally {
    rl.close();
  }
}

const DEFAULT_BASE_URL = 'https://midas.pyrexxai.com';

interface CliConfig {
  baseUrl: string;
  apiKey?: string;
  email?: string;
  createdAt?: string;
}

function midasConfigPath(): string {
  return path.join(os.homedir(), '.midas', 'config.json');
}

async function readMidasConfig(): Promise<CliConfig | null> {
  try {
    const raw = await fs.readFile(midasConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.baseUrl === 'string' ? (parsed as CliConfig) : null;
  } catch {
    return null;
  }
}

async function writeMidasConfig(config: CliConfig): Promise<void> {
  const file = midasConfigPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
}

function parseCliFlags(args: string[]): { flags: Record<string, string | boolean>; positionals: string[] } {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    if (eq > 0) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const name = token.slice(2);
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[name] = next;
      i++;
    } else {
      flags[name] = true;
    }
  }
  return { flags, positionals };
}

async function midasFetch(
  baseUrl: string,
  apiPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<any> {
  const res = await fetch(`${baseUrl}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`, {
    method: opts.method || 'GET',
    headers: {
      Accept: 'application/json',
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const raw = data && typeof data === 'object' ? data.error || data.message : data;
    const message = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : `${res.status} ${res.statusText}`;
    const err: any = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function promptLine(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input, output });
  try {
    return (await ask(rl, prompt)).trim();
  } finally {
    rl.close();
  }
}

async function resolveBaseUrl(flagUrl?: string | boolean): Promise<string> {
  const config = await readMidasConfig();
  return String(
    (typeof flagUrl === 'string' && flagUrl) || process.env.MIDAS_BASE_URL || config?.baseUrl || DEFAULT_BASE_URL
  ).replace(/\/+$/, '');
}

async function resolveApiKey(flagKey?: string | boolean): Promise<{ apiKey: string; baseUrl: string }> {
  const config = await readMidasConfig();
  const baseUrl = await resolveBaseUrl();
  const apiKey = String(
    (typeof flagKey === 'string' && flagKey) || process.env.MIDAS_API_KEY || config?.apiKey || ''
  ).trim();
  if (!apiKey) {
    throw new Error('Not logged in. Run "midas login" first (or pass --key midas_live_... / set MIDAS_API_KEY).');
  }
  return { apiKey, baseUrl };
}

async function verifySupabaseOtp(baseUrl: string, email: string, code: string): Promise<string> {
  const cfg = await midasFetch(baseUrl, '/api/config');
  const supabaseUrl = String(cfg?.auth?.supabaseUrl || '').replace(/\/+$/, '');
  const anonKey = String(cfg?.auth?.supabaseAnonKey || '');
  if (!supabaseUrl || !anonKey) throw new Error('Supabase auth is not configured on this MIDAS host.');
  let lastError = 'Invalid or expired verification code';
  for (const type of ['email', 'magiclink', 'signup', 'recovery']) {
    const res = await fetch(`${supabaseUrl}/auth/v1/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ email, token: code, type }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data?.access_token) return String(data.access_token);
    lastError = data?.error_description || data?.msg || lastError;
  }
  throw new Error(lastError);
}

async function cliLogin(args: string[]) {
  const { flags } = parseCliFlags(args);
  const baseUrl = await resolveBaseUrl(flags.url);
  const flagKey = typeof flags.key === 'string' ? flags.key.trim() : '';
  if (flagKey) {
    const who = await midasFetch(baseUrl, '/api/cli/whoami', { token: flagKey });
    await writeMidasConfig({ baseUrl, apiKey: flagKey, email: who?.email || undefined, createdAt: new Date().toISOString() });
    console.log(`${GREEN}✓ Logged in to ${baseUrl}${RESET}${who?.email ? ` as ${who.email}` : ''}`);
    console.log(`${DIM}Key stored in ${midasConfigPath()}${RESET}`);
    return;
  }

  const email = String(
    typeof flags.email === 'string' ? flags.email : await promptLine(`${BOLD}MIDAS account email:${RESET} `)
  ).trim().toLowerCase();
  if (!email) throw new Error('An email address is required.');

  let challengeSent = false;
  try {
    await midasFetch(baseUrl, '/api/auth/send-challenge', {
      method: 'POST',
      body: { email, deliveryType: 'code', intent: 'signin' },
    });
    challengeSent = true;
  } catch (err: any) {
    if (err.status !== 501) throw err;
  }
  if (!challengeSent) {
    const cfg = await midasFetch(baseUrl, '/api/config');
    const supabaseUrl = String(cfg?.auth?.supabaseUrl || '').replace(/\/+$/, '');
    const anonKey = String(cfg?.auth?.supabaseAnonKey || '');
    if (!supabaseUrl || !anonKey) throw new Error('Supabase auth is not configured on this MIDAS host.');
    const res = await fetch(`${supabaseUrl}/auth/v1/otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ email, create_user: false, data: {} }),
    });
    if (!res.ok) {
      const data: any = await res.json().catch(() => ({}));
      throw new Error(data?.msg || data?.error_description || 'Could not send the sign-in code.');
    }
  }
  console.log(`${GREEN}✓ Verification code sent to ${email}${RESET}`);
  const code = await promptLine(`${BOLD}Enter the verification code:${RESET} `);
  if (!code) throw new Error('Verification code is required.');

  const accessToken = await verifySupabaseOtp(baseUrl, email, code);
  const label = String(flags.label || `MIDAS CLI (${os.hostname()})`).slice(0, 80);
  const scopesRaw = typeof flags.scopes === 'string'
    ? flags.scopes.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const created = await midasFetch(baseUrl, '/api/api-keys', {
    method: 'POST',
    token: accessToken,
    body: { label, scopes: scopesRaw.length ? scopesRaw : ['*'] },
  });
  const apiKey = String(created?.plaintextKey || '');
  if (!apiKey) throw new Error('MIDAS did not return a new API key.');
  await writeMidasConfig({ baseUrl, apiKey, email, createdAt: new Date().toISOString() });
  console.log(`${GREEN}✓ Created API key "${label}" and saved it to ${midasConfigPath()}${RESET}`);
  console.log(`${DIM}${apiKey}${RESET}`);
  console.log(`${DIM}Copy it again anytime from Settings → Integrations → API Keys.${RESET}`);
}

async function cliLogout() {
  await fs.rm(midasConfigPath(), { force: true }).catch(() => {});
  console.log(`${GREEN}✓ Logged out (removed ${midasConfigPath()})${RESET}`);
}

async function cliWhoami(args: string[]) {
  const { flags } = parseCliFlags(args);
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  const who = await midasFetch(baseUrl, '/api/cli/whoami', { token: apiKey });
  if (flags.json) {
    console.log(JSON.stringify({ ...who, baseUrl }, null, 2));
    return;
  }
  console.log(`${BOLD}${who?.email || 'Authenticated workspace'}${RESET} ${DIM}(${baseUrl})${RESET}`);
  console.log(`  auth: ${who?.authType} · scopes: ${(who?.scopes || []).join(', ')}`);
}

async function readDraftBody(flags: Record<string, string | boolean>): Promise<string | undefined> {
  if (typeof flags['body-file'] === 'string' && flags['body-file'].trim()) {
    return await fs.readFile(flags['body-file'].trim(), 'utf8');
  }
  if (typeof flags.body === 'string') return flags.body;
  return undefined;
}

async function cliCampaignDrafts(positionals: string[], flags: Record<string, string | boolean>) {
  const action = positionals[0] || 'list';
  const campaignId = positionals[1] || '';
  if (!campaignId) {
    throw new Error('Usage: midas campaigns drafts <list|update|create> <campaignId> [draftId] [--subject "..."] [--body-file file.txt] [--use-case followup] [--step 1]');
  }
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  if (action === 'list') {
    const qs = flags.all ? '?includeInactive=true' : '';
    const drafts = await midasFetch(baseUrl, `/api/campaigns/${encodeURIComponent(campaignId)}/drafts${qs}`, { token: apiKey });
    const list = Array.isArray(drafts) ? drafts : [];
    if (flags.json) {
      console.log(JSON.stringify(list, null, 2));
      return;
    }
    if (list.length === 0) {
      console.log(`${DIM}No drafts for this campaign.${RESET}`);
      return;
    }
    for (const d of list) {
      console.log(
        `${BOLD}${String(d.id)}${RESET}  ${d.useCase}${d.stepNumber ? `/${d.stepNumber}` : ''}  ${DIM}${d.isActive ? 'active' : 'inactive'} · ${d.subject}${RESET}`
      );
    }
    return;
  }
  if (action === 'update') {
    const draftId = positionals[2] || '';
    if (!draftId) throw new Error('Pass the draft id: midas campaigns drafts update <campaignId> <draftId> ...');
    const payload: Record<string, any> = {};
    if (typeof flags.subject === 'string') payload.subject = flags.subject;
    const body = await readDraftBody(flags);
    if (body !== undefined) payload.body = body;
    if (flags.inactive) payload.isActive = false;
    if (flags.active) payload.isActive = true;
    if (typeof flags['use-case'] === 'string') payload.useCase = flags['use-case'];
    if (typeof flags.step === 'string') payload.stepNumber = Number(flags.step);
    if (Object.keys(payload).length === 0) throw new Error('Pass at least one of --subject, --body, --body-file, --active, --inactive, --use-case, or --step.');
    const updated = await midasFetch(
      baseUrl,
      `/api/campaigns/${encodeURIComponent(campaignId)}/drafts/${encodeURIComponent(draftId)}`,
      { method: 'PUT', token: apiKey, body: payload }
    );
    if (flags.json) {
      console.log(JSON.stringify(updated, null, 2));
      return;
    }
    console.log(`${GREEN}✓ Draft updated${RESET}: ${updated?.id || draftId} — ${updated?.subject || ''}`);
    return;
  }
  if (action === 'create') {
    const subject = typeof flags.subject === 'string' ? flags.subject.trim() : '';
    if (!subject) throw new Error('Pass --subject "Email subject".');
    const body = await readDraftBody(flags);
    if (!body || !body.trim()) throw new Error('Pass --body-file copy.txt or --body "...".');
    const useCase = typeof flags['use-case'] === 'string' ? flags['use-case'].trim().toLowerCase() : undefined;
    const payload: Record<string, any> = { subject, body };
    if (useCase) payload.useCase = useCase;
    if (typeof flags.step === 'string') payload.stepNumber = Number(flags.step);
    const created = await midasFetch(baseUrl, `/api/campaigns/${encodeURIComponent(campaignId)}/drafts/custom`, {
      method: 'POST',
      token: apiKey,
      body: payload,
    });
    if (flags.json) {
      console.log(JSON.stringify(created, null, 2));
      return;
    }
    console.log(`${GREEN}✓ Draft created${RESET}: ${created?.id || '?'} — ${created?.subject || subject}`);
    return;
  }
  throw new Error('Usage: midas campaigns drafts <list|update|create> <campaignId> ...');
}

async function cliCampaigns(args: string[]) {
  const { positionals, flags } = parseCliFlags(args);
  const action = positionals[0] || 'list';
  if (action === 'drafts') {
    await cliCampaignDrafts(positionals.slice(1), flags);
    return;
  }
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  if (action === 'create') {
    const name = typeof flags.name === 'string' ? flags.name.trim() : '';
    if (!name) throw new Error('Pass --name "Campaign name" (and optional --context "...", --description "...").');
    const payload = {
      name,
      ...(typeof flags.description === 'string' ? { description: flags.description } : {}),
      ...(typeof flags.context === 'string' ? { context: flags.context } : {}),
    };
    const created = await midasFetch(baseUrl, '/api/campaigns', { method: 'POST', token: apiKey, body: payload });
    if (flags.json) {
      console.log(JSON.stringify(created, null, 2));
      return;
    }
    console.log(`${GREEN}✓ Campaign created${RESET}: ${created?.name || name} (${created?.id || '?'})`);
    return;
  }
  const campaigns = await midasFetch(baseUrl, '/api/campaigns', { token: apiKey });
  const list = Array.isArray(campaigns) ? campaigns : [];
  if (flags.json) {
    console.log(JSON.stringify(list, null, 2));
    return;
  }
  if (list.length === 0) {
    console.log(`${DIM}No campaigns yet. Create one with: midas campaigns create --name "..." --context "..."${RESET}`);
    return;
  }
  for (const c of list) {
    console.log(
      `${BOLD}${String(c.id).slice(0, 12)}${RESET}  ${c.name}  ${DIM}${c.status} · ${c._count?.leads ?? 0} leads · ${c._count?.drafts ?? 0} drafts${RESET}`
    );
  }
}

async function cliNewsletter(args: string[]) {
  const { positionals, flags } = parseCliFlags(args);
  const action = positionals[0] || 'list';
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  if (action === 'analytics') {
    const data = await midasFetch(baseUrl, '/api/town-crier/analytics', { token: apiKey });
    if (flags.json) {
      console.log(JSON.stringify(data, null, 2));
      return;
    }
    console.log(`${BOLD}Newsletter overview${RESET}`);
    console.log(`  Subscribers: ${data?.totalSubscribers ?? 0} · Broadcasts: ${data?.broadcastsCount ?? 0} · Sent: ${data?.totalSent ?? 0}`);
    if (data?.gongsCount !== undefined) console.log(`  Channels: ${data.gongsCount} · 30d net growth: ${data?.netGrowth30d ?? 0}`);
    return;
  }
  const data = await midasFetch(baseUrl, '/api/town-crier/gongs', { token: apiKey });
  const gongs = Array.isArray(data) ? data : Array.isArray(data?.gongs) ? data.gongs : [];
  if (flags.json) {
    console.log(JSON.stringify(gongs, null, 2));
    return;
  }
  if (gongs.length === 0) {
    console.log(`${DIM}No newsletter channels yet. Create one in the dashboard under Town Crier.${RESET}`);
    return;
  }
  for (const g of gongs) {
    console.log(
      `${BOLD}${g.slug}${RESET}  ${g.name}  ${DIM}${g._count?.recipients ?? 0} subscribers · ${g._count?.broadcasts ?? 0} broadcasts${RESET}`
    );
  }
}

async function cliContent(args: string[]) {
  const { positionals, flags } = parseCliFlags(args);
  const action = positionals[0] || 'draft';
  if (action !== 'draft') {
    throw new Error('Usage: midas content draft --topic "..." [--audience "..."] [--tone "..."] [--words 1200] [--gong <slug|id>]');
  }
  const topic = typeof flags.topic === 'string' ? flags.topic.trim() : '';
  if (topic.length < 3) throw new Error('Pass --topic "Your article topic".');
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  const started = await midasFetch(baseUrl, '/api/content/portfolio', {
    method: 'POST',
    token: apiKey,
    body: {
      topic,
      ...(typeof flags.audience === 'string' ? { audience: flags.audience } : {}),
      ...(typeof flags.tone === 'string' ? { tone: flags.tone } : {}),
      ...(typeof flags.words === 'string' ? { targetWords: Number(flags.words) || 1200 } : {}),
      ...(typeof flags.gong === 'string' ? { gongId: flags.gong } : {}),
      ...(typeof flags.keywords === 'string'
        ? { keywords: flags.keywords.split(',').map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(typeof flags.notes === 'string' ? { notes: flags.notes } : {}),
    },
  });
  const jobId = String(started?.jobId || '');
  if (!jobId) throw new Error('MIDAS did not return a content job id.');
  console.log(`${DIM}Job ${jobId} started — writing a 3+1+1 draft portfolio...${RESET}`);
  const deadline = Date.now() + 5 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const job = await midasFetch(baseUrl, `/api/content/jobs/${jobId}`, { token: apiKey });
    if (job?.status === 'DONE') {
      const drafts = Array.isArray(job?.result?.drafts) ? job.result.drafts : [];
      if (flags.json) {
        console.log(JSON.stringify(job.result, null, 2));
        return;
      }
      console.log(`${GREEN}✓ ${drafts.length} draft(s) ready${RESET}`);
      drafts.forEach((draft: any, index: number) => {
        console.log(`\n${BOLD}${index + 1}. ${draft.angle || 'Draft'}${RESET}`);
        console.log(`   ${draft.subject || '(no subject)'}`);
        if (draft.excerpt) console.log(`   ${DIM}${String(draft.excerpt).slice(0, 160)}${RESET}`);
      });
      return;
    }
    if (job?.status === 'FAILED') throw new Error(job?.error || 'Content generation failed.');
    if (job?.status === 'CANCELLED') throw new Error('Content generation was cancelled.');
    const progress = job?.result?.progress;
    if (progress?.stage) {
      output.write(
        `\r${DIM}${progress.stage}${progress.total ? ` (${progress.completed || 0}/${progress.total})` : ''}...${RESET}   `
      );
    }
  }
  throw new Error('Content generation is taking longer than expected. Check the dashboard in a minute.');
}

async function cliApi(args: string[]) {
  const { positionals, flags } = parseCliFlags(args);
  const method = (positionals[0] || '').toUpperCase();
  const apiPath = positionals[1];
  if (!method || !apiPath) {
    throw new Error('Usage: midas api <GET|POST|PUT|PATCH|DELETE> /api/path [--data \'{"key":"value"}\']');
  }
  const { apiKey, baseUrl } = await resolveApiKey(flags.key);
  let body: unknown;
  if (typeof flags.data === 'string') {
    try {
      body = JSON.parse(flags.data);
    } catch {
      throw new Error('--data must be valid JSON.');
    }
  }
  const data = await midasFetch(baseUrl, apiPath, { method, token: apiKey, body });
  console.log(JSON.stringify(data, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const rest = args.slice(1);
  if (cmd === 'init') {
    await scaffoldInit();
    return;
  }
  if (cmd === 'mcp') {
    await runMcpStdioBridge();
    return;
  }
  if (cmd === 'login') {
    await cliLogin(rest);
    return;
  }
  if (cmd === 'logout') {
    await cliLogout();
    return;
  }
  if (cmd === 'whoami') {
    await cliWhoami(rest);
    return;
  }
  if (cmd === 'campaigns') {
    await cliCampaigns(rest);
    return;
  }
  if (cmd === 'newsletter') {
    await cliNewsletter(rest);
    return;
  }
  if (cmd === 'content') {
    await cliContent(rest);
    return;
  }
  if (cmd === 'api') {
    await cliApi(rest);
    return;
  }

  console.log(`
${PURPLE}${BOLD}@midas-aem/client CLI${RESET}

Usage:
  npx @midas-aem/client login [--email you@example.com] [--url https://midas.pyrexxai.com] [--scopes "*"]
  npx @midas-aem/client login --key midas_live_...     Save an existing API key
  npx @midas-aem/client logout                         Remove the stored CLI login
  npx @midas-aem/client whoami                         Show the current account, host and key scopes
  npx @midas-aem/client campaigns list                 List campaigns with lead and draft counts
  npx @midas-aem/client campaigns create --name "..." --context "..."
  npx @midas-aem/client campaigns drafts list <campaignId>
  npx @midas-aem/client campaigns drafts update <campaignId> <draftId> --subject "..." --body-file copy.txt
  npx @midas-aem/client campaigns drafts create <campaignId> --subject "..." --body-file copy.txt [--use-case followup --step 1]
  npx @midas-aem/client newsletter list                List newsletter channels and subscriber counts
  npx @midas-aem/client newsletter analytics           Subscriber, broadcast and send summary
  npx @midas-aem/client content draft --topic "..." [--audience "..."] [--tone "..."] [--words 1200]
  npx @midas-aem/client api <METHOD> /api/path [--data '<json>']   Call any API route
  npx @midas-aem/client init                           Scaffold the SDK, Next.js proxy & modal component
  npx @midas-aem/client mcp                            Start the stdio-to-HTTP MCP bridge

Flags: --json (machine-readable output), --key <key>, --url <url>
`);
}

main().catch((err) => {
  console.error('\x1b[31mError:\x1b[0m', err?.message || err);
  process.exit(1);
});