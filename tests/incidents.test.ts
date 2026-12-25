import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ findMany: vi.fn(), notify: vi.fn(), email: vi.fn() }));
vi.mock('../server/lib/prisma', () => ({ default: { user: { findMany: m.findMany } } }));
vi.mock('../server/services/notification.service', () => ({ notificationService: { create: m.notify } }));
vi.mock('../server/services/authEmailHook.service', () => ({ authEmailHookService: { sendPlatformEmail: m.email } }));

import { incidentService } from '../server/services/incident.service';
import { runHealthChecks } from '../server/services/health.service';
import { errorHandler } from '../server/middleware/errorHandler.middleware';

const res = () => { const r: any = { headersSent: false, statusCode: 200, headers: {} as Record<string, any> }; r.status = (c: number) => { r.statusCode = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; r.getHeader = (k: string) => r.headers[k.toLowerCase()]; r.setHeader = (k: string, v: any) => { r.headers[k.toLowerCase()] = v; }; return r; };

describe('incident alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPPORT_EMAIL = 'support@pyrexxai.com';
    m.findMany.mockResolvedValue([{ id: 'a1', email: 'boss@pyrexxai.com' }]);
  });

  it('alerts admins in-app and emails admins plus the support mailbox', async () => {
    expect(await incidentService.report('k1', 'Database down', 'connection refused')).toBe(true);
    expect(m.notify).toHaveBeenCalledOnce();
    expect(m.email.mock.calls.map((c) => c[0]).sort()).toEqual(['boss@pyrexxai.com', 'support@pyrexxai.com']);
  });

  it('sends the same incident only once per quiet period', async () => {
    await incidentService.report('k2', 'x', 'y');
    expect(await incidentService.report('k2', 'x', 'y')).toBe(false);
    expect(m.notify).toHaveBeenCalledOnce();
  });

  it('never throws when delivery fails', async () => {
    m.findMany.mockRejectedValue(new Error('db down'));
    await expect(incidentService.report('k3', 'x', 'y')).resolves.toBe(false);
  });
});

describe('health checks', () => {
  it('reports ok when every check passes', async () => {
    const r = await runHealthChecks([{ name: 'db', run: async () => {} }]);
    expect(r.status).toBe('ok');
  });
  it('reports degraded with the reason when a check fails or hangs', async () => {
    const r = await runHealthChecks([{ name: 'db', run: async () => { throw new Error('refused'); } }, { name: 'slow', run: () => new Promise(() => {}) }], 50);
    expect(r.status).toBe('degraded');
    expect(r.checks.db).toBe('refused');
    expect(r.checks.slow).toMatch(/timed out/);
  });
});

describe('global error handler', () => {
  beforeEach(() => { vi.clearAllMocks(); m.findMany.mockResolvedValue([{ id: 'a1', email: 'boss@pyrexxai.com' }]); });
  it('hides internals from users and alerts admins for server faults', async () => {
    const r = res();
    errorHandler(new Error('secret db password leaked in message'), { method: 'GET', path: '/api/x' } as any, r, vi.fn());
    expect(r.statusCode).toBe(500);
    expect(r.body.error).not.toContain('secret');
    expect(r.body.requestId).toBeTruthy();
    await new Promise((x) => setTimeout(x, 20));
    expect(m.notify).toHaveBeenCalled();
  });
  it('keeps client errors readable and does not alert', async () => {
    const r = res();
    errorHandler(Object.assign(new Error('Campaign not found'), { status: 404 }), { method: 'GET', path: '/api/c/1' } as any, r, vi.fn());
    expect(r.statusCode).toBe(404);
    expect(r.body.error).toBe('Campaign not found');
    expect(m.notify).not.toHaveBeenCalled();
  });
});
