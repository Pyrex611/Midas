import { describe, it, expect, vi } from 'vitest';
import { errorEnvelope } from '../server/middleware/errorEnvelope.middleware';

function harness(path = '/api/campaigns', requestId = 'req_test_1234') {
  const req: any = { path, requestId };
  const res: any = { statusCode: 200 };
  res.status = (code: number) => { res.statusCode = code; return res; };
  res.json = (body: any) => { res.body = body; return res; };
  const originalJson = res.json;
  const next = vi.fn();
  errorEnvelope(req, res, next);
  return { req, res, next, originalJson };
}

describe('Error response envelope (F9)', () => {
  it('normalizes every REST error to { error: string, requestId }', () => {
    const h = harness();
    h.res.status(422).json({ error: { code: 'E_BAD', message: 'Invalid email' }, details: ['x'] });
    expect(h.res.body).toEqual({ error: 'Invalid email', requestId: 'req_test_1234', details: ['x'] });
  });

  it('fills an error string for legacy error-bearing bodies and preserves extra fields', () => {
    const h = harness();
    h.res.status(404).json({ error: 'Campaign not found', code: 'NOT_FOUND' });
    expect(h.res.body).toEqual({ error: 'Campaign not found', requestId: 'req_test_1234', code: 'NOT_FOUND' });

    const h2 = harness();
    h2.res.status(400).json({ message: 'Missing repo' });
    expect(h2.res.body).toEqual({ message: 'Missing repo', error: 'Missing repo', requestId: 'req_test_1234' });

    const h3 = harness();
    h3.res.status(503).json({});
    expect(h3.res.body).toEqual({ error: 'Request failed', requestId: 'req_test_1234' });
  });

  it('leaves successful responses and JSON-RPC bodies untouched', () => {
    const h = harness();
    h.res.status(200).json({ ok: true });
    expect(h.res.body).toEqual({ ok: true });

    const rpc = harness('/mcp');
    rpc.res.status(200).json({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' }, id: 1 });
    expect(rpc.res.body).toEqual({ jsonrpc: '2.0', error: { code: -32601, message: 'Method not found' }, id: 1 });
  });

  it('does not overwrite webhook handler responses', () => {
    const h = harness('/api/webhooks/resend');
    expect(h.next).toHaveBeenCalled();
    h.res.status(400).json({ plain: 'provider payload' });
    expect(h.res.body).toEqual({ plain: 'provider payload' });
  });
});
