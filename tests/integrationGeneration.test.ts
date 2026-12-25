import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

const mocks = vi.hoisted(() => ({
  prismaMock: {
    gong: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import { GeminiProvider } from '../server/services/ai/providers/gemini.provider';
import { githubAppService } from '../server/services/githubApp.service';
import { aiService } from '../server/services/ai.service';
import { planGuardService } from '../server/services/billing/planGuard.service';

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
    vi.spyOn(planGuardService, 'assertFeatureAccess').mockResolvedValue(undefined as any);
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
});
