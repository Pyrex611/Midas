#!/usr/bin/env node
/**
 * LIVE PLATFORM CHECK
 *
 * This script calls the deployed MIDAS platform over HTTPS. It never boots or calls a local server,
 * and it refuses localhost, loopback and plain-HTTP base URLs.
 *
 * Usage:
 *   npm run test:live                     # read-only checks (default)
 *   npm run test:live -- --stage=draft    # + AI campaign, newsletter draft and article draft (cleaned up)
 *   npm run test:live -- --stage=publish  # draft + WEB_ONLY publish (no email) then cleanup
 *   npm run test:live -- --stage=plan     # read + REST (API key) and MCP repo integrations plans (no PR)
 *   npm run test:live -- --stage=pr --confirm-pr   # opens a real PR to MIDAS_TEST_REPO (session or MCP approval flow)
 *
 * Credentials come from the process environment or an untracked .env.local file:
 *   MIDAS_BASE_URL       deployed HTTPS origin (default https://midas.pyrexxai.com)
 *   MIDAS_API_KEY        secret key (midas_live_...) with the scopes you want to verify
 *   MIDAS_SESSION_TOKEN  optional dashboard JWT for session-only checks / PR stage
 *   MIDAS_TEST_REPO      owner/repo used only by the plan and pr stages
 *   MIDAS_TEST_PRESET    newsletter_modal (default), blog_with_newsletter or custom
 *   MIDAS_TEST_GONG_ID   optional existing Gong for draft checks (otherwise a temporary Gong is created)
 *
 * Flags:
 *   --stage=read|draft|publish|plan|pr   stage to run (default read)
 *   --keep                               do not delete records created by draft/publish
 *   --confirm-pr                         required for --stage=pr (opens a real pull request)
 *   --open-via=session|mcp               pr transport (default session; mcp uses the Approvals page)
 *   --plan-transport=both|rest|mcp       plan stage transports (default both)
 *   --help                               show this help
 *
 * Secret values are never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_BASE_URL = 'https://midas.pyrexxai.com';
const STAGES = ['read', 'draft', 'publish', 'plan', 'pr'];
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PRESETS = ['newsletter_modal', 'blog_with_newsletter', 'custom'];

function loadEnvLocal(rootDir) {
  const file = path.join(rootDir, '.env.local');
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

export function validateBaseUrl(raw) {
  let parsed;
  try {
    parsed = new URL(String(raw || '').trim());
  } catch {
    throw new Error('MIDAS_BASE_URL is not a valid URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Live tests require an HTTPS MIDAS_BASE_URL; local or plain-HTTP targets are refused');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    /^127\./.test(host)
  ) {
    throw new Error('Live tests must call the deployed platform; localhost/loopback hosts are refused');
  }
  return parsed.origin;
}

function parseArgs(argv) {
  const opts = {
    stage: 'read',
    keep: false,
    confirmPr: false,
    openVia: 'session',
    planTransport: 'both',
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--keep') opts.keep = true;
    else if (arg === '--confirm-pr') opts.confirmPr = true;
    else if (arg.startsWith('--stage=')) opts.stage = arg.slice('--stage='.length);
    else if (arg.startsWith('--open-via=')) opts.openVia = arg.slice('--open-via='.length);
    else if (arg.startsWith('--plan-transport=')) opts.planTransport = arg.slice('--plan-transport='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!STAGES.includes(opts.stage)) throw new Error(`Invalid --stage. Use one of: ${STAGES.join(', ')}`);
  if (!['session', 'mcp'].includes(opts.openVia)) throw new Error('Invalid --open-via. Use session or mcp.');
  if (!['both', 'rest', 'mcp'].includes(opts.planTransport)) {
    throw new Error('Invalid --plan-transport. Use both, rest or mcp.');
  }
  return opts;
}

function printHelp() {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ \* ?/gm, '').trim());
}

function createReporter() {
  const rows = [];
  const add = (level, name, detail = '') => {
    rows.push({ level, name, detail });
    console.log(`${level.padEnd(4)} ${name}${detail ? ` — ${detail}` : ''}`);
  };
  return {
    pass: (name, detail) => add('PASS', name, detail),
    fail: (name, detail) => add('FAIL', name, detail),
    skip: (name, detail) => add('SKIP', name, detail),
    note: (name, detail) => add('NOTE', name, detail),
    counts: () => ({
      pass: rows.filter((r) => r.level === 'PASS').length,
      fail: rows.filter((r) => r.level === 'FAIL').length,
      skip: rows.filter((r) => r.level === 'SKIP').length,
      note: rows.filter((r) => r.level === 'NOTE').length,
    }),
  };
}

function safeError(data, fallback) {
  if (data && typeof data === 'object') {
    const err = data.error || data.message;
    if (typeof err === 'string' && err.trim()) return err.trim().slice(0, 240);
    if (typeof data.error?.message === 'string') return data.error.message.trim().slice(0, 240);
  }
  if (typeof data === 'string' && data.trim()) return data.trim().slice(0, 240);
  return fallback;
}

async function request(baseUrl, pathname, options = {}) {
  const { method = 'GET', token, body, timeoutMs = 30_000 } = options;
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

async function waitForJob(baseUrl, pathname, token, label, timeoutMs = 300_000) {
  const started = Date.now();
  let delay = 1500;
  while (Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay + 750, 4000);
    const res = await request(baseUrl, pathname, { token });
    if (res.status !== 200) {
      throw new Error(`${label} polling failed (${res.status}): ${safeError(res.data, 'no details')}`);
    }
    const job = res.data || {};
    if (job.status === 'DONE') return job.result;
    if (job.status === 'FAILED') {
      throw new Error(`${label} failed${job.result?.errorStatus ? ` (${job.result.errorStatus})` : ''}: ${job.error || 'no details'}`);
    }
  }
  throw new Error(`${label} did not finish within ${Math.round(timeoutMs / 1000)}s`);
}

function createClient(baseUrl, apiKey) {
  const mcp = async (method, params = {}, options = {}) => {
    const mount = options.mount || '/mcp';
    const token = options.auth === false ? undefined : (options.token || apiKey);
    const res = await request(baseUrl, mount, {
      method: 'POST',
      token,
      body: { jsonrpc: '2.0', id: Date.now() % 1_000_000, method, params },
      timeoutMs: options.timeoutMs || 300_000,
    });
    if (res.status !== 200) {
      const message = safeError(res.data, `HTTP ${res.status}`);
      throw new Error(`${method} on ${mount} failed (${res.status}): ${message}`);
    }
    if (res.data?.error) throw new Error(`${method} error: ${res.data.error.message || JSON.stringify(res.data.error)}`);
    return res.data?.result;
  };

  const tool = async (name, args = {}, options = {}) => {
    const result = await mcp('tools/call', { name, arguments: args }, options);
    if (result?.isError) {
      throw new Error(result.content?.[0]?.text || `${name} returned an error`);
    }
    return result?.structuredContent ?? result?.content?.[0]?.text ?? result;
  };

  return { mcp, tool };
}

async function readChecks(ctx) {
  const { baseUrl, apiKey, sessionToken, reporter } = ctx;

  const health = await request(baseUrl, '/api/health');
  if (health.status === 200 && health.data?.status === 'ok') reporter.pass('GET /api/health', `live platform ${baseUrl}`);
  else reporter.fail('GET /api/health', `status ${health.status}: ${safeError(health.data, 'unexpected response')}`);

  const deep = await request(baseUrl, '/api/health?deep=1');
  if (deep.status === 200 && deep.data?.status === 'ok') reporter.pass('GET /api/health?deep=1', 'database reachable');
  else reporter.fail('GET /api/health?deep=1', `status ${deep.status}: ${safeError(deep.data, 'health degraded')}`);

  const config = await request(baseUrl, '/api/config');
  if (config.status === 200) reporter.pass('GET /api/config', `auth provider: ${config.data?.auth?.provider || 'unknown'}`);
  else reporter.fail('GET /api/config', `status ${config.status}: ${safeError(config.data, 'unexpected response')}`);

  const fetchOk = async (name, pathname) => {
    const res = await request(baseUrl, pathname, { token: apiKey });
    if (res.status === 200) reporter.pass(name, '200 OK');
    else reporter.fail(name, `status ${res.status}: ${safeError(res.data, 'request failed')}`);
    return res;
  };

  await fetchOk('GET /api/town-crier/analytics (API key)', '/api/town-crier/analytics');
  const gongsRes = await fetchOk('GET /api/town-crier/gongs (API key)', '/api/town-crier/gongs');
  const gongs = Array.isArray(gongsRes.data?.gongs) ? gongsRes.data.gongs : [];
  await fetchOk('GET /api/town-crier/broadcasts (API key)', '/api/town-crier/broadcasts');
  await fetchOk('GET /api/town-crier/recipients (API key)', '/api/town-crier/recipients?page=1&pageSize=1');
  await fetchOk('GET /api/town-crier/consent-records (API key)', '/api/town-crier/consent-records?limit=1');
  await fetchOk('GET /api/town-crier/capture-sessions (API key)', '/api/town-crier/capture-sessions');
  await fetchOk('GET /api/town-crier/recipients/export (API key)', '/api/town-crier/recipients/export?format=json');
  if (gongs[0]) {
    await fetchOk('GET /api/town-crier/gongs/:id/sequences (API key)', `/api/town-crier/gongs/${encodeURIComponent(gongs[0].id)}/sequences`);
  } else {
    reporter.skip('GET /api/town-crier/gongs/:id/sequences (API key)', 'no Gong exists to inspect');
  }
  await fetchOk('GET /api/campaigns (API key)', '/api/campaigns');
  await fetchOk('GET /api/leads (API key)', '/api/leads');

  const ghStatus = await request(baseUrl, '/api/github/status?verify=1', { token: apiKey });
  let githubConnected = false;
  if (ghStatus.status === 200) {
    githubConnected = Boolean(ghStatus.data?.connected);
    if (githubConnected && ghStatus.data?.tokenStatus !== 'valid') {
      reporter.fail('GET /api/github/status?verify=1', `connection invalid: ${ghStatus.data?.tokenError || ghStatus.data?.tokenStatus || 'unknown'}`);
    } else {
      reporter.pass(
        'GET /api/github/status?verify=1 (integrations:read)',
        `connected=${githubConnected}${ghStatus.data?.billingPlan ? `, plan=${ghStatus.data.billingPlan}` : ''}, presets=${Array.isArray(ghStatus.data?.allowedIntegrationPresets) ? ghStatus.data.allowedIntegrationPresets.join('|') : 'unknown'}`
      );
    }
    if (githubConnected) {
      const repos = await request(baseUrl, '/api/github/repos', { token: apiKey });
      if (repos.status === 200 && Array.isArray(repos.data)) reporter.pass('GET /api/github/repos (integrations:read)', `${repos.data.length} repo(s) visible`);
      else reporter.fail('GET /api/github/repos (integrations:read)', `status ${repos.status}: ${safeError(repos.data, 'could not list repositories')}`);
    } else {
      reporter.skip('GET /api/github/repos (integrations:read)', 'GitHub is not connected for this workspace');
    }
  } else {
    reporter.fail('GET /api/github/status?verify=1 (integrations:read)', `status ${ghStatus.status}: ${safeError(ghStatus.data, 'request failed')}`);
  }

  const openPrAsKey = await request(baseUrl, '/api/github/open-pr', { method: 'POST', token: apiKey, body: {} });
  if (openPrAsKey.status === 403 && /dashboard session/i.test(String(openPrAsKey.data?.error || ''))) {
    reporter.pass('API key cannot open PR via REST (session-only)', '403 dashboard session required');
  } else {
    reporter.fail('API key cannot open PR via REST (session-only)', `expected 403 session-only, got ${openPrAsKey.status}`);
  }
  const connectAsKey = await request(baseUrl, '/api/github/connect-pat', { method: 'POST', token: apiKey, body: {} });
  if (connectAsKey.status === 403) reporter.pass('API key cannot change GitHub connection (session-only)', '403');
  else reporter.fail('API key cannot change GitHub connection (session-only)', `expected 403, got ${connectAsKey.status}`);

  // MCP public discovery and authenticated tool checks.
  const discover = await request(baseUrl, '/api/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'midas-live-check', version: '1.0.0' } } },
  });
  if (discover.status === 200 && discover.data?.result?.protocolVersion) reporter.pass('MCP /api/mcp initialize (public discovery)', `protocol ${discover.data.result.protocolVersion}`);
  else reporter.fail('MCP /api/mcp initialize (public discovery)', `status ${discover.status}: ${safeError(discover.data, 'unexpected response')}`);

  const protectedMount = await request(baseUrl, '/mcp', {
    method: 'POST',
    body: { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'midas-live-check', version: '1.0.0' } } },
  });
  const challenge = protectedMount.headers.get('www-authenticate') || '';
  if (protectedMount.status === 401 && challenge.includes('resource_metadata')) reporter.pass('MCP /mcp protects initialize', '401 with WWW-Authenticate metadata');
  else reporter.fail('MCP /mcp protects initialize', `expected 401 challenge, got ${protectedMount.status}`);

  const { mcp, tool } = createClient(baseUrl, apiKey);
  try {
    const init = await mcp('initialize', { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'midas-live-check', version: '1.0.0' } });
    reporter.pass('MCP /mcp initialize (API key)', `protocol ${init?.protocolVersion || 'unknown'}`);
    const list = await mcp('tools/list');
    const tools = Array.isArray(list?.tools) ? list.tools : [];
    const requiredTools = ['midas_github_integration_status', 'midas_plan_website_integration', 'midas_open_website_integration_pr'];
    const missing = requiredTools.filter((name) => !tools.some((t) => t.name === name));
    if (tools.length >= 38 && missing.length === 0) reporter.pass('MCP tools/list', `${tools.length} tools including GitHub integration tools`);
    else reporter.fail('MCP tools/list', `${tools.length} tools; missing ${missing.join(', ') || 'expected catalogue'}`);
  } catch (err) {
    reporter.fail('MCP authenticated discovery', err.message || String(err));
  }

  const callReadTool = async (name, args = {}) => {
    try {
      const out = await tool(name, args);
      reporter.pass(`MCP ${name}`, 'call succeeded');
      return out;
    } catch (err) {
      reporter.fail(`MCP ${name}`, err.message || String(err));
      return null;
    }
  };
  await callReadTool('midas_github_integration_status', { verify: true });
  const mcpGongs = await callReadTool('midas_list_gongs');
  await callReadTool('midas_list_broadcasts');
  await callReadTool('midas_list_campaigns');
  await callReadTool('midas_get_town_crier_analytics');

  if (sessionToken) {
    const approvals = await request(baseUrl, '/api/approvals', { token: sessionToken });
    if (approvals.status === 200) reporter.pass('Dashboard session accepted', 'GET /api/approvals 200');
    else reporter.fail('Dashboard session accepted', `status ${approvals.status}: ${safeError(approvals.data, 'session token rejected')}`);
  } else {
    reporter.skip('Dashboard session checks', 'MIDAS_SESSION_TOKEN not provided');
  }

  return { gongs, mcpGongs, githubConnected };
}

async function runDraftChecks(ctx, { publish = false } = {}) {
  const { baseUrl, apiKey, reporter } = ctx;
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
  const created = { campaignId: null, broadcastIds: [], gongId: null };

  try {
    let gongId = process.env.MIDAS_TEST_GONG_ID?.trim() || '';
    let gongSlug = '';
    if (gongId) {
      reporter.note('Draft target Gong', 'using MIDAS_TEST_GONG_ID from the environment');
    } else {
      const gongRes = await request(baseUrl, '/api/town-crier/gongs', {
        method: 'POST',
        token: apiKey,
        body: { name: `MIDAS Live Check ${stamp}`, slug: `midas-live-check-${stamp}`, cadence: 'weekly' },
      });
      if (gongRes.status === 201 && gongRes.data?.gong?.id) {
        gongId = gongRes.data.gong.id;
        gongSlug = gongRes.data.gong.slug || `midas-live-check-${stamp}`;
        created.gongId = gongId;
        reporter.pass('REST create temporary Gong (town_crier:write)', `id ${gongId}`);
      } else {
        throw new Error(`Could not create temporary Gong (${gongRes.status}): ${safeError(gongRes.data, 'check town_crier:write and Gong plan capacity, or set MIDAS_TEST_GONG_ID')}`);
      }
    }

    const mcp = createClient(baseUrl, apiKey);

    const campaign = await mcp.tool('midas_create_campaign', {
      name: `MIDAS Live Check Campaign ${stamp}`,
      objective: 'Verify live AI campaign creation without sending email.',
      context: 'Internal live verification campaign for MIDAS. No emails should be sent.',
      senderName: 'MIDAS Live Check',
    });
    const campaignId = campaign?.campaign?.id;
    if (campaign?.success && campaignId) {
      created.campaignId = campaignId;
      reporter.pass('MCP midas_create_campaign (AI)', `campaign ${campaignId}, draftsCreated=${campaign.draftsCreated ?? 'unknown'}`);
      const verifyCampaign = await request(baseUrl, `/api/campaigns/${encodeURIComponent(campaignId)}`, { token: apiKey });
      if (verifyCampaign.status === 200) reporter.pass('REST read created campaign', 'present via API key');
      else reporter.fail('REST read created campaign', `status ${verifyCampaign.status}: ${safeError(verifyCampaign.data, 'not readable')}`);
    } else {
      reporter.fail('MCP midas_create_campaign (AI)', 'response did not include a campaign id');
    }

    const issue = await mcp.tool('midas_draft_newsletter_issue', {
      gongIdOrSlug: gongSlug || gongId,
      subject: `MIDAS Live Check Issue ${stamp}`,
      slug: `midas-live-check-issue-${stamp}`,
      excerpt: 'Live verification draft.',
      body: '# Live verification issue\n\nThis draft was created by the MIDAS live platform harness. No emails should be sent.',
      deliveryMode: 'WEB_ONLY',
      templateStyle: 'card',
    });
    const issueId = issue?.broadcast?.id;
    if (issue?.success && issueId) {
      created.broadcastIds.push(issueId);
      reporter.pass('MCP midas_draft_newsletter_issue', `broadcast ${issueId}`);
    } else {
      reporter.fail('MCP midas_draft_newsletter_issue', 'response did not include a broadcast id');
    }

    const article = await mcp.tool('midas_draft_article', {
      topic: 'How small teams can publish a reliable internal newsletter',
      audience: 'small business owners',
      keywords: ['newsletter', 'publishing'],
      gongIdOrSlug: gongSlug || gongId,
      targetWords: 600,
      generateImage: false,
    });
    const articleId = article?.broadcast?.id;
    if (article?.success && articleId) {
      created.broadcastIds.push(articleId);
      reporter.pass('MCP midas_draft_article (AI blog draft)', `broadcast ${articleId}`);
      const broadcasts = await request(baseUrl, '/api/town-crier/broadcasts', { token: apiKey });
      const found = Array.isArray(broadcasts.data) && broadcasts.data.some((b) => b.id === issueId || b.id === articleId);
      if (broadcasts.status === 200 && found) reporter.pass('REST list includes live drafts', 'drafts visible through Town Crier REST');
      else reporter.fail('REST list includes live drafts', 'created drafts were not returned by GET /api/town-crier/broadcasts');
    } else {
      reporter.fail('MCP midas_draft_article (AI blog draft)', 'response did not include a broadcast id');
    }

    if (publish) {
      if (!issueId) {
        reporter.fail('MCP midas_publish_newsletter_issue (WEB_ONLY)', 'no draft issue to publish');
      } else {
        const published = await mcp.tool('midas_publish_newsletter_issue', { broadcastId: issueId, deliveryMode: 'WEB_ONLY' });
        if (published?.success && published?.deliveryMode === 'WEB_ONLY') {
          reporter.pass('MCP midas_publish_newsletter_issue (WEB_ONLY, no email)', published.publishedUrl || 'published');
          if (typeof published.publishedUrl === 'string' && published.publishedUrl.startsWith(baseUrl)) {
            const page = await request(baseUrl, published.publishedUrl.slice(baseUrl.length));
            if (page.status === 200) reporter.pass('Published web archive responds', '200 OK');
            else reporter.fail('Published web archive responds', `status ${page.status}`);
          }
        } else {
          reporter.fail('MCP midas_publish_newsletter_issue (WEB_ONLY, no email)', 'response did not confirm WEB_ONLY publish');
        }
      }
    }
  } catch (err) {
    reporter.fail(`Live draft stage (${publish ? 'publish' : 'draft'})`, err.message || String(err));
  } finally {
    if (ctx.opts.keep) {
      reporter.note('Cleanup skipped', `--keep was set; created records: ${JSON.stringify(created)}`);
    } else {
      for (const id of created.broadcastIds) {
        const res = await request(baseUrl, `/api/town-crier/broadcasts/${encodeURIComponent(id)}`, { method: 'DELETE', token: apiKey });
        if (res.status === 200 || res.status === 404) reporter.pass('Cleanup temporary broadcast', `${id} removed`);
        else reporter.fail('Cleanup temporary broadcast', `${id} status ${res.status}: ${safeError(res.data, 'delete failed')}`);
      }
      if (created.campaignId) {
        const res = await request(baseUrl, `/api/campaigns/${encodeURIComponent(created.campaignId)}`, { method: 'DELETE', token: apiKey });
        if (res.status === 204 || res.status === 404) reporter.pass('Cleanup temporary campaign', `${created.campaignId} removed`);
        else reporter.fail('Cleanup temporary campaign', `${created.campaignId} status ${res.status}: ${safeError(res.data, 'delete failed')}`);
      }
      if (created.gongId) {
        const res = await request(baseUrl, `/api/town-crier/gongs/${encodeURIComponent(created.gongId)}`, { method: 'DELETE', token: apiKey });
        if (res.status === 200 || res.status === 404) reporter.pass('Cleanup temporary Gong', `${created.gongId} removed`);
        else reporter.fail('Cleanup temporary Gong', `${created.gongId} status ${res.status}: ${safeError(res.data, 'delete failed')}`);
      }
    }
  }
  return { stamp };
}

function requireTestRepo() {
  const repo = (process.env.MIDAS_TEST_REPO || '').trim();
  if (!REPO_RE.test(repo) || repo.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('MIDAS_TEST_REPO must be set to a test repository in owner/repo format for plan/pr stages');
  }
  const preset = (process.env.MIDAS_TEST_PRESET || 'newsletter_modal').trim();
  if (!PRESETS.includes(preset)) throw new Error('MIDAS_TEST_PRESET must be newsletter_modal, blog_with_newsletter or custom');
  return { repo, preset };
}

async function restPlan(baseUrl, token, repo, preset, jobPathPrefix, reporter, label) {
  const started = Date.now();
  const start = await request(baseUrl, '/api/github/plan-pr', {
    method: 'POST',
    token,
    body: { repoFullName: repo, preset, goal: 'Live platform verification plan for MIDAS website integration.' },
  });
  if (start.status !== 202 || !start.data?.jobId) {
    throw new Error(`plan start failed (${start.status}): ${safeError(start.data, 'no job id')}`);
  }
  reporter.pass(`${label} plan queued`, `job ${start.data.jobId}`);
  const plan = await waitForJob(baseUrl, `${jobPathPrefix}${encodeURIComponent(start.data.jobId)}`, token, label);
  if (!plan || !Array.isArray(plan.files) || plan.files.length === 0 || typeof plan.planToken !== 'string') {
    throw new Error(`${label} plan result is missing files or a plan token`);
  }
  reporter.pass(`${label} plan generated`, `${plan.files.length} file(s), framework=${plan.framework || 'unknown'}, ${Math.round((Date.now() - started) / 1000)}s`);
  return plan;
}

async function runPlanChecks(ctx) {
  const { baseUrl, apiKey, reporter } = ctx;
  const { repo, preset } = requireTestRepo();
  const mcp = createClient(baseUrl, apiKey);
  let mcpPlanId = null;

  if (ctx.opts.planTransport !== 'mcp') {
    try {
      const plan = await restPlan(baseUrl, apiKey, repo, preset, '/api/github/jobs/', reporter, 'REST API-key');
      ctx.restPlanResult = plan;
    } catch (err) {
      reporter.fail('REST API-key GitHub plan', err.message || String(err));
    }
  } else {
    reporter.skip('REST API-key GitHub plan', '--plan-transport=mcp');
  }

  if (ctx.opts.planTransport !== 'rest') {
    try {
      const started = Date.now();
      const plan = await mcp.tool('midas_plan_website_integration', {
        repoFullName: repo,
        preset,
        goal: 'Live platform verification plan for MIDAS website integration.',
      });
      if (!plan?.success || !plan?.planId || !Array.isArray(plan.files) || plan.files.length === 0) {
        throw new Error('MCP plan response did not include planId and files');
      }
      mcpPlanId = plan.planId;
      ctx.mcpPlanId = plan.planId;
      reporter.pass('MCP midas_plan_website_integration', `${plan.files.length} file(s), planId=${plan.planId}, ${Math.round((Date.now() - started) / 1000)}s`);
    } catch (err) {
      reporter.fail('MCP midas_plan_website_integration', err.message || String(err));
    }
  } else {
    reporter.skip('MCP midas_plan_website_integration', '--plan-transport=rest');
  }
  return { mcpPlanId };
}

async function runPrChecks(ctx) {
  const { baseUrl, apiKey, sessionToken, reporter, opts } = ctx;
  if (!opts.confirmPr) {
    reporter.fail('PR stage guard', '--stage=pr requires --confirm-pr because it opens a real pull request');
    return;
  }
  if (!sessionToken) {
    reporter.fail('PR stage session', 'MIDAS_SESSION_TOKEN is required to approve/open the pull request');
    return;
  }
  const { repo, preset } = requireTestRepo();

  if (opts.openVia === 'session') {
    try {
      const plan = await restPlan(baseUrl, sessionToken, repo, preset, '/api/ai/agent-jobs/', reporter, 'Session REST');
      const openStart = await request(baseUrl, '/api/github/open-pr', {
        method: 'POST',
        token: sessionToken,
        body: {
          repoFullName: repo,
          baseBranch: plan.baseBranch,
          preset: plan.preset || preset,
          planToken: plan.planToken,
          prTitle: plan.prTitle,
          prBody: plan.prBody,
          files: plan.files,
        },
      });
      if (openStart.status !== 202 || !openStart.data?.jobId) {
        throw new Error(`open-pr start failed (${openStart.status}): ${safeError(openStart.data, 'no job id')}`);
      }
      reporter.pass('Session REST open-pr queued', `job ${openStart.data.jobId}`);
      const opened = await waitForJob(baseUrl, `/api/ai/agent-jobs/${encodeURIComponent(openStart.data.jobId)}`, sessionToken, 'Session PR open');
      if (opened?.success && opened?.prUrl) reporter.pass('Session REST pull request opened', `${opened.prUrl} (${opened.filesCommitted?.length || 0} file(s))`);
      else reporter.fail('Session REST pull request opened', 'response did not include success and prUrl');
    } catch (err) {
      reporter.fail('Session REST PR flow', err.message || String(err));
    }
    return;
  }

  // MCP approval flow: plan, request approval, approve via dashboard session, then open through MCP.
  try {
    const mcp = createClient(baseUrl, apiKey);
    let planId = ctx.mcpPlanId;
    if (!planId) {
      const started = Date.now();
      const plan = await mcp.tool('midas_plan_website_integration', {
        repoFullName: repo,
        preset,
        goal: 'Live platform verification plan for approval-gated MCP pull request.',
      });
      planId = plan?.planId;
      reporter.pass('MCP plan for PR', `planId=${planId}, ${Math.round((Date.now() - started) / 1000)}s`);
    }
    const requestApproval = await mcp.tool('midas_open_website_integration_pr', { planId, confirmSend: true });
    const approvalId = requestApproval?.approvalId;
    if (!requestApproval?.requiresApproval || !approvalId) {
      throw new Error('MCP open did not return requiresApproval and approvalId');
    }
    reporter.pass('MCP PR request waiting for human approval', `approvalId=${approvalId}`);
    const decision = await request(baseUrl, `/api/approvals/${encodeURIComponent(approvalId)}/decision`, {
      method: 'POST',
      token: sessionToken,
      body: { approve: true },
    });
    if (decision.status !== 200) throw new Error(`approval decision failed (${decision.status}): ${safeError(decision.data, 'not approved')}`);
    reporter.pass('Human approval recorded via dashboard session', approvalId);
    const opened = await mcp.tool('midas_open_website_integration_pr', { planId, confirmSend: true, approvalId });
    if (opened?.success && opened?.prUrl) reporter.pass('MCP approval-gated pull request opened', `${opened.prUrl} (${opened.filesCommitted?.length || 0} file(s))`);
    else reporter.fail('MCP approval-gated pull request opened', 'response did not include success and prUrl');
  } catch (err) {
    reporter.fail('MCP approval-gated PR flow', err.message || String(err));
  }
}

async function main() {
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return 0;
  }

  const reporter = createReporter();
  let baseUrl;
  try {
    baseUrl = validateBaseUrl(process.env.MIDAS_BASE_URL || DEFAULT_BASE_URL);
  } catch (err) {
    reporter.fail('Base URL safety check', err.message || String(err));
    console.log('\nNo local server was started; set MIDAS_BASE_URL to the deployed HTTPS host.');
    return 1;
  }
  const apiKey = (process.env.MIDAS_API_KEY || '').trim();
  const sessionToken = (process.env.MIDAS_SESSION_TOKEN || '').trim();
  if (!apiKey) {
    reporter.fail('MIDAS_API_KEY', 'missing; add it to the environment or an untracked .env.local file');
    return 1;
  }

  console.log(`MIDAS live platform check — host ${baseUrl}, stage ${opts.stage}`);
  console.log(`Credentials: API key present, dashboard session ${sessionToken ? 'present' : 'not provided'}. Values are never printed.`);

  const ctx = { baseUrl, apiKey, sessionToken, opts, reporter };
  await readChecks(ctx);

  if (opts.stage === 'draft') await runDraftChecks(ctx, { publish: false });
  if (opts.stage === 'publish') await runDraftChecks(ctx, { publish: true });
  if (opts.stage === 'plan') await runPlanChecks(ctx);
  if (opts.stage === 'pr') await runPrChecks(ctx);

  const counts = reporter.counts();
  console.log(`\nSummary: ${counts.pass} passed, ${counts.fail} failed, ${counts.skip} skipped, ${counts.note} note(s).`);
  console.log('All network checks ran against the live host above; no local server was started.');
  return counts.fail > 0 ? 1 : 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`Live platform check could not run: ${err?.message || err}`);
      process.exit(1);
    });
}
