import crypto from 'crypto';
import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { planGuardService } from './billing/planGuard.service';
import { aiService } from './ai.service';
import { assertSafeIntegrationFiles } from '../lib/prPathPolicy';
import { parseModelJson } from '../lib/safeJson';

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
    const allPaths: string[] = (treeData.tree || [])
      .filter((item: any) => item.type === 'blob')
      .map((item: any) => String(item.path))
      .slice(0, 200);

    let packageJsonSnippet = '';
    if (allPaths.includes('package.json')) {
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

    const prompt = `You are a Principal Full-Stack Engineer generating clean, zero-conflict Pull Request files to integrate MIDAS into an existing repository.
Hard rules: only CREATE new files; never edit existing files, package.json or config files; every path must contain midas, blog, newsletter, subscribe or town-crier; read only environment variables containing MIDAS. Put install and wiring steps in the PR body.
Target Repository: ${options.repoFullName} (Branch: ${baseBranch})
Preset Mode: ${options.preset}
User Goal: ${options.goal || 'Integrate Shadow-DOM newsletter signup modal & blog archive'}
Target Gong Slug: ${resolvedGongSlug}
Gong Publishable Key (for static HTML/Astro): ${resolvedPubKey}

Repository File Paths (sample):
${allPaths.slice(0, 80).join('\n')}

package.json:
${packageJsonSnippet || '(not found — assume static HTML)'}

INSTRUCTIONS BY PRESET:
- If Next.js App Router ("app/" or "src/app/" exists):
  1. Respect existing "src/" vs root directory convention.
  2. Always use \`export { GET, POST } from '@midas-aem/client/next';\` for the proxy route so \`MIDAS_API_KEY\` stays server-only.
  3. Create \`<MidasNewsletterButton />\` using \`@midas-aem/client/react\` (\`MidasModal\` with \`themeMode="match-host"\`).
  4. If preset is \`blog_with_newsletter\`, also create a complete SEO-ready Next.js \`/blog\` index page and \`/blog/[slug]\` article reader + 2 starter markdown/data articles (comparing Mailchimp/Beehiiv/MIDAS cleanly with factual Dec 2026 numbers) + embedded \`<MidasEmbed />\`.
- Return ONLY strict JSON:
{
  "framework": "nextjs-app|vite-react|astro|html",
  "prTitle": "feat: integrate MIDAS ...",
  "prBody": "Markdown PR summary",
  "files": [
    { "path": "exact/file/path.tsx", "description": "short note", "code": "complete file contents" }
  ]
}`;

    const gemKey = await aiService.resolveGeminiKey(options.userId);
    const generate = async (): Promise<any> => {
      const raw = gemKey
        ? await aiService.createProviderInstance('gemini', { apiKey: gemKey, model: 'gemini-2.5-flash' }).complete(prompt, 'Output valid JSON only.')
        : await aiService.complete(prompt, 'Output valid JSON only.', options.userId);
      const out = parseModelJson(raw);
      return out && Array.isArray(out.files) && out.files.length > 0 ? out : null;
    };
    // The model occasionally returns malformed JSON; retry once before reporting a clear error.
    const parsed = (await generate()) || (await generate());
    if (!parsed) throw new Error('The AI returned an unreadable plan twice. Nothing was changed in your repository. Please try again.');

    return {
      framework: parsed.framework || 'nextjs-app',
      baseBranch,
      prTitle: parsed.prTitle || 'feat: integrate MIDAS newsletter & blog components',
      prBody: parsed.prBody || 'Automated Pull Request generated by MIDAS GitHub Integration.',
      files: Array.isArray(parsed.files) ? parsed.files : [],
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