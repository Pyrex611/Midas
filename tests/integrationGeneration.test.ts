import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    gong: { findFirst: vi.fn().mockResolvedValue(null) },
    gitHubConnection: { update: vi.fn().mockResolvedValue({}) },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import { GeminiProvider } from '../server/services/ai/providers/gemini.provider';
import { githubAppService } from '../server/services/githubApp.service';
import { aiService } from '../server/services/ai.service';
import { planGuardService } from '../server/services/billing/planGuard.service';
import { integrationCodeHash, signIntegrationPlan } from '../server/lib/integrationPlanToken';

const ENV_KEYS = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'AI_GATEWAY_API_KEY', 'AI_GATEWAY_KEY', 'VERCEL_OIDC_TOKEN'];
const savedEnv: Record<string, string | undefined> = {};

const BLOG_MANIFEST = {
  framework: 'nextjs-app',
  prTitle: 'feat: add MIDAS blog and newsletter',
  prBody: 'Adds a blog section and newsletter capture. Set MIDAS_API_KEY on the server.',
  files: [
    { path: 'app/blog/page.tsx', description: 'Blog index page' },
    { path: 'app/blog/[slug]/page.tsx', description: 'Blog article reader' },
    { path: 'app/api/midas/subscribe/route.ts', description: 'MIDAS server proxy route' },
    { path: 'components/MidasNewsletter.tsx', description: 'Newsletter embed component' },
    { path: 'content/blog/welcome.md', description: 'Starter article' },
  ],
};

function extractPlannedPath(prompt: string): string | null {
  const match = prompt.match(/File to write now:\nPath: ([^\n]+)/);
  return match ? match[1].trim() : null;
}

describe('GeminiProvider output controls', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('applies per-call budget, JSON mode and disables Gemini 2.5 Flash thinking', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const provider = new GeminiProvider('test-key', 'gemini-2.5-flash');
    const out = await provider.complete('prompt', 'system', { maxOutputTokens: 4096, jsonMode: true });

    expect(out).toBe('{"ok":true}');
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body.generationConfig).toMatchObject({
      maxOutputTokens: 4096,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingBudget: 0 },
    });
  });

  it('throws instead of returning truncated output', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"partial":' }] }, finishReason: 'MAX_TOKENS' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );
    const provider = new GeminiProvider('test-key', 'gemini-2.5-flash');
    await expect(provider.complete('prompt', 'system', { maxOutputTokens: 4096, jsonMode: true })).rejects.toThrow(
      /output token limit/
    );
  });
});

