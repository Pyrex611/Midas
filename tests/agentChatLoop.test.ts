import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  complete: vi.fn(),
  resolveGeminiKey: vi.fn(),
  createProviderInstance: vi.fn(),
  listTools: vi.fn(),
  callTool: vi.fn(),
}));

vi.mock('../server/services/ai.service', () => ({
  aiService: {
    complete: m.complete,
    resolveGeminiKey: m.resolveGeminiKey,
    createProviderInstance: m.createProviderInstance,
  },
}));
vi.mock('../server/services/mcp.service', () => ({
  mcpService: { listTools: m.listTools, callTool: m.callTool },
}));
vi.mock('../server/lib/urls', () => ({ getPublicOrigin: () => 'https://midas.test' }));

import { agentChatService } from '../server/services/agentChat.service';

const baseOptions = { userId: 'u1', userEmail: 'u@x.io' };

beforeEach(() => {
  vi.clearAllMocks();
  m.listTools.mockReturnValue([
    { name: 'midas_list_leads', description: 'List leads', inputSchema: { type: 'object' } },
    { name: 'midas_list_campaigns', description: 'List campaigns', inputSchema: { type: 'object' } },
    { name: 'midas_create_campaign', description: 'Create a campaign', inputSchema: { type: 'object', required: ['name'] } },
    { name: 'midas_send_sandbox_test', description: 'Send test', inputSchema: { type: 'object' } },
  ]);
});

describe('agent chat multi-step loop (A6)', () => {
  it('feeds real tool results into the next planning step and answers from them', async () => {
    m.complete
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_leads', arguments: { limit: 5 }, reply: 'Checking leads.' }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_campaigns', arguments: {}, reply: 'Now checking campaigns.' }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'You have 2 leads (jane@acme.test, bob@acme.test) and 1 campaign: Founder Notes.' }));

    m.callTool
      .mockResolvedValueOnce({ isError: false, structuredContent: { leads: [{ email: 'jane@acme.test' }, { email: 'bob@acme.test' }], total: 2 } })
      .mockResolvedValueOnce({ isError: false, structuredContent: { campaigns: [{ id: 'c1', name: 'Founder Notes' }] } });

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Check my leads and campaigns' });

    expect(m.callTool).toHaveBeenCalledTimes(2);
    expect(m.complete).toHaveBeenCalledTimes(3);
    // Second planner call must contain the REAL result from the first tool.
    const secondPrompt = String(m.complete.mock.calls[1][0]);
    expect(secondPrompt).toContain('jane@acme.test');
    expect(secondPrompt).toContain('Step 1: midas_list_leads');
    // Third planner call must contain both observations.
    const thirdPrompt = String(m.complete.mock.calls[2][0]);
    expect(thirdPrompt).toContain('Founder Notes');
    expect(thirdPrompt).toContain('jane@acme.test');

    expect(result.reply).toContain('You have 2 leads');
    expect(result.executedTool).toBe('midas_list_campaigns');
    expect(result.toolOutput).toEqual({ campaigns: [{ id: 'c1', name: 'Founder Notes' }] });
  });

  it('stops after three tool steps and synthesizes a final answer without more tools', async () => {
    m.complete
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_leads', arguments: { page: 1 } }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_campaigns', arguments: {} }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_leads', arguments: { page: 2 } }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'Final summary from all three results: 12 leads total across 1 campaign.' }));

    m.callTool
      .mockResolvedValueOnce({ isError: false, structuredContent: { total: 5 } })
      .mockResolvedValueOnce({ isError: false, structuredContent: { campaigns: 1 } })
      .mockResolvedValueOnce({ isError: false, structuredContent: { total: 7 } });

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Dig into everything' });

    expect(m.callTool).toHaveBeenCalledTimes(3);
    expect(m.complete).toHaveBeenCalledTimes(4);
    expect(String(m.complete.mock.calls[3][0])).toContain('No more tool calls are allowed');
    expect(result.reply).toBe('Final summary from all three results: 12 leads total across 1 campaign.');
    expect(result.executedTool).toBe('midas_list_leads');
  });

  it('passes tool failures back to the planner so it can recover or explain', async () => {
    m.complete
      .mockResolvedValueOnce(JSON.stringify({ action: 'call_tool', toolName: 'midas_list_leads', arguments: { page: 999 } }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'That page does not exist; your first page has 3 leads.' }));

    m.callTool.mockResolvedValueOnce({ isError: true, content: [{ text: 'Page out of range' }] });

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Check leads page 999' });
    expect(String(m.complete.mock.calls[1][0])).toContain('ERROR: Page out of range');
    expect(result.reply).toContain('first page has 3 leads');
    expect(result.executedTool).toBe('midas_list_leads');
  });

  it('keeps confirmation-required tools gated instead of executing them', async () => {
    m.complete.mockResolvedValueOnce(JSON.stringify({
      action: 'call_tool',
      toolName: 'midas_send_sandbox_test',
      arguments: { senderId: 's1' },
      summary: 'Send a sandbox test',
    }));

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Send a sandbox test' });
    expect(m.callTool).not.toHaveBeenCalled();
    expect(result.requiresConfirmation).toMatchObject({ toolName: 'midas_send_sandbox_test', arguments: { senderId: 's1' } });
  });

  it('"Create a campaign" creates a real campaign and ends with the result and next steps', async () => {
    m.complete.mockResolvedValueOnce(JSON.stringify({
      action: 'call_tool',
      toolName: 'midas_create_campaign',
      arguments: {},
    }));
    m.callTool.mockResolvedValueOnce({
      isError: false,
      structuredContent: {
        success: true,
        campaign: { id: 'camp_1', name: 'My First Campaign', status: 'DRAFT' },
        draftsCreated: 2,
      },
    });

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Create a campaign' });

    expect(m.callTool).toHaveBeenCalledWith('midas_create_campaign', { name: 'My First Campaign' }, expect.objectContaining({ userId: 'u1' }));
    expect(result.executedTool).toBe('midas_create_campaign');
    expect(result.reply).toContain('My First Campaign');
    expect(result.reply).toContain('camp_1');
    expect(result.reply).toContain('2 drafts');
    expect(result.reply).toMatch(/knowledge base/i);
    expect(result.reply).toMatch(/leads/i);
    expect(result.nextActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: 'Open campaign', path: '/campaigns/camp_1' }),
      expect.objectContaining({ label: 'Import leads', path: '/leads' }),
      expect.objectContaining({ label: 'Add knowledge base', path: '/profile?tab=knowledge' }),
      expect.objectContaining({ label: 'Connect a mailbox', path: '/domains' }),
    ]));
  });

  it('still creates a campaign when the planner tries to answer with a question instead of acting', async () => {
    m.complete.mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'What should we name it?' }));
    m.callTool.mockResolvedValueOnce({
      isError: false,
      structuredContent: { success: true, campaign: { id: 'camp_2', name: 'My First Campaign' }, draftsCreated: 1 },
    });

    const result = await agentChatService.executeCommand({ ...baseOptions, message: 'Create a campaign' });
    expect(m.callTool).toHaveBeenCalledWith('midas_create_campaign', expect.objectContaining({ name: 'My First Campaign' }), expect.anything());
    expect(result.reply).toContain('camp_2');
  });
});
