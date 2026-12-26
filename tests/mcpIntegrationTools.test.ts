import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    agentJob: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  },
  github: {
    getStatus: vi.fn(),
    generateIntegrationFiles: vi.fn(),
    openIntegrationPullRequest: vi.fn(),
  },
  approval: { check: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/services/githubApp.service', () => ({ githubAppService: m.github }));
vi.mock('../server/services/approval.service', () => ({ approvalService: m.approval }));

import { mcpService } from '../server/services/mcp.service';

const actor = { userId: 'u1', userEmail: 'owner@example.com', scopes: ['integrations:read', 'integrations:write'], baseUrl: 'https://midas.pyrexxai.com' };
const plan = {
  framework: 'nextjs-app',
  baseBranch: 'main',
  preset: 'blog_with_newsletter',
  prTitle: 'feat: add MIDAS blog and newsletter',
  prBody: 'Adds the blog and newsletter integration.',
  planToken: 'signed-plan-token',
  files: [
    {
      path: 'app/blog/page.tsx',
      description: 'Blog index',
      operation: 'create',
      code: 'export default function BlogPage() { return <main>Blog</main>; }',
    },
  ],
  validation: { checks: [{ id: 'repo-context', label: 'Bounded repository context', status: 'pass', detail: 'ok' }] },
  repoContext: { framework: 'nextjs-app', relevantFiles: [] },
};

function storedPlanJob(over: Record<string, any> = {}) {
  return {
    id: 'job_plan_1',
    status: 'DONE',
    input: { kind: 'github_plan_pr', repoFullName: 'acme/site', preset: 'blog_with_newsletter' },
    result: plan,
    ...over,
  };
}

describe('MCP website integration tools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.prisma.agentJob.create.mockResolvedValue({ id: 'job_plan_1' });
    m.prisma.agentJob.update.mockResolvedValue({});
    m.github.getStatus.mockResolvedValue({ connected: true, tokenStatus: 'valid', allowedIntegrationPresets: ['newsletter_modal', 'blog_with_newsletter'] });
    m.github.generateIntegrationFiles.mockResolvedValue(plan);
    m.github.openIntegrationPullRequest.mockResolvedValue({ success: true, prNumber: 7, prUrl: 'https://github.com/acme/site/pull/7', branchName: 'midas/auto-integrate-1', filesCommitted: ['app/blog/page.tsx'] });
    m.approval.check.mockResolvedValue({ ok: false, approvalId: 'ap_1', message: 'APPROVAL REQUIRED' });
  });

  it('checks GitHub connection status with the integrations:read scope', async () => {
    const ok = await mcpService.callTool('midas_github_integration_status', {}, actor);
    expect(ok.isError).toBeFalsy();
    expect(m.github.getStatus).toHaveBeenCalledWith('u1', true);
    expect(ok.structuredContent).toMatchObject({ success: true, connected: true, tokenStatus: 'valid' });

    const denied = await mcpService.callTool('midas_github_integration_status', {}, { ...actor, scopes: ['campaigns:read'] });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toMatch(/integrations:read/);
  });

  it('plans a website integration, saves the full plan, and returns compact file metadata', async () => {
    const res = await mcpService.callTool(
      'midas_plan_website_integration',
      { repoFullName: ' acme/site ', preset: 'blog_with_newsletter', goal: 'Add /blog and newsletter signup' },
      actor
    );
    expect(res.isError).toBeFalsy();
    expect(m.github.generateIntegrationFiles).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', repoFullName: 'acme/site', preset: 'blog_with_newsletter', goal: 'Add /blog and newsletter signup' })
    );
    expect(m.prisma.agentJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'u1', input: expect.objectContaining({ kind: 'github_plan_pr', repoFullName: 'acme/site', source: 'mcp' }) }),
    });
    expect(m.prisma.agentJob.update).toHaveBeenLastCalledWith({
      where: { id: 'job_plan_1' },
      data: { status: 'DONE', result: plan },
    });
    expect(res.structuredContent).toMatchObject({
      success: true,
      planId: 'job_plan_1',
      repoFullName: 'acme/site',
      files: [expect.objectContaining({ path: 'app/blog/page.tsx', operation: 'create', bytes: plan.files[0].code.length })],
    });
    expect(res.structuredContent.files[0].code).toBeUndefined();
    expect(res.structuredContent.nextStep).toMatch(/Approvals/);
  });

  it('rejects malformed repositories and invalid presets before creating a plan job', async () => {
    const badRepo = await mcpService.callTool('midas_plan_website_integration', { repoFullName: 'not-a-repo' }, actor);
    expect(badRepo.isError).toBe(true);
    expect(badRepo.content[0].text).toMatch(/owner\/repo/);

    const badPreset = await mcpService.callTool('midas_plan_website_integration', { repoFullName: 'acme/site', preset: 'everything' }, actor);
    expect(badPreset.isError).toBe(true);
    expect(badPreset.content[0].text).toMatch(/preset/i);
    expect(m.prisma.agentJob.create).not.toHaveBeenCalled();
  });

  it('marks a failed plan job as FAILED and surfaces the error', async () => {
    m.github.generateIntegrationFiles.mockRejectedValue(new Error('The AI could not produce a valid integration plan'));
    const res = await mcpService.callTool('midas_plan_website_integration', { repoFullName: 'acme/site' }, actor);
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/could not produce a valid integration plan/);
    expect(m.prisma.agentJob.update).toHaveBeenLastCalledWith({
      where: { id: 'job_plan_1' },
      data: { status: 'FAILED', error: 'The AI could not produce a valid integration plan' },
    });
  });

  it('requires explicit confirmation before requesting PR approval', async () => {
    const res = await mcpService.callTool('midas_open_website_integration_pr', { planId: 'job_plan_1' }, actor);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ requiresConfirmation: true, planId: 'job_plan_1' });
    expect(m.approval.check).not.toHaveBeenCalled();
    expect(m.github.openIntegrationPullRequest).not.toHaveBeenCalled();
  });

  it('opens no PR until a person approves the exact saved plan', async () => {
    m.prisma.agentJob.findFirst.mockResolvedValue(storedPlanJob());
    const pending = await mcpService.callTool(
      'midas_open_website_integration_pr',
      { planId: 'job_plan_1', confirmSend: true },
      actor
    );
    expect(pending.structuredContent).toMatchObject({ requiresApproval: true, approvalId: 'ap_1' });
    expect(m.approval.check).toHaveBeenCalledWith(
      'u1',
      'midas_open_website_integration_pr',
      expect.objectContaining({ planId: 'job_plan_1', confirmSend: true }),
      'open a GitHub pull request for acme/site (blog_with_newsletter, 1 file(s), plan job_plan_1)'
    );
    expect(m.github.openIntegrationPullRequest).not.toHaveBeenCalled();

    m.approval.check.mockResolvedValueOnce({ ok: true });
    const opened = await mcpService.callTool(
      'midas_open_website_integration_pr',
      { planId: 'job_plan_1', confirmSend: true, approvalId: 'ap_1' },
      actor
    );
    expect(opened.isError).toBeFalsy();
    expect(opened.structuredContent).toMatchObject({ success: true, prNumber: 7 });
    expect(m.github.openIntegrationPullRequest).toHaveBeenCalledWith({
      userId: 'u1',
      repoFullName: 'acme/site',
      preset: 'blog_with_newsletter',
      planToken: 'signed-plan-token',
      prTitle: plan.prTitle,
      prBody: plan.prBody,
      files: plan.files,
    });
  });

  it('rejects missing, unowned or non-plan jobs before asking for approval', async () => {
    m.prisma.agentJob.findFirst.mockResolvedValueOnce(null);
    const missing = await mcpService.callTool(
      'midas_open_website_integration_pr',
      { planId: 'missing', confirmSend: true },
      actor
    );
    expect(missing.isError).toBe(true);
    expect(m.approval.check).not.toHaveBeenCalled();

    m.prisma.agentJob.findFirst.mockResolvedValueOnce(storedPlanJob({ input: { kind: 'agent_chat' } }));
    const wrongKind = await mcpService.callTool(
      'midas_open_website_integration_pr',
      { planId: 'job_plan_1', confirmSend: true },
      actor
    );
    expect(wrongKind.isError).toBe(true);
    expect(m.approval.check).not.toHaveBeenCalled();
    expect(m.prisma.agentJob.findFirst).toHaveBeenCalledWith({ where: { id: 'job_plan_1', userId: 'u1' } });
  });
});