describe('GitHub integration plan generation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of ENV_KEYS) {
      if (!(key in savedEnv)) savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    vi.spyOn(planGuardService, 'assertIntegrationPresetAccess').mockResolvedValue(undefined as any);
    vi.spyOn(githubAppService as any, 'resolveTokenForUser').mockResolvedValue({
      token: 'ghp_test',
      connection: { authType: 'PERSONAL_TOKEN' },
    });
    vi.spyOn(githubAppService as any, 'ghFetch').mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      if (path.includes('/git/trees/')) {
        return {
          tree: [
            { type: 'blob', path: 'package.json' },
            { type: 'blob', path: 'app/page.tsx' },
            { type: 'blob', path: 'app/layout.tsx' },
          ],
        };
      }
      if (path.includes('/contents/package.json')) {
        return { content: Buffer.from(JSON.stringify({ dependencies: { next: '14.2.0' } })).toString('base64') };
      }
      throw new Error(`Unexpected GitHub path ${path}`);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  it('retries a truncated manifest, then writes each blog file in a separate bounded call', async () => {
    let manifestCalls = 0;
    const calls: Array<{ prompt: string; options: any }> = [];
    const primary = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async (prompt: string, _system?: string, options?: any) => {
        calls.push({ prompt, options });
        if (prompt.includes('Return ONLY strict JSON in this exact shape')) {
          manifestCalls++;
          if (manifestCalls === 1) throw new Error('Gemini hit the output token limit (4096) before finishing its response.');
          return JSON.stringify(BLOG_MANIFEST);
        }
        const path = extractPlannedPath(prompt);
        if (!path) throw new Error('Missing target path in file prompt');
        return path.endsWith('.md')
          ? '# Welcome to our blog\n\nEvergreen article content.'
          : `export default function Generated() { return null; }\n// ${path}`;
      }),
    };
    const fallback = {
      name: 'openai',
      isAvailable: async () => true,
      complete: vi.fn(async () => JSON.stringify(BLOG_MANIFEST)),
    };

    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(primary as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(fallback as any);

    const plan = await githubAppService.generateIntegrationFiles({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'blog_with_newsletter',
    });

    expect(plan.framework).toBe('nextjs-app');
    expect(plan.baseBranch).toBe('main');
    expect(plan.prTitle).toBe(BLOG_MANIFEST.prTitle);
    expect(plan.files).toHaveLength(BLOG_MANIFEST.files.length);
    expect(plan.files.map((f) => f.path)).toEqual(BLOG_MANIFEST.files.map((f) => f.path));
    expect(plan.files[4].code).toContain('# Welcome to our blog');

    const manifestCallsMade = calls.filter((c) => c.prompt.includes('Return ONLY strict JSON in this exact shape'));
    expect(manifestCallsMade).toHaveLength(2);
    expect(manifestCallsMade[1].options).toMatchObject({ jsonMode: true, maxOutputTokens: 4096 });
    expect(manifestCallsMade[1].prompt).not.toContain('"code":');

    const fileCalls = calls.filter((c) => !c.prompt.includes('Return ONLY strict JSON in this exact shape'));
    expect(fileCalls).toHaveLength(BLOG_MANIFEST.files.length);
    for (const call of fileCalls) {
      expect(call.options).toMatchObject({ maxOutputTokens: 4096 });
      expect(call.prompt).toMatch(/File to write now:\nPath: [^\n]+/);
      expect(call.prompt).toContain('Return ONLY the complete final contents of this file.');
    }
    expect(fallback.complete).not.toHaveBeenCalled();
  });

  it('plans a blog-only integration without a signup form, env keys or client SDK', async () => {
    const blogOnlyManifest = {
      framework: 'nextjs-app',
      prTitle: 'feat: add MIDAS-powered blog',
      prBody: 'Adds blog index and reader pages backed by the MIDAS public archive API.',
      files: [
        { path: 'app/blog/page.tsx', description: 'Blog index page' },
        { path: 'app/blog/[slug]/page.tsx', description: 'Blog article reader' },
      ],
    };
    const prompts: string[] = [];
    const primary = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async (prompt: string) => {
        prompts.push(prompt);
        if (prompt.includes('Return ONLY strict JSON in this exact shape')) return JSON.stringify(blogOnlyManifest);
        return 'export default function Blog() { return null; }';
      }),
    };
    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(primary as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(primary as any);

    const plan = await githubAppService.generateIntegrationFiles({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'blog',
    });

    expect(plan.preset).toBe('blog');
    expect(plan.files.map((f) => f.path)).toEqual(['app/blog/page.tsx', 'app/blog/[slug]/page.tsx']);
    expect(prompts[0]).toContain('Do NOT add a newsletter signup form');
    expect(plan.validation.checks.find((c) => c.id === 'env-vars')).toMatchObject({ status: 'pass' });
    expect(plan.validation.checks.find((c) => c.id === 'client-sdk')).toMatchObject({ status: 'pass' });
    expect(plan.validation.checks.find((c) => c.id === 'client-sdk')?.detail).toContain('not required');
  });

  it('falls back to another provider when the primary truncates one generated file', async () => {
    const primary = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async (prompt: string) => {
        if (prompt.includes('Return ONLY strict JSON in this exact shape')) return JSON.stringify(BLOG_MANIFEST);
        const path = extractPlannedPath(prompt);
        if (path === 'app/blog/[slug]/page.tsx') {
          throw new Error('Gemini hit the output token limit (4096) before finishing its response.');
        }
        return `export default function Generated() { return null; }`;
      }),
    };
    const fallback = {
      name: 'openai',
      isAvailable: async () => true,
      complete: vi.fn(async (prompt: string) => {
        const path = extractPlannedPath(prompt);
        return path ? `// fallback for ${path}\nexport default function Generated() { return null; }` : '{}';
      }),
    };

    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(primary as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(fallback as any);

    const plan = await githubAppService.generateIntegrationFiles({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'blog_with_newsletter',
    });

    const reader = plan.files.find((f) => f.path === 'app/blog/[slug]/page.tsx');
    expect(reader?.code).toContain('fallback for app/blog/[slug]/page.tsx');
    expect(fallback.complete).toHaveBeenCalled();
  });

  it('reports a clear error when no provider returns a valid manifest', async () => {
    const broken = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn().mockResolvedValue('not json at all'),
    };
    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(broken as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(broken as any);

    await expect(
      githubAppService.generateIntegrationFiles({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'blog_with_newsletter',
      })
    ).rejects.toThrow(/could not produce a valid integration plan after retrying/i);
  });

  it('reads bounded context, detects an existing implementation, and supports authorized updates with diffs', async () => {
    const REPO_FILES: Record<string, { content: string; sha: string }> = {
      '.env.example': { content: 'MIDAS_PUBLISHABLE_KEY=midas_pk_demo\nDATABASE_URL=secret\n', sha: 'envsha' },
      'package.json': {
        content: JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '2.0.0' } }),
        sha: 'pkgsha',
      },
      'components/MidasNewsletter.tsx': {
        content: `"use client";\nimport { MidasModal } from '@midas-aem/client/react';\nexport function MidasNewsletter() { return <MidasModal />; }`,
        sha: 'compsha',
      },
      'app/layout.tsx': {
        content: `export default function RootLayout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}</body></html>;\n}`,
        sha: 'layoutsha',
      },
      'tests/midas-newsletter.test.tsx': {
        content: `import { it, expect } from 'vitest';\nit('renders', () => expect(true).toBe(true));`,
        sha: 'testsha',
      },
      'app/page.tsx': { content: 'export default function Page() { return null; }', sha: 'pagesha' },
    };
    const fetchedContents: string[] = [];
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      if (path.includes('/git/trees/')) {
        return {
          tree: Object.entries(REPO_FILES).map(([filePath, meta]) => ({
            type: 'blob',
            path: filePath,
            sha: meta.sha,
          })),
        };
      }
      const contentMatch = path.match(/^\/repos\/Pyrex611\/midas-web\/contents\/([^?]+)\?ref=/);
      if (contentMatch) {
        const filePath = decodeURIComponent(contentMatch[1]);
        fetchedContents.push(filePath);
        const file = REPO_FILES[filePath];
        if (!file) throw new Error(`Unexpected GitHub path ${path}`);
        return { content: Buffer.from(file.content).toString('base64'), sha: file.sha };
      }
      throw new Error(`Unexpected GitHub path ${path}`);
    });

    const UPDATE_MANIFEST = {
      framework: 'nextjs-app',
      prTitle: 'feat: wire existing MIDAS newsletter',
      prBody: 'Reuses the existing newsletter component and adds tests.',
      testPlan: 'npx vitest run tests/midas-newsletter.test.tsx',
      files: [
        { path: 'app/layout.tsx', action: 'update', description: 'Mount existing newsletter component' },
        { path: 'components/MidasNewsletter.tsx', action: 'update', description: 'Add endpoint and theme mode' },
        { path: 'tests/midas-newsletter.test.tsx', action: 'update', description: 'Assert modal wiring' },
      ],
    };
    const updatedLayout = `import { MidasNewsletter } from '../components/MidasNewsletter';\nexport default function RootLayout({ children }: { children: React.ReactNode }) {\n  return <html><body>{children}<MidasNewsletter /></body></html>;\n}`;
    const updatedComponent = `"use client";\nimport { MidasModal } from '@midas-aem/client/react';\nexport function MidasNewsletter() { return <MidasModal endpoint="/api/midas/subscribe" themeMode="match-host" />; }`;
    const updatedTest = `import { it, expect } from 'vitest';\nit('renders', () => expect(true).toBe(true));\nit('mounts', () => expect(true).toBe(true));`;
    const prompts: string[] = [];
    const provider = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async (prompt: string) => {
        prompts.push(prompt);
        if (prompt.includes('Return ONLY strict JSON in this exact shape')) return JSON.stringify(UPDATE_MANIFEST);
        const target = extractPlannedPath(prompt);
        if (target === 'app/layout.tsx') return updatedLayout;
        if (target === 'components/MidasNewsletter.tsx') return updatedComponent;
        if (target === 'tests/midas-newsletter.test.tsx') return updatedTest;
        throw new Error(`Unexpected target ${target}`);
      }),
    };
    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(provider as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(null as any);

    const plan = await githubAppService.generateIntegrationFiles({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'newsletter_modal',
    });

    expect(planGuardService.assertIntegrationPresetAccess).toHaveBeenCalledWith('u_1', 'newsletter_modal');
    expect(plan.repoContext.framework).toBe('nextjs-app');
    expect(plan.repoContext.testRunner).toBe('vitest');
    expect(plan.repoContext.existingImplementation.map((e) => e.path)).toContain('components/MidasNewsletter.tsx');
    expect(plan.repoContext.envExampleKeys).toEqual(['MIDAS_PUBLISHABLE_KEY']);
    expect(plan.repoContext.relevantFiles.every((f) => !('content' in f))).toBe(true);
    expect(fetchedContents).not.toContain('app/page.tsx');
    expect(fetchedContents).toEqual(
      expect.arrayContaining(['package.json', 'components/MidasNewsletter.tsx', 'app/layout.tsx', 'tests/midas-newsletter.test.tsx'])
    );

    expect(plan.files).toHaveLength(3);
    expect(plan.files.every((f) => f.operation === 'update')).toBe(true);
    const layout = plan.files.find((f) => f.path === 'app/layout.tsx');
    expect(layout?.baseSha).toBe('layoutsha');
    expect(layout?.diff).toContain('+import { MidasNewsletter }');
    expect(layout?.diff).toContain('+');
    expect(plan.planToken).toBeTruthy();
    expect(plan.prBody).toContain('### Test plan');
    expect(plan.validation.checks.find((c) => c.id === 'tests')?.status).toBe('pass');
    expect(plan.validation.checks.find((c) => c.id === 'client-sdk')?.status).toBe('warn');
    expect(plan.validation.checks.find((c) => c.id === 'existing-implementation')?.detail).toContain(
      'components/MidasNewsletter.tsx'
    );

    const manifestPrompt = prompts.find((p) => p.includes('Return ONLY strict JSON in this exact shape')) || '';
    expect(manifestPrompt).toContain('Existing MIDAS references detected');
    expect(manifestPrompt).toContain('at most 4 existing source files');
    const layoutPrompt = prompts.find((p) => p.includes('File to write now:\nPath: app/layout.tsx')) || '';
    expect(layoutPrompt).toContain('Action: update');
    expect(layoutPrompt).toContain('Current file contents:');
    expect(layoutPrompt).toContain('RootLayout');
  });

  it('plans MIDAS-powered blog pages using POST-only proxy and the public archive API', async () => {
    mocks.prismaMock.gong.findFirst.mockResolvedValue({
      id: 'gong_1',
      slug: 'weekly',
      publishableKey: 'midas_pk_demo',
      user: { settings: { publicHandle: 'acme' } },
    });
    const mainProvider = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async () => JSON.stringify(BLOG_MANIFEST)),
    };
    const prompts: string[] = [];
    (mainProvider.complete as any).mockImplementation(async (prompt: string) => {
      prompts.push(prompt);
      if (prompt.includes('Return ONLY strict JSON in this exact shape')) return JSON.stringify(BLOG_MANIFEST);
      const path = extractPlannedPath(prompt);
      return path?.endsWith('.md') ? '# Post' : `export default function Generated() { return null; }\n// ${path}`;
    });
    const fallback = { name: 'openai', isAvailable: async () => true, complete: vi.fn() };
    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(mainProvider as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(fallback as any);

    await githubAppService.generateIntegrationFiles({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'blog_with_newsletter',
    });

    const combined = prompts.join('\n');
    expect(combined).toContain('/api/public/town-crier/archive/acme/weekly');
    expect(combined).toContain("export { POST } from '@midas-aem/client/next'");
    expect(combined).not.toContain('export { GET, POST }');
  });

  it('requires a planned test file when the repository has a test runner', async () => {
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      if (path.includes('/git/trees/')) {
        return {
          tree: [
            { type: 'blob', path: 'package.json' },
            { type: 'blob', path: 'app/page.tsx' },
          ],
        };
      }
      if (path.includes('/contents/package.json')) {
        return {
          content: Buffer.from(JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '2.0.0' } })).toString('base64'),
          sha: 'pkgsha',
        };
      }
      throw new Error(`Unexpected GitHub path ${path}`);
    });
    const noTests = {
      ...BLOG_MANIFEST,
      files: BLOG_MANIFEST.files.filter((f) => !f.path.includes('test')),
    };
    const provider = {
      name: 'gemini',
      isAvailable: async () => true,
      complete: vi.fn(async () => JSON.stringify(noTests)),
    };
    vi.spyOn(aiService, 'resolveGeminiKey').mockResolvedValue('gem-key');
    vi.spyOn(aiService, 'createProviderInstance').mockReturnValue(provider as any);
    vi.spyOn(aiService, 'resolveUserProvider').mockResolvedValue(null as any);

    await expect(
      githubAppService.generateIntegrationFiles({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'blog_with_newsletter',
      })
    ).rejects.toThrow(/could not produce a valid integration plan/i);
    expect(provider.complete).toHaveBeenCalledTimes(2);
  });

  it('opens a PR for an authorized update when the plan token matches and base SHA is unchanged', async () => {
    const code = `import { MidasNewsletter } from '../components/MidasNewsletter';\nexport default function RootLayout() { return <main><MidasNewsletter /></main>; }`;
    const files = [
      { path: 'app/layout.tsx', description: 'Mount newsletter', operation: 'update' as const, baseSha: 'layoutsha', code },
    ];
    const planToken = signIntegrationPlan({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      baseBranch: 'main',
      preset: 'newsletter_modal',
      files: [{ path: 'app/layout.tsx', operation: 'update', baseSha: 'layoutsha', codeHash: integrationCodeHash(code) }],
    });
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      if (path === '/repos/Pyrex611/midas-web/git/ref/heads/main') return { object: { sha: 'basecommit' } };
      if (path === '/repos/Pyrex611/midas-web/git/commits/basecommit') return { tree: { sha: 'basetree' } };
      if (path === '/repos/Pyrex611/midas-web/git/trees/basetree?recursive=1') {
        return {
          tree: [
            { type: 'blob', path: 'app/layout.tsx', sha: 'layoutsha' },
            { type: 'blob', path: 'package.json', sha: 'pkgsha' },
          ],
        };
      }
      if (path === '/repos/Pyrex611/midas-web/git/blobs') return { sha: 'newblobsha' };
      if (path === '/repos/Pyrex611/midas-web/git/trees') return { sha: 'newtreesha' };
      if (path === '/repos/Pyrex611/midas-web/git/commits') return { sha: 'newcommitsha' };
      if (path === '/repos/Pyrex611/midas-web/git/refs') return {};
      if (path === '/repos/Pyrex611/midas-web/pulls') return { number: 42, html_url: 'https://github.com/Pyrex611/midas-web/pull/42' };
      throw new Error(`Unexpected GitHub path ${path}`);
    });

    const result = await githubAppService.openIntegrationPullRequest({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      preset: 'newsletter_modal',
      planToken,
      prTitle: 'feat: wire newsletter',
      prBody: 'Tested in PR checks.',
      files,
    });

    expect(result).toMatchObject({
      success: true,
      prNumber: 42,
      filesCommitted: ['app/layout.tsx'],
      operations: [{ path: 'app/layout.tsx', operation: 'update' }],
    });
    const gh = (githubAppService as any).ghFetch;
    const blobCall = gh.mock.calls.find((c: any[]) => String(c[1]).endsWith('/git/blobs'));
    expect(blobCall).toBeTruthy();
    expect(JSON.parse(blobCall[2].body).content).toBe(code);
  });

  it('rejects an update when the repository file changed after planning', async () => {
    const code = 'export default function RootLayout() { return <main />; }';
    const planToken = signIntegrationPlan({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      baseBranch: 'main',
      preset: 'newsletter_modal',
      files: [{ path: 'app/layout.tsx', operation: 'update', baseSha: 'layoutsha', codeHash: integrationCodeHash(code) }],
    });
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      if (path === '/repos/Pyrex611/midas-web/git/ref/heads/main') return { object: { sha: 'basecommit' } };
      if (path === '/repos/Pyrex611/midas-web/git/commits/basecommit') return { tree: { sha: 'basetree' } };
      if (path === '/repos/Pyrex611/midas-web/git/trees/basetree?recursive=1') {
        return { tree: [{ type: 'blob', path: 'app/layout.tsx', sha: 'updatedsha' }] };
      }
      throw new Error(`Unexpected GitHub path ${path}`);
    });

    await expect(
      githubAppService.openIntegrationPullRequest({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'newsletter_modal',
        planToken,
        prTitle: 'feat: wire newsletter',
        prBody: '',
        files: [{ path: 'app/layout.tsx', description: 'Mount', operation: 'update', baseSha: 'layoutsha', code }],
      })
    ).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/changed in the repository/) });
  });

  it('requires a signed plan token even for create-only pull requests', async () => {
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      throw new Error(`Unexpected GitHub path ${path}`);
    });
    await expect(
      githubAppService.openIntegrationPullRequest({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'newsletter_modal',
        prTitle: 'feat: add newsletter',
        prBody: '',
        files: [{ path: 'components/MidasSignup.tsx', description: 'Signup', operation: 'create', code: 'export default function X() { return null; }' }],
      })
    ).rejects.toThrow(/plan token is required/i);
  });

  it('rejects modified update code or missing plan tokens', async () => {
    const plannedCode = 'export default function RootLayout() { return <main />; }';
    const planToken = signIntegrationPlan({
      userId: 'u_1',
      repoFullName: 'Pyrex611/midas-web',
      baseBranch: 'main',
      preset: 'newsletter_modal',
      files: [{ path: 'app/layout.tsx', operation: 'update', baseSha: 'layoutsha', codeHash: integrationCodeHash(plannedCode) }],
    });
    (githubAppService as any).ghFetch.mockImplementation(async (_token: string, path: string) => {
      if (path === '/repos/Pyrex611/midas-web') return { default_branch: 'main' };
      throw new Error(`Unexpected GitHub path ${path}`);
    });

    await expect(
      githubAppService.openIntegrationPullRequest({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'newsletter_modal',
        planToken,
        prTitle: 'feat: wire',
        prBody: '',
        files: [
          {
            path: 'app/layout.tsx',
            description: 'Mount',
            operation: 'update',
            baseSha: 'layoutsha',
            code: `${plannedCode}\n// tampered`,
          },
        ],
      })
    ).rejects.toThrow(/differ from the reviewed integration plan/);

    await expect(
      githubAppService.openIntegrationPullRequest({
        userId: 'u_1',
        repoFullName: 'Pyrex611/midas-web',
        preset: 'newsletter_modal',
        prTitle: 'feat: wire',
        prBody: '',
        files: [{ path: 'app/layout.tsx', description: 'Mount', operation: 'update', baseSha: 'layoutsha', code: plannedCode }],
      })
    ).rejects.toThrow(/plan token is required/);
  });
});
