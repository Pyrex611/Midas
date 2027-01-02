import crypto from 'crypto';
import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { planGuardService } from './billing/planGuard.service';
import { aiService } from './ai.service';
import { AIProvider } from './ai/types';
import { logger } from '../config/logger';
import { assertSafeIntegrationFiles, IntegrationFileOperation, isIntegrationTestPath } from '../lib/prPathPolicy';
import { parseModelJson } from '../lib/safeJson';
import { IntegrationPreset } from './billing/plans';
import {
  buildRepoContext,
  classifySnapshot,
  contextPromptSummary,
  detectFramework,
  detectPackageManager,
  detectTestRunner,
  extractEnvExampleKeys,
  RepoContext,
  RepoFileSnapshot,
  selectRelevantRepoPaths,
} from '../lib/repoContext';
import { integrationCodeHash, signIntegrationPlan, verifyIntegrationPlan } from '../lib/integrationPlanToken';
import { buildLineDiff } from '../lib/textDiff';
import { normalizeRepoFullName } from '../lib/githubRepo';

const INTEGRATION_MAX_OUTPUT_TOKENS = 4096;
const INTEGRATION_FILE_CONCURRENCY = 3;
const MAX_CONTEXT_FILES = 10;
const MAX_CONTEXT_FILE_BYTES = 20_000;
const MAX_CONTEXT_TOTAL_BYTES = 60_000;

async function mapWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runWorker = async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
  return results;
}

export interface GeneratedRepoFile {
  path: string;
  description: string;
  code: string;
  operation?: IntegrationFileOperation;
  baseSha?: string | null;
  diff?: string;
}

export interface IntegrationValidationCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface IntegrationPlanResult {
  framework: string;
  baseBranch: string;
  preset: IntegrationPreset;
  files: GeneratedRepoFile[];
  prTitle: string;
  prBody: string;
  repoContext: Omit<RepoContext, 'relevantFiles'> & {
    relevantFiles: Array<Omit<RepoFileSnapshot, 'content'>>;
  };
  validation: { checks: IntegrationValidationCheck[] };
  planToken: string;
}

export interface IntegrationPlanCheckpoint {
  manifest: {
    framework: string;
    prTitle: string;
    prBody: string;
    testPlan?: string;
    files: Array<{ path: string; description: string; operation: IntegrationFileOperation; baseSha?: string | null }>;
  };
  completed: GeneratedRepoFile[];
  pending: Array<{ path: string; description: string; operation: IntegrationFileOperation; baseSha?: string | null }>;
}

export interface IntegrationPlanProgress {
  stage: string;
  completed: number;
  total: number;
}

export type IntegrationPlanStepOutcome =
  | { done: true; result: IntegrationPlanResult }
  | { done: false; checkpoint: IntegrationPlanCheckpoint; progress: IntegrationPlanProgress };

export class GitHubAppService {
  private isGitHubAppConfigured(): boolean {
    return Boolean(
      process.env.GITHUB_APP_ID &&
        process.env.GITHUB_APP_PRIVATE_KEY &&
        process.env.GITHUB_APP_SLUG
    );
  }

