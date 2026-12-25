import crypto from 'crypto';
import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { planGuardService } from './billing/planGuard.service';
import { aiService } from './ai.service';
import { AIProvider } from './ai/types';
import { logger } from '../config/logger';
import { assertSafeIntegrationFiles } from '../lib/prPathPolicy';
import { parseModelJson } from '../lib/safeJson';

const INTEGRATION_MAX_OUTPUT_TOKENS = 4096;
const INTEGRATION_FILE_CONCURRENCY = 3;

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
}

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
      throw new Error(data.message || `GitHub App token exchange failed (${res.status})`);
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
      throw new Error(data.message || `GitHub API error (${res.status})`);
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
        if (conn.authType !== 'APP_INSTALLATION') await this.ghFetch(token, '/user');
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
    return {
      connected: Boolean(conn),
      tokenStatus,
      tokenError,
      authType: conn?.authType || null,
      githubAppConfigured: this.isGitHubAppConfigured(),
      installUrl: this.getAppInstallUrl(),
      connection: conn,
    };
  }

  public async connectWithPat(userId: string, tokenInput: string, selectedRepo?: string) {
    await planGuardService.assertFeatureAccess(userId, 'allowGitHubPrIntegration');

    const cleanToken = tokenInput.trim();
    const userInfo = await this.ghFetch(cleanToken, '/user');

    let defaultBranch: string | null = null;
    if (selectedRepo?.trim()) {
      const repoData = await this.ghFetch(cleanToken, `/repos/${selectedRepo.trim()}`);
      defaultBranch = repoData.default_branch || 'main';
    }

    const saved = await prisma.gitHubConnection.upsert({
      where: { userId },
      update: {
        authType: 'PERSONAL_TOKEN',
        tokenEncrypted: encrypt(cleanToken),
        accountLogin: userInfo.login,
        ...(selectedRepo?.trim() ? { selectedRepo: selectedRepo.trim() } : {}),
        ...(defaultBranch ? { defaultBranch } : {}),
      },
      create: {
        userId,
        authType: 'PERSONAL_TOKEN',
        tokenEncrypted: encrypt(cleanToken),
        accountLogin: userInfo.login,
        selectedRepo: selectedRepo?.trim() || null,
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
    await planGuardService.assertFeatureAccess(userId, 'allowGitHubPrIntegration');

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
    preset: 'newsletter_modal' | 'blog_with_newsletter' | 'custom'
  ): {
    framework: string;
    prTitle: string;
    prBody: string;
    files: Array<{ path: string; description: string }>;
  } | null {
    if (!rawOut || typeof rawOut !== 'object') return null;
    const out = rawOut as Record<string, unknown>;
    if (!Array.isArray(out.files) || out.files.length === 0 || out.files.length > 12) return null;
    if (preset === 'blog_with_newsletter' && out.files.length < 3) return null;

    const files: Array<{ path: string; description: string }> = [];
    for (const entry of out.files) {
      if (!entry || typeof entry !== 'object') return null;
      const item = entry as Record<string, unknown>;
      const path = typeof item.path === 'string' ? item.path.trim() : '';
      const description = typeof item.description === 'string' ? item.description.trim() : '';
      if (!path || !description) return null;
      files.push({ path, description: description.slice(0, 240) });
    }
    if (new Set(files.map((f) => f.path.toLowerCase())).size !== files.length) return null;

    try {
      assertSafeIntegrationFiles(
        files.map((f) => ({ path: f.path, code: '// MIDAS integration placeholder' })),
        existingPaths
      );
    } catch {
      return null;
    }

    return {
      framework: typeof out.framework === 'string' && out.framework.trim() ? out.framework.trim() : 'nextjs-app',
      prTitle:
        typeof out.prTitle === 'string' && out.prTitle.trim()
          ? out.prTitle.trim()
          : 'feat: integrate MIDAS newsletter & blog components',
      prBody:
        typeof out.prBody === 'string' && out.prBody.trim()
          ? out.prBody.trim()
          : 'Automated Pull Request generated by MIDAS GitHub Integration.',
      files,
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
    options: { jsonMode?: boolean; maxOutputTokens?: number },
    parse: (raw: string) => T | null
  ): Promise<T | null> {
    if (providers.length === 0) return null;
    const attempts =
      providers.length > 1 ? [providers[0], providers[0], ...providers.slice(1)] : [providers[0], providers[0]];
    for (const provider of attempts) {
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
    preset: 'newsletter_modal' | 'blog_with_newsletter' | 'custom';
    goal?: string;
    gongSlug?: string;
  }): Promise<{
    framework: string;
    baseBranch: string;
    files: GeneratedRepoFile[];
    prTitle: string;
    prBody: string;
  }> {
    await planGuardService.assertFeatureAccess(options.userId, 'allowGitHubPrIntegration');

    const { token } = await this.resolveTokenForUser(options.userId);
    const repoMeta = await this.ghFetch(token, `/repos/${options.repoFullName}`);
    const baseBranch = repoMeta.default_branch || 'main';

    const treeData = await this.ghFetch(
      token,
      `/repos/${options.repoFullName}/git/trees/${encodeURIComponent(baseBranch)}?recursive=1`
    );
    const repoPaths: string[] = (treeData.tree || [])
      .filter((item: any) => item.type === 'blob')
      .map((item: any) => String(item.path));
    const samplePaths = repoPaths.slice(0, 80);

    let packageJsonSnippet = '';
    if (repoPaths.includes('package.json')) {
      try {
        const pkgFile = await this.ghFetch(token, `/repos/${options.repoFullName}/contents/package.json?ref=${baseBranch}`);
        if (pkgFile?.content) {
          packageJsonSnippet = Buffer.from(pkgFile.content, 'base64').toString('utf8').slice(0, 2000);
        }
      } catch {}
    }

    const gong = options.gongSlug
      ? await prisma.gong.findFirst({
          where: { userId: options.userId, OR: [{ slug: options.gongSlug }, { id: options.gongSlug }] },
        })
      : await prisma.gong.findFirst({ where: { userId: options.userId }, orderBy: { createdAt: 'desc' } });

    const resolvedGongSlug = gong?.slug || options.gongSlug || 'weekly-alpha';
    const resolvedPubKey = gong?.publishableKey || 'midas_pk_REPLACE_ME';

    const manifestPresetRules =
      options.preset === 'blog_with_newsletter'
        ? [
            '- Create a complete SEO-ready blog section plus newsletter capture: a blog index page, a blog article reader page, at least two starter article files (markdown or data), a newsletter component using `<MidasEmbed />`, and a server proxy route.',
            '- For Next.js App Router, respect existing `src/` vs root layout and plan the proxy route at `app/api/midas/subscribe/route.ts` (or `src/app/...`).',
            '- Newsletter components must use `MidasModal` / `MidasEmbed` from `@midas-aem/client/react` with `themeMode="match-host"` and `endpoint="/api/midas/subscribe"`.',
            '- Starter articles must be factual evergreen content. Never invent statistics, prices, quotes, or studies.',
            '- Keep each file focused and reasonably sized so it fits comfortably in one model response.',
          ].join('\n')
        : options.preset === 'newsletter_modal'
        ? [
            '- Create a newsletter signup component using `MidasModal` from `@midas-aem/client/react` with `themeMode="match-host"`.',
            '- For Next.js App Router, also plan the proxy route `app/api/midas/subscribe/route.ts` (or under `src/app/`).',
            '- For non-Next frameworks, plan an equivalent embed component using the publishable key or script include.',
          ].join('\n')
        : '- Follow the user goal using only safe, additive MIDAS integration files.';

    const manifestPrompt = `You are a Principal Full-Stack Engineer planning a zero-conflict Pull Request that integrates MIDAS into an existing repository.
Hard rules: only CREATE new files; never edit existing files, package.json, lockfiles or config files; every path must contain midas, blog, newsletter, subscribe or town-crier; allowed extensions are .tsx, .ts, .jsx, .js, .astro, .mdx, .md, .css; never plan dotfiles, configs, middleware, or paths that already exist; plan 12 files at most (aim for 4-8). Put install and wiring steps in prBody.
Target Repository: ${options.repoFullName} (Branch: ${baseBranch})
Preset Mode: ${options.preset}
User Goal: ${options.goal || 'Integrate Shadow-DOM newsletter signup modal & blog archive'}
Target Gong Slug: ${resolvedGongSlug}
Gong Publishable Key Hint (never include a midas_live_ secret): ${resolvedPubKey}

Repository Paths (existing — never reuse these):
${samplePaths.join('\n') || '(empty repository)'}

package.json:
${packageJsonSnippet || '(not found — assume static HTML)'}

Framework detection: "nextjs-app" when app/ or src/app/ exists; "vite-react" when vite.config.* and src/App.* exist; "astro" when astro.config.* exists; otherwise "html".

PRESET REQUIREMENTS:
${manifestPresetRules}

Return ONLY strict JSON in this exact shape (file metadata only — do NOT include file contents or code yet):
{
  "framework": "nextjs-app|vite-react|astro|html",
  "prTitle": "feat: integrate MIDAS ...",
  "prBody": "Markdown PR summary with setup steps and env var names (only MIDAS_* names)",
  "files": [
    { "path": "exact/file/path.tsx", "description": "short note" }
  ]
}`;

    const providers = await this.resolveIntegrationProviders(options.userId);
    const manifest = await this.runIntegrationTask(
      providers,
      manifestPrompt,
      'Output valid JSON only.',
      { jsonMode: true },
      (raw) => this.validateIntegrationManifest(parseModelJson(raw), repoPaths, options.preset)
    );
    if (!manifest) {
      throw new Error(
        'The AI could not produce a valid integration plan after retrying. Nothing was changed in your repository. Please try again.'
      );
    }

    const plannedFileList = manifest.files
      .map((f) => `- ${f.path}: ${f.description}`)
      .join('\n');
    const filePresetRules =
      options.preset === 'blog_with_newsletter'
        ? [
            '- This PR adds a blog section plus newsletter capture. Implement only the single target file above; sibling files share the planned paths.',
            '- If this is the API proxy route, export exactly: export { GET, POST } from \'@midas-aem/client/next\';',
            '- Newsletter UI must use MidasModal / MidasEmbed from \'@midas-aem/client/react\' with themeMode="match-host" and endpoint="/api/midas/subscribe".',
            '- Blog pages must link to the planned /blog and /blog/[slug] routes using the planned file paths.',
            '- Article content must be factual evergreen content; never invent statistics, prices, quotes, or studies.',
          ].join('\n')
        : options.preset === 'newsletter_modal'
        ? [
            '- If this is the Next.js API proxy route, export exactly: export { GET, POST } from \'@midas-aem/client/next\';',
            '- Newsletter UI must use MidasModal from \'@midas-aem/client/react\' with themeMode="match-host" and endpoint="/api/midas/subscribe".',
          ].join('\n')
        : '- Follow the user goal while keeping all changes additive and safe.';

    const files = await mapWithConcurrency(manifest.files, INTEGRATION_FILE_CONCURRENCY, async (file) => {
      const filePrompt = `You are writing ONE complete file for a MIDAS integration Pull Request.
Target Repository: ${options.repoFullName} (Branch: ${baseBranch})
Framework: ${manifest.framework}
Preset Mode: ${options.preset}
User Goal: ${options.goal || 'Integrate Shadow-DOM newsletter signup modal & blog archive'}
Target Gong Slug: ${resolvedGongSlug}
Gong Publishable Key Hint (never include a midas_live_ secret): ${resolvedPubKey}

Planned PR files (use these exact paths when importing sibling files):
${plannedFileList}

Existing repository paths sample (never edit or recreate them):
${samplePaths.slice(0, 40).join('\n') || '(none)'}

File to write now:
Path: ${file.path}
Purpose: ${file.description}

Requirements:
- Return ONLY the complete final contents of this file. No markdown code fences, no explanation, no placeholders like "... rest unchanged".
- Use the exact planned paths for imports and links. Respect the repository folder convention (src/ vs root).
- Hard safety rules: never include a midas_live_ secret; never use child_process, eval, or new Function; any environment variable read must start with MIDAS_; do not read process.env directly except MIDAS_* variables.
- In Next.js App Router, add "use client" at the top of every component that imports MidasModal/MidasEmbed or uses hooks/browser APIs. Never import server-only modules into client components.
- Every planned file is created separately; write only this file.
${filePresetRules}
- Keep the file complete and under 100,000 characters.`;

      const code = await this.runIntegrationTask(
        providers,
        filePrompt,
        'Return ONLY the complete file contents. Do not use markdown fences or add commentary.',
        {},
        (raw) => {
          const extracted = this.extractGeneratedFileCode(raw);
          if (!extracted || extracted.length > 100_000) return null;
          try {
            assertSafeIntegrationFiles([{ path: file.path, code: extracted }], repoPaths);
          } catch {
            return null;
          }
          return extracted;
        }
      );
      if (!code) {
        throw new Error(
          `The AI could not finish writing "${file.path}" after retrying. Nothing was changed in your repository. Please try again.`
        );
      }
      return { path: file.path, description: file.description, code };
    });

    return {
      framework: manifest.framework,
      baseBranch,
      prTitle: manifest.prTitle,
      prBody: manifest.prBody,
      files,
    };
  }

  public async openIntegrationPullRequest(options: {
    userId: string;
    repoFullName: string;
    baseBranch?: string;
    branchName?: string;
    prTitle: string;
    prBody: string;
    files: GeneratedRepoFile[];
  }) {
    await planGuardService.assertFeatureAccess(options.userId, 'allowGitHubPrIntegration');

    if (!options.files || options.files.length === 0) {
      throw new Error('At least one generated file is required to open a Pull Request');
    }

    const { token } = await this.resolveTokenForUser(options.userId);
    const repoMeta = await this.ghFetch(token, `/repos/${options.repoFullName}`);
    const baseBranch = repoMeta.default_branch || 'main'; // never trust a client-supplied base
    const newBranch = `midas/auto-integrate-${Date.now()}`;

    const baseRef = await this.ghFetch(token, `/repos/${options.repoFullName}/git/ref/heads/${encodeURIComponent(baseBranch)}`);
    const baseCommitSha = baseRef.object.sha;
    const baseCommit = await this.ghFetch(token, `/repos/${options.repoFullName}/git/commits/${baseCommitSha}`);
    const baseTreeSha = baseCommit.tree.sha;

    const baseTree = await this.ghFetch(token, `/repos/${options.repoFullName}/git/trees/${baseTreeSha}?recursive=1`);
    if (baseTree.truncated) throw new Error('Repository is too large to verify safely; no changes were made');
    assertSafeIntegrationFiles(options.files, (baseTree.tree || []).filter((t: any) => t.type !== 'tree').map((t: any) => String(t.path)));

    const treeEntries: Array<{ path: string; mode: string; type: string; sha: string }> = [];
    for (const f of options.files) {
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
    };
  }
}

export const githubAppService = new GitHubAppService();