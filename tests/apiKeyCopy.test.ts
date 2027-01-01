import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';

const mocks = vi.hoisted(() => ({
  prisma: {
    apiKey: {
      count: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    workspace: { findUnique: vi.fn() },
    project: { findFirst: vi.fn() },
    workspaceAuditLog: { create: vi.fn() },
    agentJob: { findFirst: vi.fn() },
  },
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));

import {
  createWorkspaceApiKey,
  revealWorkspaceApiKey,
} from '../server/controllers/apiKey.controller';
import { getContentJob } from '../server/controllers/content.controller';
import cliRoutes from '../server/routes/cli.routes';

const savedKey = process.env.ENCRYPTION_KEY;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32);
  mocks.prisma.apiKey.count.mockResolvedValue(0);
  mocks.prisma.workspace.findUnique.mockResolvedValue({
    id: 'ws1',
    projects: [
      { id: 'proj_default', slug: 'default', name: 'Default project' },
      { id: 'proj_pyro', slug: 'pyro', name: 'Pyro' },
    ],
  });
  mocks.prisma.workspaceAuditLog.create.mockResolvedValue({ id: 'aud_1' });
});

afterAll(() => {
  if (savedKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = savedKey;
});

function mockRes() {
  const res: any = { statusCode: 200, body: null };
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((body: any) => {
    res.body = body;
    return res;
  });
  return res;
}

describe('API keys can be copied after creation', () => {
  it('stores the key encrypted and reveals the same key later for the owner', async () => {
    let stored: any = null;
    mocks.prisma.apiKey.create.mockImplementation(async ({ data }: any) => {
      stored = { id: 'key_1', createdAt: new Date(), revokedAt: null, ...data };
      return stored;
    });

    const createdRes = mockRes();
    await createWorkspaceApiKey({ user: { id: 'u1' }, body: { label: 'CLI key', scopes: ['*'] } } as any, createdRes, vi.fn());
    expect(createdRes.statusCode).toBe(201);
    const plaintext = createdRes.body.plaintextKey;
    expect(plaintext).toMatch(/^midas_live_/);
    expect(stored.keyEncrypted).toMatch(/^v1:/);
    expect(stored.keyEncrypted).not.toContain(plaintext);
    expect(createdRes.body.message).toMatch(/copy it again/i);

    mocks.prisma.apiKey.findFirst.mockResolvedValue(stored);
    const revealRes = mockRes();
    await revealWorkspaceApiKey({ user: { id: 'u1' }, params: { id: 'key_1' } } as any, revealRes, vi.fn());
    expect(revealRes.statusCode).toBe(200);
    expect(revealRes.body).toEqual({ id: 'key_1', plaintextKey: plaintext });
    expect(mocks.prisma.apiKey.findFirst).toHaveBeenCalledWith({ where: { id: 'key_1', userId: 'u1', revokedAt: null } });
  });

  it('binds a new key to a project by slug and audits key creation', async () => {
    mocks.prisma.project.findFirst.mockResolvedValue({ id: 'proj_pyro' });
    mocks.prisma.apiKey.create.mockImplementation(async ({ data }: any) => ({ id: 'key_pyro', createdAt: new Date(), revokedAt: null, ...data }));
    const res = mockRes();
    await createWorkspaceApiKey({ user: { id: 'u1' }, body: { label: 'Pyro bot', scopes: ['transactional:send'], projectSlug: 'pyro' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(201);
    expect(res.body.projectId).toBe('proj_pyro');
    expect(mocks.prisma.project.findFirst).toHaveBeenCalledWith({
      where: { workspaceId: 'ws1', OR: [{ id: 'pyro' }, { slug: 'pyro' }] },
      select: { id: true },
    });
    expect(mocks.prisma.workspaceAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ workspaceId: 'ws1', action: 'api_key.created', targetId: 'key_pyro' }),
      })
    );
  });

  it('explains that legacy hashed keys cannot be shown again', async () => {
    mocks.prisma.apiKey.findFirst.mockResolvedValue({ id: 'key_old', userId: 'u1', keyEncrypted: null });
    const res = mockRes();
    await revealWorkspaceApiKey({ user: { id: 'u1' }, params: { id: 'key_old' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toMatch(/cannot be shown again/i);
  });

  it('returns 404 for unknown, revoked or other users keys', async () => {
    mocks.prisma.apiKey.findFirst.mockResolvedValue(null);
    const res = mockRes();
    await revealWorkspaceApiKey({ user: { id: 'u1' }, params: { id: 'nope' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(404);
  });
});

describe('CLI support endpoints', () => {
  let server: Server | undefined;
  let base = '';

  it('reports whoami with API key scopes', async () => {
    const app = express();
    app.use((req: any, _res, next) => {
      req.user = { id: 'u1', email: 'founder@example.test', isAdmin: false };
      req.apiUser = { id: 'u1', scopes: ['campaigns:read', 'town_crier:write'], keyId: 'key_1' };
      next();
    });
    app.use('/api/cli', cliRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server!.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    base = `http://127.0.0.1:${address.port}`;
    const res = await fetch(`${base}/api/cli/whoami`);
    const body = (await res.json()) as any;
    expect(body).toMatchObject({
      authenticated: true,
      email: 'founder@example.test',
      authType: 'api_key',
      scopes: ['campaigns:read', 'town_crier:write'],
    });
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  });

  it('returns content job state for the owner only', async () => {
    mocks.prisma.agentJob.findFirst.mockResolvedValue({
      id: 'job_1',
      status: 'DONE',
      result: { drafts: [] },
      error: null,
      updatedAt: new Date(),
      input: { kind: 'content_portfolio' },
    });
    const res = mockRes();
    await getContentJob({ user: { id: 'u1' }, params: { id: 'job_1' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ id: 'job_1', status: 'DONE' });

    mocks.prisma.agentJob.findFirst.mockResolvedValue({ id: 'job_2', status: 'DONE', input: { kind: 'github_plan_pr' } });
    const res2 = mockRes();
    await getContentJob({ user: { id: 'u1' }, params: { id: 'job_2' } } as any, res2, vi.fn());
    expect(res2.statusCode).toBe(404);
  });
});