  public getAppInstallUrl(): string | null {
    const slug = process.env.GITHUB_APP_SLUG?.trim();
    if (!slug) return null;
    return `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
  }

  private createAppJwt(): string {
    const appId = process.env.GITHUB_APP_ID?.trim();
    const rawPem = process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, '\n');
    if (!appId || !rawPem) {
      throw new Error('GitHub App credentials (GITHUB_APP_ID / GITHUB_APP_PRIVATE_KEY) are not configured');
    }

    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId })
    ).toString('base64url');
    const signingInput = `${header}.${payload}`;
    const signature = crypto.createSign('RSA-SHA256').update(signingInput).sign(rawPem, 'base64url');
    return `${signingInput}.${signature}`;
  }

  private async getInstallationToken(installationId: string): Promise<string> {
    const jwt = this.createAppJwt();
    const res = await fetch(
      `https://api.github.com/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'MIDAS-Platform/1.0',
        },
        signal: AbortSignal.timeout(8_000),
      }
    );
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      const err = new Error(data.message || `GitHub App token exchange failed (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data.token;
  }

  private async resolveTokenForUser(userId: string): Promise<{ token: string; connection: any }> {
    const conn = await prisma.gitHubConnection.findUnique({ where: { userId } });
    if (!conn) {
      throw new Error('No GitHub repository connection configured yet. Connect via GitHub App or Personal Token first.');
    }

    if (conn.authType === 'APP_INSTALLATION' && conn.installationId) {
      const token = await this.getInstallationToken(conn.installationId);
      return { token, connection: conn };
    }

    const pat = tryDecrypt(conn.tokenEncrypted);
    if (!pat) {
      throw new Error('Stored GitHub token could not be decrypted. Please reconnect your GitHub token.');
    }
    return { token: pat, connection: conn };
  }

  private async ghFetch(token: string, urlPath: string, init?: RequestInit) {
    const res = await fetch(`https://api.github.com${urlPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'MIDAS-Platform/1.0',
        ...(init?.headers || {}),
      },
      signal: AbortSignal.timeout(12_000),
    });
    const text = await res.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
    if (!res.ok) {
      const err = new Error(data.message || `GitHub API error (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data;
  }

  public async getStatus(userId: string, verify = false) {
    const conn = await prisma.gitHubConnection.findUnique({
      where: { userId },
      select: {
        id: true,
        authType: true,
        installationId: true,
        accountLogin: true,
        selectedRepo: true,
        defaultBranch: true,
        updatedAt: true,
      },
    });
    // Optional live check so an expired or revoked token is reported instead of failing later.
    let tokenStatus: 'valid' | 'invalid' | 'unchecked' = 'unchecked';
    let tokenError: string | undefined;
    if (verify && conn) {
      try {
        const { token } = await this.resolveTokenForUser(userId);
        if (conn.authType === 'APP_INSTALLATION') {
          await this.ghFetch(token, '/installation/repositories?per_page=1');
        } else {
          await this.ghFetch(token, '/user');
        }
        tokenStatus = 'valid';
      } catch (err: any) {
        tokenStatus = 'invalid';
        tokenError = /credentials .* not configured/i.test(String(err?.message))
          ? 'The MIDAS GitHub app is not configured on this server, so this connection cannot be used. Reconnect with a token.'
          : /Bad credentials|401|expired|revoked/i.test(String(err?.message))
            ? 'GitHub rejected this connection. The token expired, was revoked, or the app was uninstalled.'
            : String(err?.message || 'GitHub could not be reached.').slice(0, 200);
      }
    }
    let allowedIntegrationPresets: IntegrationPreset[] = ['newsletter_modal'];
    let billingPlan: string | null = null;
    try {
      const access = await planGuardService.getOrInitSubscription(userId);
      allowedIntegrationPresets = access.config.allowedIntegrationPresets;
      billingPlan = access.isAdmin ? 'ADMIN' : access.config.tier;
    } catch {}
    return {
      connected: Boolean(conn),
      tokenStatus,
      tokenError,
      authType: conn?.authType || null,
      githubAppConfigured: this.isGitHubAppConfigured(),
      installUrl: this.getAppInstallUrl(),
      manageAccessUrl:
        conn?.authType === 'APP_INSTALLATION'
          ? conn.installationId
            ? `https://github.com/settings/installations/${encodeURIComponent(conn.installationId)}`
            : 'https://github.com/settings/installations'
          : conn?.authType === 'PERSONAL_TOKEN'
          ? 'https://github.com/settings/personal-access-tokens'
          : null,
      connection: conn,
      allowedIntegrationPresets,
      billingPlan,
    };
  }

  public async connectWithPat(userId: string, tokenInput: string, selectedRepo?: string) {
    await planGuardService.assertIntegrationPresetAccess(userId, 'newsletter_modal');

    const cleanToken = tokenInput.trim();
    if (!cleanToken) throw new Error('GitHub token is required');
    let normalizedRepo: string | undefined;
    if (selectedRepo !== undefined && String(selectedRepo).trim() !== '') {
      const normalized = normalizeRepoFullName(selectedRepo);
      if (!normalized) throw new Error('selectedRepo must be in owner/repo format');
      normalizedRepo = normalized;
    }
    const userInfo = await this.ghFetch(cleanToken, '/user');

    let defaultBranch: string | null = null;
    if (normalizedRepo) {
      const repoData = await this.ghFetch(cleanToken, `/repos/${normalizedRepo}`);
      defaultBranch = repoData.default_branch || 'main';
    }

    const saved = await prisma.gitHubConnection.upsert({
      where: { userId },
      update: {
        authType: 'PERSONAL_TOKEN',
        tokenEncrypted: encrypt(cleanToken),
        accountLogin: userInfo.login,
        ...(normalizedRepo ? { selectedRepo: normalizedRepo } : {}),
        ...(defaultBranch ? { defaultBranch } : {}),
      },
      create: {
        userId,
        authType: 'PERSONAL_TOKEN',
        tokenEncrypted: encrypt(cleanToken),
        accountLogin: userInfo.login,
        selectedRepo: normalizedRepo || null,
        defaultBranch,
      },
    });

    return {
      connected: true,
      authType: saved.authType,
      accountLogin: saved.accountLogin,
      selectedRepo: saved.selectedRepo,
      defaultBranch: saved.defaultBranch,
    };
  }

  public async connectInstallation(userId: string, installationId: string) {
    await planGuardService.assertIntegrationPresetAccess(userId, 'newsletter_modal');

    const token = await this.getInstallationToken(installationId.trim());
    const reposData = await this.ghFetch(token, '/installation/repositories?per_page=10');
    const firstRepo = reposData.repositories?.[0];

    const saved = await prisma.gitHubConnection.upsert({
      where: { userId },
      update: {
        authType: 'APP_INSTALLATION',
        installationId: installationId.trim(),
        accountLogin: firstRepo?.owner?.login || null,
        selectedRepo: firstRepo?.full_name || null,
        defaultBranch: firstRepo?.default_branch || 'main',
      },
      create: {
        userId,
        authType: 'APP_INSTALLATION',
        installationId: installationId.trim(),
        accountLogin: firstRepo?.owner?.login || null,
        selectedRepo: firstRepo?.full_name || null,
        defaultBranch: firstRepo?.default_branch || 'main',
      },
    });

    return saved;
  }

  public async disconnect(userId: string) {
    await prisma.gitHubConnection.deleteMany({ where: { userId } });
  }

  public async listRepos(userId: string) {
    const { token, connection } = await this.resolveTokenForUser(userId);
    if (connection.authType === 'APP_INSTALLATION') {
      const data = await this.ghFetch(token, '/installation/repositories?per_page=50');
      return (data.repositories || []).map((r: any) => ({
        fullName: r.full_name,
        defaultBranch: r.default_branch,
        private: r.private,
      }));
    }
    // Up to 300 repositories (3 pages) so widening the token's scope is visible in the picker.
    const all: any[] = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await this.ghFetch(token, `/user/repos?sort=updated&per_page=100&page=${page}`);
      if (!Array.isArray(batch)) break;
      all.push(...batch);
      if (batch.length < 100) break;
    }
    return all.map((r: any) => ({
      fullName: r.full_name,
      defaultBranch: r.default_branch,
      private: r.private,
    }));
  }

  /** Recent GitHub integration jobs for the current user, including the last failure reason for debugging. */
  public async listRecentJobs(userId: string, limit = 8) {
    const rows = await prisma.agentJob.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: { id: true, status: true, input: true, result: true, error: true, createdAt: true, updatedAt: true },
    });
    return rows
      .filter((row) => String((row.input as Record<string, unknown> | null)?.kind || '').startsWith('github_'))
      .slice(0, Math.min(20, Math.max(1, limit)))
      .map((row) => {
        const input = (row.input && typeof row.input === 'object' ? row.input : {}) as Record<string, unknown>;
        const result = (row.result && typeof row.result === 'object' && !Array.isArray(row.result) ? row.result : null) as Record<string, unknown> | null;
        return {
          id: row.id,
          kind: String(input.kind || 'github'),
          status: row.status,
          repoFullName: input.repoFullName ? String(input.repoFullName) : null,
          preset: input.preset ? String(input.preset) : null,
          prNumber: typeof result?.prNumber === 'number' ? result.prNumber : null,
          prUrl: result?.prUrl ? String(result.prUrl) : null,
          fileCount: Array.isArray(result?.files) ? result.files.length : null,
          error: row.error || null,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
      });
  }

  /** Bounded repository tree shown to the user before they confirm an integration plan. */
  public async getRepoTree(userId: string, repoFullNameInput: string) {
    const repoFullName = normalizeRepoFullName(repoFullNameInput);
    if (!repoFullName) throw new Error('repoFullName must be in owner/repo format');
    const { token } = await this.resolveTokenForUser(userId);
    const repoMeta = await this.ghFetch(token, `/repos/${repoFullName}`);
    const defaultBranch = repoMeta.default_branch || 'main';
    const treeData = await this.ghFetch(
      token,
      `/repos/${repoFullName}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`
    );
    const blobs = (treeData.tree || []).filter((t: any) => t.type === 'blob');
    const entries = blobs.slice(0, 300).map((t: any) => ({
      path: String(t.path || ''),
      size: typeof t.size === 'number' ? t.size : null,
    }));
    return {
      repoFullName,
      defaultBranch,
      totalFiles: blobs.length,
      truncated: Boolean(treeData.truncated) || blobs.length > entries.length,
      entries,
    };
  }

  /** Pull request state and check-run results for the deployment panel shown after opening a PR. */
  public async getPullRequestStatus(userId: string, repoFullNameInput: string, pullNumberInput: number | string) {
    const repoFullName = normalizeRepoFullName(repoFullNameInput);
    if (!repoFullName) throw new Error('repoFullName must be in owner/repo format');
    const prNumber = Number(pullNumberInput);
    if (!Number.isInteger(prNumber) || prNumber <= 0) throw new Error('pullNumber must be a positive integer');
    const { token } = await this.resolveTokenForUser(userId);
    const pr = await this.ghFetch(token, `/repos/${repoFullName}/pulls/${prNumber}`);
    const headSha = String(pr?.head?.sha || '');
    let checks: Array<{ name: string; status: string; conclusion: string | null; url: string | null }> = [];
    if (headSha) {
      const runs = await this.ghFetch(token, `/repos/${repoFullName}/commits/${headSha}/check-runs?per_page=50`).catch(() => null);
      checks = (runs?.check_runs || []).map((c: any) => ({
        name: String(c.name || 'check'),
        status: String(c.status || 'queued'),
        conclusion: c.conclusion ? String(c.conclusion) : null,
        url: c.html_url ? String(c.html_url) : null,
      }));
    }
    const isOk = (c: { status: string; conclusion: string | null }) =>
      c.status === 'completed' && ['success', 'neutral', 'skipped'].includes(String(c.conclusion));
    return {
      repoFullName,
      prNumber,
      state: String(pr?.state || 'open'),
      draft: Boolean(pr?.draft),
      merged: Boolean(pr?.merged),
      mergeableState: pr?.mergeable_state ? String(pr.mergeable_state) : null,
      htmlUrl: pr?.html_url ? String(pr.html_url) : null,
      headSha,
      checks,
      summary: {
        total: checks.length,
        passed: checks.filter(isOk).length,
        failed: checks.filter((c) => c.status === 'completed' && !isOk(c)).length,
        pending: checks.filter((c) => c.status !== 'completed').length,
      },
    };
  }

  private extractGeneratedFileCode(raw: string): string {
    let text = String(raw || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();
    if (!text) return '';
    if (/^```/.test(text)) {
      const firstNewline = text.indexOf('\n');
      const lastFence = text.lastIndexOf('```');
      if (firstNewline !== -1 && lastFence > firstNewline) {
        text = text.slice(firstNewline + 1, lastFence).trim();
      }
    } else if (text.startsWith('{')) {
      const wrapped = parseModelJson<{ code?: unknown }>(text);
      if (wrapped && typeof wrapped.code === 'string') text = wrapped.code.trim();
    }
    return text.trim();
  }

  private validateIntegrationManifest(
    rawOut: unknown,
    existingPaths: string[],
    preset: IntegrationPreset,
    context: RepoContext
  ): {
    framework: string;
    prTitle: string;
    prBody: string;
    testPlan: string;
    files: Array<{ path: string; description: string; operation: IntegrationFileOperation; baseSha?: string | null }>;
  } | null {
    if (!rawOut || typeof rawOut !== 'object') return null;
    const out = rawOut as Record<string, unknown>;
    if (!Array.isArray(out.files) || out.files.length === 0 || out.files.length > 12) return null;
    if (preset === 'blog_with_newsletter' && out.files.length < 3) return null;
    if (preset === 'blog' && out.files.length < 2) return null;

    const updateEligible = new Map(context.relevantFiles.map((f) => [f.path.toLowerCase(), f]));
    const allowedUpdates = new Set(context.updateEligiblePaths.map((p) => p.toLowerCase()));
    const files: Array<{ path: string; description: string; operation: IntegrationFileOperation; baseSha?: string | null }> = [];
    for (const entry of out.files) {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const path = typeof item.path === 'string' ? item.path.trim() : '';
      const description = typeof item.description === 'string' ? item.description.trim() : '';
      if (!path || !description) return null;
      const rawAction = String(item.action ?? item.operation ?? 'create').toLowerCase();
      if (rawAction !== 'create' && rawAction !== 'update') return null;
      const operation = rawAction as IntegrationFileOperation;
      let baseSha: string | null = null;
      if (operation === 'update') {
        const lower = path.toLowerCase();
        if (!allowedUpdates.has(lower)) return null;
        const snapshot = updateEligible.get(lower);
        if (!snapshot) return null;
        baseSha = snapshot.sha || null;
      }
      files.push({ path, description: description.slice(0, 240), operation, baseSha });
    }
    if (new Set(files.map((f) => f.path.toLowerCase())).size !== files.length) return null;
    if (files.filter((f) => f.operation === 'update').length > 4) return null;
    if (context.testRunner && !files.some((f) => isIntegrationTestPath(f.path))) return null;

    try {
      assertSafeIntegrationFiles(
        files.map((f) => ({ path: f.path, code: '// MIDAS integration placeholder', operation: f.operation })),
        existingPaths,
        { preset, updatablePaths: context.updateEligiblePaths }
      );
    } catch {
      return null;
    }

    return {
      framework: typeof out.framework === 'string' && out.framework.trim() ? out.framework.trim() : context.framework || 'nextjs-app',
      prTitle:
        typeof out.prTitle === 'string' && out.prTitle.trim()
          ? out.prTitle.trim()
          : 'feat: integrate MIDAS newsletter & blog components',
      prBody:
        typeof out.prBody === 'string' && out.prBody.trim()
          ? out.prBody.trim()
          : 'Automated Pull Request generated by MIDAS GitHub Integration.',
      testPlan: typeof out.testPlan === 'string' ? out.testPlan.trim().slice(0, 1200) : '',
      files,
    };
  }

  private async readBoundedRepoContext(
    token: string,
    repoFullName: string,
    baseBranch: string,
    treeData: any,
    preset: IntegrationPreset
  ): Promise<{ repoPaths: string[]; context: RepoContext }> {
    const repoPaths: string[] = (treeData.tree || [])
      .filter((item: any) => item.type === 'blob')
      .map((item: any) => String(item.path));
    const selectedPaths = selectRelevantRepoPaths(repoPaths, preset);
    const relevantFiles: RepoFileSnapshot[] = [];
    let totalBytes = 0;

    for (const path of selectedPaths) {
      if (relevantFiles.length >= MAX_CONTEXT_FILES || totalBytes >= MAX_CONTEXT_TOTAL_BYTES) break;
      try {
        const encodedPath = path.split('/').map(encodeURIComponent).join('/');
        const data = await this.ghFetch(
          token,
          `/repos/${repoFullName}/contents/${encodedPath}?ref=${encodeURIComponent(baseBranch)}`
        );
        if (!data || typeof data.content !== 'string' || Array.isArray(data)) continue;
        const buffer = Buffer.from(data.content, 'base64');
        const remaining = MAX_CONTEXT_TOTAL_BYTES - totalBytes;
        const limit = Math.min(MAX_CONTEXT_FILE_BYTES, remaining);
        const truncated = buffer.length > limit;
        const slice = truncated ? buffer.subarray(0, limit) : buffer;
        if (slice.length === 0) continue;
        totalBytes += slice.length;
        relevantFiles.push(
          classifySnapshot(path, slice.toString('utf8'), String(data.sha || ''), truncated)
        );
      } catch (err: any) {
        logger.debug(
          { repo: repoFullName, path, error: String(err?.message || err).slice(0, 120) },
          '[GITHUB-INTEGRATION] skipped optional repo file'
        );
      }
    }

    let envExampleKeys: string[] = [];
    const envExamplePath = repoPaths.find((p) => p === '.env.example' || p === '.env.sample' || p === '.env.template');
    if (envExamplePath) {
      try {
        const data = await this.ghFetch(
          token,
          `/repos/${repoFullName}/contents/${encodeURIComponent(envExamplePath)}?ref=${encodeURIComponent(baseBranch)}`
        );
        if (data && typeof data.content === 'string') {
          envExampleKeys = extractEnvExampleKeys(Buffer.from(data.content, 'base64').toString('utf8').slice(0, 4000));
        }
      } catch {}
    }

    const packageJson = relevantFiles.find((f) => f.path.toLowerCase() === 'package.json');
    const context = buildRepoContext({
      framework: detectFramework(repoPaths),
      packageManager: detectPackageManager(repoPaths),
      testRunner: detectTestRunner(packageJson?.content || '', repoPaths),
      relevantFiles,
      envExampleKeys,
      totalPaths: repoPaths.length,
      treeTruncated: Boolean(treeData.truncated),
    });
    return { repoPaths, context };
  }

  private buildIntegrationValidation(
    context: RepoContext,
    files: GeneratedRepoFile[],
    preset: IntegrationPreset
  ): { checks: IntegrationValidationCheck[] } {
    const updates = files.filter((f) => f.operation === 'update');
    const creates = files.length - updates.length;
    const testFiles = files.filter((f) => isIntegrationTestPath(f.path));
    const existing = context.existingImplementation;
    const packageJson = context.relevantFiles.find((f) => f.path.toLowerCase() === 'package.json');
    let hasClientDependency = false;
    if (packageJson) {
      try {
        const parsed = JSON.parse(packageJson.content || '{}');
        const deps = { ...(parsed.dependencies || {}), ...(parsed.devDependencies || {}) };
        hasClientDependency = Boolean(deps['@midas-aem/client']);
      } catch {
        hasClientDependency = packageJson.content.includes('@midas-aem/client');
      }
    }
    const checks: IntegrationValidationCheck[] = [
      {
        id: 'repo-context',
        label: 'Bounded repository context',
        status: 'pass',
        detail: `Read ${context.relevantFiles.length} of ${context.totalPaths} indexed files (max ${MAX_CONTEXT_FILES}, ${Math.round(MAX_CONTEXT_TOTAL_BYTES / 1000)} KB). Detected ${context.framework} with ${context.packageManager}.`,
      },
      {
        id: 'existing-implementation',
        label: 'Existing MIDAS implementation',
        status: existing.length > 0 ? 'pass' : 'warn',
        detail:
          existing.length > 0
            ? `Reused/extended references found in ${existing.map((e) => e.path).join(', ')}.`
            : 'No existing MIDAS references found in inspected files; the plan adds a new integration.',
      },
      {
        id: 'write-policy',
        label: 'Create/update scope',
        status: 'pass',
        detail: `${creates} new file(s), ${updates.length} approved update(s). Only files read in the context may be updated; configs, lockfiles and dotfiles stay blocked.`,
      },
      {
        id: 'secret-scan',
        label: 'Secret and runtime policy',
        status: 'pass',
        detail: `No midas_live_ secrets, non-MIDAS env reads, or dynamic execution. Preset: ${preset}.`,
      },
      {
        id: 'client-sdk',
        label: 'MIDAS client SDK dependency',
        status: preset === 'blog' || hasClientDependency ? 'pass' : 'warn',
        detail:
          preset === 'blog'
            ? 'The blog reads the public archive JSON API directly; @midas-aem/client is not required.'
            : hasClientDependency
            ? 'package.json already includes @midas-aem/client, so generated imports resolve after install.'
            : 'package.json does not list @midas-aem/client. Run "npm install @midas-aem/client" in the PR branch before merging; MIDAS PRs never edit package.json.',
      },
      preset === 'blog'
        ? {
            id: 'env-vars',
            label: 'Server environment variables',
            status: 'pass',
            detail: 'No environment variables are required for the blog. Optionally set MIDAS_BACKEND_URL (defaults to https://midas.pyrexxai.com).',
          }
        : {
            id: 'env-vars',
            label: 'Server environment variables',
            status: context.envExampleKeys.includes('MIDAS_API_KEY') ? 'pass' : 'warn',
            detail: context.envExampleKeys.includes('MIDAS_API_KEY')
              ? 'MIDAS_API_KEY is already documented in the repository env example.'
              : 'Add MIDAS_API_KEY (server-only; never NEXT_PUBLIC_) and optional MIDAS_BACKEND_URL to your hosting environment before testing the signup form.',
          },
      {
        id: 'tests',
        label: 'Test coverage',
        status: context.testRunner ? (testFiles.length > 0 ? 'pass' : 'fail') : 'warn',
        detail: context.testRunner
          ? `${testFiles.length} test file(s) planned for ${context.testRunner}; run them via the PR checks.`
          : 'No test runner detected in this repository; add one or rely on your existing checks.',
      },
      {
        id: 'execution',
        label: 'Test execution boundary',
        status: 'warn',
        detail: 'Repository code is not executed inside MIDAS. Tests run in GitHub Actions/PR checks after the PR is opened.',
      },
    ];
    return { checks };
  }

  private publicRepoContext(context: RepoContext): IntegrationPlanResult['repoContext'] {
    return {
      ...context,
      relevantFiles: context.relevantFiles.map((f) => ({
        path: f.path,
        sha: f.sha,
        kind: f.kind,
        matches: f.matches,
        truncated: f.truncated,
      })),
    };
  }

  private getProviderModel(provider: AIProvider): string {
    return String((provider as AIProvider & { model?: unknown }).model || '');
  }

  private async resolveIntegrationProviders(userId: string): Promise<AIProvider[]> {
    const providers: AIProvider[] = [];
    const seen = new Set<string>();
    const add = (provider: AIProvider | null | undefined) => {
      if (!provider || provider.name === 'mock') return;
      const key = `${provider.name}:${this.getProviderModel(provider)}`;
      if (seen.has(key)) return;
      seen.add(key);
      providers.push(provider);
    };

    try {
      const gemKey = await aiService.resolveGeminiKey(userId);
      if (gemKey) add(aiService.createProviderInstance('gemini', { apiKey: gemKey, model: 'gemini-2.5-flash' }));
    } catch {}
    try {
      add(await aiService.resolveUserProvider(userId));
    } catch {}

    const envAlternates: Array<[string, string | undefined]> = [
      ['openrouter', process.env.OPENROUTER_API_KEY],
      ['openai', process.env.OPENAI_API_KEY],
      ['deepseek', process.env.DEEPSEEK_API_KEY],
      ['aigateway', process.env.AI_GATEWAY_API_KEY || process.env.AI_GATEWAY_KEY || process.env.VERCEL_OIDC_TOKEN],
    ];
    for (const [name, key] of envAlternates) {
      if (!key) continue;
      try {
        add(aiService.createProviderInstance(name));
      } catch {}
    }
    return providers;
  }

  private async runIntegrationTask<T>(
    providers: AIProvider[],
    prompt: string,
    system: string,
    options: { jsonMode?: boolean; maxOutputTokens?: number; deadlineAt?: number },
    parse: (raw: string) => T | null
  ): Promise<T | null> {
    if (providers.length === 0) return null;
    const attempts =
      providers.length > 1 ? [providers[0], providers[0], ...providers.slice(1)] : [providers[0], providers[0]];
    for (const provider of attempts) {
      if (options.deadlineAt && Date.now() + 5_000 >= options.deadlineAt) return null;
      try {
        const raw = await provider.complete(prompt, system, {
          maxOutputTokens: options.maxOutputTokens ?? INTEGRATION_MAX_OUTPUT_TOKENS,
          jsonMode: options.jsonMode,
          temperature: 0.3,
        });
        const parsed = parse(raw);
        if (parsed !== null) return parsed;
        logger.warn({ provider: provider.name }, '[GITHUB-INTEGRATION] AI task returned unreadable output');
      } catch (err: any) {
        logger.warn(
          { provider: provider.name, error: String(err?.message || err).slice(0, 180) },
          '[GITHUB-INTEGRATION] AI task attempt failed'
        );
      }
    }
    return null;
  }

  public async generateIntegrationFiles(options: {
    userId: string;
    repoFullName: string;
    preset: IntegrationPreset;
    goal?: string;
    gongSlug?: string;
  }): Promise<IntegrationPlanResult> {
    let checkpoint: IntegrationPlanCheckpoint | null = null;
    for (;;) {
      const outcome = await this.generateIntegrationFilesStep(options, checkpoint, {});
      if (outcome.done) return outcome.result;
      checkpoint = outcome.checkpoint;
    }
  }

  public async generateIntegrationFilesStep(
    options: {
      userId: string;
      repoFullName: string;
      preset: IntegrationPreset;
      goal?: string;
      gongSlug?: string;
    },
    checkpoint: IntegrationPlanCheckpoint | null,
    control: {
      deadlineAt?: number;
      onCheckpoint?: (checkpoint: IntegrationPlanCheckpoint, progress: IntegrationPlanProgress) => Promise<void> | void;
    } = {}
  ): Promise<IntegrationPlanStepOutcome> {
    await planGuardService.assertIntegrationPresetAccess(options.userId, options.preset);

    const { token } = await this.resolveTokenForUser(options.userId);
    const repoMeta = await this.ghFetch(token, `/repos/${options.repoFullName}`);
    const baseBranch = repoMeta.default_branch || 'main';

    const treeData = await this.ghFetch(
      token,
      `/repos/${options.repoFullName}/git/trees/${encodeURIComponent(baseBranch)}?recursive=1`
    );
    const { repoPaths, context } = await this.readBoundedRepoContext(
      token,
      options.repoFullName,
      baseBranch,
      treeData,
      options.preset
    );

    const gongInclude = { user: { select: { settings: { select: { publicHandle: true } } } } } as const;
    const gong = options.gongSlug
      ? await prisma.gong.findFirst({
          where: { userId: options.userId, OR: [{ slug: options.gongSlug }, { id: options.gongSlug }] },
          include: gongInclude,
        })
      : await prisma.gong.findFirst({
          where: { userId: options.userId },
          orderBy: { createdAt: 'desc' },
          include: gongInclude,
        });

    const resolvedGongSlug = gong?.slug || options.gongSlug || 'weekly-alpha';
    const resolvedPubKey = gong?.publishableKey || 'midas_pk_REPLACE_ME';
    const resolvedPublicHandle = gong?.user?.settings?.publicHandle || null;
    const archiveApiBase = gong
      ? resolvedPublicHandle
        ? `/api/public/town-crier/archive/${resolvedPublicHandle}/${gong.slug}`
        : `/api/public/town-crier/archive/${gong.id}`
      : '/api/public/town-crier/archive/REPLACE_WITH_GONG_ID';

    const manifestPresetRules =
      options.preset === 'blog'
        ? [
            '- Create ONLY a MIDAS-powered blog section: a blog index page and a blog article reader page. Do NOT add a newsletter signup form, embed, proxy route, or signup copy; blog publishing does not need a signup form.',
            `- Blog index and reader pages MUST fetch published issues from the MIDAS public archive JSON API (no key required): list endpoint \`${archiveApiBase}\` and detail endpoint \`${archiveApiBase}/issues/{slug}\`. Use \`process.env.MIDAS_BACKEND_URL || 'https://midas.pyrexxai.com'\` as the backend origin.`,
            '- Render `issue.contentHtml` (and optional `issue.blocks`) from the API and show a clear empty state when no issues are published yet. Never invent or ship fake starter articles; the blog must show real issues published from MIDAS.',
            '- Keep each file focused and reasonably sized so it fits comfortably in one model response.',
          ].join('\n')
        : options.preset === 'blog_with_newsletter'
        ? [
            '- Create a complete MIDAS-powered blog section plus newsletter capture: a blog index page, a blog article reader page, a newsletter component using `<MidasEmbed />`, and a server proxy route.',
            `- Blog index and reader pages MUST fetch published issues from the MIDAS public archive JSON API (no key required): list endpoint \`${archiveApiBase}\` and detail endpoint \`${archiveApiBase}/issues/{slug}\`. Use \`process.env.MIDAS_BACKEND_URL || 'https://midas.pyrexxai.com'\` as the backend origin.`,
            '- Render `issue.contentHtml` from the API and show a clear empty state when no issues are published yet. Never invent or ship fake starter articles; the blog must show real issues published from MIDAS.',
            '- For Next.js App Router, respect existing `src/` vs root layout and plan the proxy route at `app/api/midas/subscribe/route.ts` (or `src/app/...`).',
            '- Newsletter components must use `MidasModal` / `MidasEmbed` from `@midas-aem/client/react` with `themeMode="match-host"`, `endpoint="/api/midas/subscribe"`, and `gongId="${resolvedGongSlug}"`.',
            '- Keep each file focused and reasonably sized so it fits comfortably in one model response.',
          ].join('\n')
        : options.preset === 'newsletter_modal'
        ? [
            '- Create a newsletter signup component using `MidasModal` from `@midas-aem/client/react` with `themeMode="match-host"` and `gongId="${resolvedGongSlug}"`.',
            "- For Next.js App Router, also plan the proxy route `app/api/midas/subscribe/route.ts` (or under `src/app/`), exporting only POST: export { POST } from '@midas-aem/client/next';",
            '- For non-Next frameworks, plan an equivalent embed component using the publishable key or script include.',
            '- Scout newsletter mode must not add blog pages, blog links, or blog content.',
          ].join('\n')
        : '- Follow the user goal using only safe MIDAS integration changes; preserve existing behavior when updating files.';

    const updateHints =
      context.updateEligiblePaths.length > 0
        ? `Existing files approved for possible update (use action "update" ONLY for these):\n${context.updateEligiblePaths
            .map((p) => `- ${p}`)
            .join('\n')}`
        : 'No existing files are eligible for update in this plan; use action "create" only.';
    const testRule = context.testRunner
      ? `- A test runner was detected (${context.testRunner}). You MUST include at least one test file in the plan (for example tests/midas-newsletter.test.tsx or __tests__/midas-integration.test.ts).`
      : '- No test runner was detected; do not plan test files that would not run.';
    const contextSummary = contextPromptSummary(context, 1600).slice(0, 14_000);

    const manifestPrompt = `You are a Principal Full-Stack Engineer planning a Pull Request that integrates MIDAS into an existing repository.

Hard rules:
- Work from the inspected repository context below. Prefer minimal new files and reuse existing MIDAS code when references are found.
- If package.json does not already list @midas-aem/client, include an explicit 'npm install @midas-aem/client' setup step in prBody; never edit package.json.
- You may UPDATE at most 4 existing source files, ONLY those listed as approved for update. Use action "update" for them; preserve unrelated code and existing behavior.
- Never edit package.json, lockfiles, config files, middleware, instrumentation, or dotfiles.
- Every create path must be safe and contain midas, blog, newsletter, subscribe or town-crier; allowed extensions are .tsx, .ts, .jsx, .js, .astro, .mdx, .md, .css.
- Plan at most 12 files (aim for 4-8; fewer when extending an existing integration).
${testRule}
- Put install, wiring and test-command steps in prBody and testPlan.

Target Repository: ${options.repoFullName} (Branch: ${baseBranch})
Preset Mode: ${options.preset}
User Goal: ${options.goal || 'Integrate Shadow-DOM newsletter signup modal & blog archive'}
Target Gong Slug: ${resolvedGongSlug}
Gong Publishable Key Hint (never include a midas_live_ secret): ${resolvedPubKey}
MIDAS Public Archive JSON API: ${archiveApiBase}
MIDAS Public Archive JSON API (published issues only, no key required): ${archiveApiBase}

${contextSummary}

${updateHints}

PRESET REQUIREMENTS:
${manifestPresetRules}

Return ONLY strict JSON in this exact shape (file metadata only — do NOT include file contents or code yet):
{
  "framework": "nextjs-app|nextjs-pages|vite-react|astro|html",
  "prTitle": "feat: integrate MIDAS ...",
  "prBody": "Markdown PR summary with setup steps and env var names (only MIDAS_* names)",
  "testPlan": "exact test command(s) and what they verify",
  "files": [
    { "path": "exact/file/path.tsx", "action": "create|update", "description": "short note" }
  ]
}`;

    const providers = await this.resolveIntegrationProviders(options.userId);
    let manifest: IntegrationPlanCheckpoint['manifest'] | null = checkpoint?.manifest || null;
    if (!manifest) {
      manifest = await this.runIntegrationTask(
        providers,
        manifestPrompt,
        'Output valid JSON only.',
        { jsonMode: true },
        (raw) => this.validateIntegrationManifest(parseModelJson(raw), repoPaths, options.preset, context)
      );
    }
    if (!manifest) {
      throw new Error(
        'The AI could not produce a valid integration plan after retrying. Nothing was changed in your repository. Please try again.'
      );
    }

    const plannedFileList = manifest.files
      .map((f) => `- ${f.operation === 'update' ? 'UPDATE' : 'CREATE'} ${f.path}: ${f.description}`)
      .join('\n');
    const filePresetRules =
      options.preset === 'blog'
        ? [
            '- This PR adds ONLY a MIDAS-powered blog section. Implement only the single target file above; sibling files share the planned paths.',
            '- Do not add newsletter forms, embeds, proxy routes, or signup calls.',
            `- Blog index and reader pages must fetch live published issues from the MIDAS public archive JSON API: list \`${archiveApiBase}\`, detail \`${archiveApiBase}/issues/{slug}\`. Use \`process.env.MIDAS_BACKEND_URL || 'https://midas.pyrexxai.com'\`. Render \`issue.contentHtml\` and handle empty/error states without fake articles.`,
            '- Blog pages must link to the planned /blog and /blog/[slug] routes using the planned file paths.',
          ].join('\n')
        : options.preset === 'blog_with_newsletter'
        ? [
            '- This PR adds a MIDAS-powered blog section plus newsletter capture. Implement only the single target file above; sibling files share the planned paths.',
            "- If this is the API proxy route, export exactly: export { POST } from '@midas-aem/client/next';",
            `- Blog index and reader pages must fetch live published issues from the MIDAS public archive JSON API: list \`${archiveApiBase}\`, detail \`${archiveApiBase}/issues/{slug}\`. Use \`process.env.MIDAS_BACKEND_URL || 'https://midas.pyrexxai.com'\`. Render \`issue.contentHtml\` and handle empty/error states without fake articles.`,
            '- Newsletter UI must use MidasModal / MidasEmbed from \'@midas-aem/client/react\' with themeMode="match-host", endpoint="/api/midas/subscribe", and gongId="${resolvedGongSlug}".',
            '- Blog pages must link to the planned /blog and /blog/[slug] routes using the planned file paths.',
          ].join('\n')
        : options.preset === 'newsletter_modal'
        ? [
            "- If this is the Next.js API proxy route, export exactly: export { POST } from '@midas-aem/client/next';",
            '- Newsletter UI must use MidasModal from \'@midas-aem/client/react\' with themeMode="match-host", endpoint="/api/midas/subscribe", and gongId="${resolvedGongSlug}".',
            '- Do not add blog pages, blog copy, or blog routes in newsletter mode.',
          ].join('\n')
        : '- Follow the user goal while keeping all changes additive and safe.';

    let completed: GeneratedRepoFile[] = checkpoint?.completed ? [...checkpoint.completed] : [];
    const completedLower = new Set(completed.map((f) => f.path.toLowerCase()));
    let remaining = manifest.files.filter((f) => !completedLower.has(f.path.toLowerCase()));
    const totalFiles = manifest.files.length;
    const persistCheckpoint = async (stage: string) => {
      const cp: IntegrationPlanCheckpoint = { manifest: manifest!, completed, pending: remaining };
      await control.onCheckpoint?.(cp, { stage, completed: completed.length, total: totalFiles });
    };

    type PlannedFile = IntegrationPlanCheckpoint['manifest']['files'][number];
    const generateFile = async (file: PlannedFile): Promise<GeneratedRepoFile | null> => {
      const targetSnapshot = context.relevantFiles.find(
        (f) => f.path.toLowerCase() === file.path.toLowerCase()
      );
      const existingContentBlock =
        file.operation === 'update'
          ? `This file already exists. Update it in place and return the COMPLETE updated file (preserve unrelated code).\nBase SHA: ${file.baseSha || targetSnapshot?.sha || 'unknown'}\nCurrent file contents:\n${targetSnapshot?.content || ''}`
          : 'This file is new. Create it from scratch.';

      const filePrompt = `You are writing ONE complete file for a MIDAS integration Pull Request.
Target Repository: ${options.repoFullName} (Branch: ${baseBranch})
Framework: ${manifest.framework}
Preset Mode: ${options.preset}
User Goal: ${options.goal || 'Integrate Shadow-DOM newsletter signup modal & blog archive'}
Target Gong Slug: ${resolvedGongSlug}
Gong Publishable Key Hint (never include a midas_live_ secret): ${resolvedPubKey}
MIDAS Public Archive JSON API: ${archiveApiBase}

Repository context summary (bounded):
${contextSummary.slice(0, 6000)}

Planned PR files (use these exact paths when importing sibling files):
${plannedFileList}

${existingContentBlock}

File to write now:
Path: ${file.path}
Action: ${file.operation}
Purpose: ${file.description}

Requirements:
- Return ONLY the complete final contents of this file. No markdown code fences, no explanation, no placeholders like "... rest unchanged".
- Use the exact planned paths for imports and links. Respect the repository folder convention (src/ vs root).
- ${file.operation === 'update' ? 'Preserve all unrelated code and existing behavior; change only what the integration requires.' : 'Do not recreate or overwrite any existing repository file.'}
- Hard safety rules: never include a midas_live_ secret; never use child_process, eval, or new Function; any environment variable read must start with MIDAS_; do not read process.env directly except MIDAS_* variables.
- In Next.js App Router, add "use client" at the top of every component that imports MidasModal/MidasEmbed or uses hooks/browser APIs. Never import server-only modules into client components.
- Every planned file is written separately; write only this file.
${filePresetRules}
${context.testRunner ? `- This repository uses ${context.testRunner}; if this target is a test file, follow its conventions and mock network calls.` : ''}
- Keep the file complete and under 100,000 characters.`;

      const code = await this.runIntegrationTask(
        providers,
        filePrompt,
        'Return ONLY the complete file contents. Do not use markdown fences or add commentary.',
        { deadlineAt: control.deadlineAt },
        (raw) => {
          const extracted = this.extractGeneratedFileCode(raw);
          if (!extracted || extracted.length > 100_000) return null;
          try {
            assertSafeIntegrationFiles(
              [
                {
                  path: file.path,
                  code: extracted,
                  operation: file.operation,
                  baselineCode: file.operation === 'update' ? targetSnapshot?.content || '' : undefined,
                },
              ],
              repoPaths,
              { preset: options.preset, updatablePaths: context.updateEligiblePaths }
            );
          } catch {
            return null;
          }
          if (file.operation === 'update') {
            const before = targetSnapshot?.content || '';
            if (extracted.trim() === before.trim()) return null;
          }
          return extracted;
        }
      );
      if (!code) {
        if (control.deadlineAt && Date.now() + 25_000 > control.deadlineAt) return null;
        throw new Error(
          `The AI could not finish writing "${file.path}" after retrying. Nothing was changed in your repository. Please try again.`
        );
      }
      const base: GeneratedRepoFile = {
        path: file.path,
        description: file.description,
        code,
        operation: file.operation,
      };
      if (file.operation === 'update' && targetSnapshot) {
        base.baseSha = file.baseSha || targetSnapshot.sha || null;
        base.diff = buildLineDiff(targetSnapshot.content, code);
      }
      return base;
    };

    await persistCheckpoint(`Writing ${totalFiles} file${totalFiles === 1 ? '' : 's'}`);
    while (remaining.length > 0) {
      if (control.deadlineAt && Date.now() + 25_000 > control.deadlineAt) {
        await persistCheckpoint(`Generated ${completed.length} of ${totalFiles} files — continuing in background`);
        return {
          done: false,
          checkpoint: { manifest, completed, pending: remaining },
          progress: { stage: `Generated ${completed.length} of ${totalFiles} files`, completed: completed.length, total: totalFiles },
        };
      }
      const file = remaining[0];
      const generated = await generateFile(file);
      if (!generated) {
        await persistCheckpoint(`Generated ${completed.length} of ${totalFiles} files — continuing in background`);
        return {
          done: false,
          checkpoint: { manifest, completed, pending: remaining },
          progress: { stage: `Generated ${completed.length} of ${totalFiles} files`, completed: completed.length, total: totalFiles },
        };
      }
      completed.push(generated);
      remaining = remaining.slice(1);
      await persistCheckpoint(`Generated ${completed.length} of ${totalFiles} files`);
    }

    const files = manifest.files
      .map((f) => completed.find((c) => c.path.toLowerCase() === f.path.toLowerCase()))
      .filter(Boolean) as GeneratedRepoFile[];

    const prBody = manifest.testPlan
      ? `${manifest.prBody}\n\n### Test plan\n${manifest.testPlan}`
      : manifest.prBody;
    const planToken = signIntegrationPlan({
      userId: options.userId,
      repoFullName: options.repoFullName,
      baseBranch,
      preset: options.preset,
      files: files.map((f) => ({
        path: f.path,
        operation: f.operation || 'create',
        baseSha: f.operation === 'update' ? f.baseSha || null : null,
        codeHash: integrationCodeHash(f.code),
      })),
    });

    return {
      done: true,
      result: {
        framework: manifest.framework,
        baseBranch,
        preset: options.preset,
        files,
        prTitle: manifest.prTitle,
        prBody,
        repoContext: this.publicRepoContext(context),
        validation: this.buildIntegrationValidation(context, files, options.preset),
        planToken,
      },
    };
  }

  public async openIntegrationPullRequest(options: {
    userId: string;
    repoFullName: string;
    preset?: IntegrationPreset;
    planToken?: string;
    baseBranch?: string;
    branchName?: string;
    prTitle: string;
    prBody: string;
    files: GeneratedRepoFile[];
  }) {
    const preset: IntegrationPreset = options.preset || 'newsletter_modal';
    await planGuardService.assertIntegrationPresetAccess(options.userId, preset);

    if (!options.files || options.files.length === 0) {
      throw new Error('At least one generated file is required to open a Pull Request');
    }
    const files = options.files.map((f) => ({
      ...f,
      operation: (f.operation === 'update' ? 'update' : 'create') as IntegrationFileOperation,
      baseSha: f.operation === 'update' ? f.baseSha || null : null,
    }));

    const { token } = await this.resolveTokenForUser(options.userId);
    const repoMeta = await this.ghFetch(token, `/repos/${options.repoFullName}`);
    const baseBranch = repoMeta.default_branch || 'main'; // never trust a client-supplied base
    const verified = verifyIntegrationPlan(options.planToken || '', {
      userId: options.userId,
      repoFullName: options.repoFullName,
      baseBranch,
      preset,
      files: files.map((f) => ({
        path: f.path,
        operation: f.operation,
        baseSha: f.baseSha,
        code: f.code,
      })),
    });
    const updatablePaths = verified.files.filter((f) => f.operation === 'update').map((f) => f.path);

    const newBranch = `midas/auto-integrate-${Date.now()}`;

    const baseRef = await this.ghFetch(token, `/repos/${options.repoFullName}/git/ref/heads/${encodeURIComponent(baseBranch)}`);
    const baseCommitSha = baseRef.object.sha;
    const baseCommit = await this.ghFetch(token, `/repos/${options.repoFullName}/git/commits/${baseCommitSha}`);
    const baseTreeSha = baseCommit.tree.sha;

    const baseTree = await this.ghFetch(token, `/repos/${options.repoFullName}/git/trees/${baseTreeSha}?recursive=1`);
    if (baseTree.truncated) throw new Error('Repository is too large to verify safely; no changes were made');
    const blobEntries = (baseTree.tree || []).filter((t: any) => t.type === 'blob');
    const existingPaths = blobEntries.map((t: any) => String(t.path));
    const currentShas = new Map<string, string>(
      blobEntries.map((t: any) => [String(t.path).toLowerCase(), String(t.sha)])
    );
    assertSafeIntegrationFiles(files, existingPaths, { preset, updatablePaths });
    for (const f of files) {
      if (f.operation !== 'update') continue;
      const currentSha = currentShas.get(f.path.toLowerCase());
      if (!currentSha || !f.baseSha || currentSha !== f.baseSha) {
        const err = new Error(
          `File "${f.path}" changed in the repository after the plan was generated. Re-run the plan before opening a Pull Request.`
        ) as Error & { status?: number };
        err.status = 409;
        throw err;
      }
    }

    const treeEntries: Array<{ path: string; mode: string; type: string; sha: string }> = [];
    for (const f of files) {
      const cleanPath = f.path;
      const blob = await this.ghFetch(token, `/repos/${options.repoFullName}/git/blobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: f.code, encoding: 'utf-8' }),
      });
      treeEntries.push({ path: cleanPath, mode: '100644', type: 'blob', sha: blob.sha });
    }

    const newTree = await this.ghFetch(token, `/repos/${options.repoFullName}/git/trees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    });

    const newCommit = await this.ghFetch(token, `/repos/${options.repoFullName}/git/commits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: options.prTitle,
        tree: newTree.sha,
        parents: [baseCommitSha],
      }),
    });

    await this.ghFetch(token, `/repos/${options.repoFullName}/git/refs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha: newCommit.sha }),
    });

    const pr = await this.ghFetch(token, `/repos/${options.repoFullName}/pulls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: options.prTitle,
        head: newBranch,
        base: baseBranch,
        body: `${options.prBody}\n\n---\n*Opened via MIDAS GitHub Auto-Integration (review files cleanly before merging).*`,
      }),
    });

    await prisma.gitHubConnection.update({
      where: { userId: options.userId },
      data: { selectedRepo: options.repoFullName, defaultBranch: baseBranch },
    }).catch(() => {});

    return {
      success: true,
      prNumber: pr.number,
      prUrl: pr.html_url,
      branchName: newBranch,
      filesCommitted: treeEntries.map((t) => t.path),
      operations: files.map((f) => ({ path: f.path, operation: f.operation })),
    };
  }
}

export const githubAppService = new GitHubAppService();
