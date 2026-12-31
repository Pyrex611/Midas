import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    systemLog: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  incidentReport: vi.fn(),
}));

vi.mock('../server/lib/prisma', () => ({ default: mocks.prisma }));
vi.mock('../server/services/incident.service', () => ({ incidentService: { report: mocks.incidentReport } }));

import { systemLogService, sanitizeLogContext } from '../server/services/systemLog.service';
import { errorHandler } from '../server/middleware/errorHandler.middleware';
import { listSystemLogs } from '../server/controllers/admin.controller';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.systemLog.create.mockResolvedValue({ id: 'log_1' });
  mocks.prisma.systemLog.findMany.mockResolvedValue([]);
  mocks.prisma.systemLog.count.mockResolvedValue(0);
  mocks.prisma.systemLog.deleteMany.mockResolvedValue({ count: 0 });
  mocks.incidentReport.mockResolvedValue(true);
});

describe('SystemLog service', () => {
  it('redacts credential-like keys and truncates long strings', () => {
    const safe = sanitizeLogContext({
      authorization: 'Bearer secret',
      nested: { apiKey: 'abc', password: 'pw', ok: 'x'.repeat(3000) },
      headers: { cookie: 'sid=1' },
      list: Array.from({ length: 30 }, (_, i) => i),
    }) as any;
    expect(safe.authorization).toBe('[redacted]');
    expect(safe.nested.apiKey).toBe('[redacted]');
    expect(safe.nested.password).toBe('[redacted]');
    expect(safe.nested.ok.length).toBeLessThanOrEqual(2001);
    expect(safe.headers.cookie).toBe('[redacted]');
    expect(safe.list).toHaveLength(25);
  });

  it('persists sanitized entries and never throws when the database write fails', async () => {
    await systemLogService.record({
      source: 'http',
      message: 'Boom',
      path: '/api/x',
      method: 'GET',
      statusCode: 500,
      requestId: 'req123',
      context: { token: 'secret', detail: 'ok' },
    });
    expect(mocks.prisma.systemLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        level: 'error',
        source: 'http',
        message: 'Boom',
        path: '/api/x',
        method: 'GET',
        statusCode: 500,
        requestId: 'req123',
        context: { token: '[redacted]', detail: 'ok' },
      }),
    });

    mocks.prisma.systemLog.create.mockRejectedValueOnce(new Error('db down'));
    await expect(systemLogService.record({ source: 'http', message: 'Boom' })).resolves.toBeUndefined();
  });

  it('filters and clamps list queries', async () => {
    await systemLogService.list({ level: 'error', requestId: 'req1', q: 'timeout', limit: 9999 });
    expect(mocks.prisma.systemLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          level: 'error',
          requestId: 'req1',
          OR: [{ message: { contains: 'timeout', mode: 'insensitive' } }, { path: { contains: 'timeout', mode: 'insensitive' } }],
        },
        take: 200,
        orderBy: { createdAt: 'desc' },
      })
    );
  });
});

describe('errorHandler logging', () => {
  function fakeRes() {
    const res: any = { headersSent: false, header: null as any, body: null as any };
    res.setHeader = vi.fn((k: string, v: string) => { res.header = { k, v }; });
    res.getHeader = vi.fn(() => undefined);
    res.status = vi.fn((code: number) => { res.statusCode = code; return res; });
    res.json = vi.fn((body: any) => { res.body = body; return res; });
    return res;
  }

  it('records 5xx errors with request metadata and alerts admins', async () => {
    const recordSpy = vi.spyOn(systemLogService, 'record').mockResolvedValue(undefined);
    const res = fakeRes();
    errorHandler(new Error('kaboom'), { path: '/api/things', method: 'POST', requestId: 'req9', user: { id: 'u1' } } as any, res, vi.fn());
    expect(res.statusCode).toBe(500);
    expect(res.body.requestId).toBe('req9');
    expect(recordSpy).toHaveBeenCalledWith(expect.objectContaining({
      source: 'http',
      level: 'error',
      message: 'kaboom',
      path: '/api/things',
      method: 'POST',
      statusCode: 500,
      requestId: 'req9',
      userId: 'u1',
    }));
    expect(mocks.incidentReport).toHaveBeenCalled();
    recordSpy.mockRestore();
  });

  it('does not persist 4xx validation errors as system errors', async () => {
    const recordSpy = vi.spyOn(systemLogService, 'record').mockResolvedValue(undefined);
    const res = fakeRes();
    const err: any = new Error('Bad input');
    err.status = 400;
    errorHandler(err, { path: '/api/things', method: 'POST', requestId: 'req10' } as any, res, vi.fn());
    expect(res.statusCode).toBe(400);
    expect(recordSpy).not.toHaveBeenCalled();
    expect(mocks.incidentReport).not.toHaveBeenCalled();
    recordSpy.mockRestore();
  });
});

describe('admin log listing', () => {
  it('passes query filters to the log service', async () => {
    const listSpy = vi.spyOn(systemLogService, 'list').mockResolvedValue({ logs: [{ id: 'log_1' }], total: 1, limit: 25 } as any);
    const json = vi.fn();
    const res: any = { json };
    await listSystemLogs({ query: { level: 'error', q: 'boom', limit: '25' } } as any, res, vi.fn());
    expect(listSpy).toHaveBeenCalledWith({ level: 'error', source: undefined, requestId: undefined, q: 'boom', limit: 25 });
    expect(json).toHaveBeenCalledWith({ logs: [{ id: 'log_1' }], total: 1, limit: 25 });
    listSpy.mockRestore();
  });
});
