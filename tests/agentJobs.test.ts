import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), findFirst: vi.fn(), execute: vi.fn(), waits: [] as Promise<any>[] }));
vi.mock('../server/lib/prisma', () => ({ default: { agentJob: { create: m.create, update: m.update, findFirst: m.findFirst } } }));
vi.mock('../server/services/agentChat.service', () => ({ agentChatService: { executeCommand: m.execute } }));
vi.mock('../server/lib/waitUntil', () => ({ safeWaitUntil: (p: Promise<any>) => m.waits.push(p) }));
vi.mock('../server/services/ai.service', () => ({ aiService: {} }));
vi.mock('../server/services/skills.service', () => ({ skillsService: {} }));

import { startAgentJob, getAgentJob } from '../server/controllers/ai.controller';

const res = () => { const r: any = { statusCode: 200 }; r.status = (c: number) => { r.statusCode = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; return r; };
const req = (body: any = {}, params: any = {}) => ({ body, params, user: { id: 'u1', email: 'u@x.io' } }) as any;

describe('agent jobs', () => {
  beforeEach(() => { vi.clearAllMocks(); m.waits.length = 0; m.create.mockResolvedValue({ id: 'j1' }); m.update.mockResolvedValue({}); });

  it('returns a job id immediately and records the result', async () => {
    m.execute.mockResolvedValue({ reply: 'done' });
    const r = res(); await startAgentJob(req({ message: 'create a campaign' }), r);
    expect(r.statusCode).toBe(202); expect(r.body).toEqual({ jobId: 'j1' });
    await Promise.all(m.waits);
    expect(m.update).toHaveBeenLastCalledWith({ where: { id: 'j1' }, data: { status: 'DONE', result: { reply: 'done' } } });
  });

  it('records a readable failure instead of throwing', async () => {
    m.execute.mockRejectedValue(new Error('provider down'));
    await startAgentJob(req({ message: 'x' }), res()); await Promise.all(m.waits);
    expect(m.update).toHaveBeenLastCalledWith({ where: { id: 'j1' }, data: { status: 'FAILED', error: 'provider down' } });
  });

  it('only shows a user their own jobs and stops stale ones', async () => {
    m.findFirst.mockResolvedValue({ id: 'j1', status: 'RUNNING', result: null, error: null, updatedAt: new Date(Date.now() - 400_000) });
    const r = res(); await getAgentJob(req({}, { id: 'j1' }), r);
    expect(m.findFirst.mock.calls[0][0].where).toEqual({ id: 'j1', userId: 'u1' });
    expect(r.body.status).toBe('FAILED');
  });
});
