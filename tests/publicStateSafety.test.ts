import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: {
    blocklist: { findMany: vi.fn() },
    newsletterRecipient: { findUnique: vi.fn(), upsert: vi.fn() },
    lead: { findUnique: vi.fn(), update: vi.fn() },
    pendingEmail: { deleteMany: vi.fn() },
  },
}));
vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));

import { seoRendererService } from '../server/services/seoRenderer.service';
import { unsubscribeOneClick, unsubscribePage } from '../server/controllers/unsubscribe.controller';
import { mcpService } from '../server/services/mcp.service';

function mockRes() {
  const res: any = { statusCode: 200, headers: {} as Record<string, string>, body: '' };
  res.setHeader = vi.fn((k: string, v: string) => { res.headers[k] = v; });
  res.status = vi.fn((c: number) => { res.statusCode = c; return res; });
  res.send = vi.fn((b: any) => { res.body = String(b); return res; });
  return res;
}

describe('public state changes require an explicit action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.prisma.blocklist.findMany.mockResolvedValue([]);
    m.prisma.lead.update.mockResolvedValue({});
    m.prisma.pendingEmail.deleteMany.mockResolvedValue({ count: 0 });
  });

  it('escapes script breakouts inside JSON-LD', () => {
    const html = seoRendererService.renderIssuePermalinkHtml({
      baseUrl: 'https://midas.example.test',
      archivePath: '/g/weekly',
      issuePath: '/g/weekly/i/one',
      brandName: 'Weekly',
      gong: { name: 'Weekly', slug: 'weekly', accentColor: '#4A2559', publishableKey: 'midas_pk_x' },
      broadcast: {
        subject: '</script><script>alert(1)</script>',
        body: 'Hello',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    });
    expect(html).not.toContain('</script><script>alert(1)</script>');
    expect(html).toContain('\\u003c/script');
  });

  it('shows a confirmation page on GET and unsubscribes only on POST', async () => {
    m.prisma.lead.findUnique.mockResolvedValue({ id: 'l1', email: 'lead@example.com', status: 'ACTIVE', unsubscribeToken: 'tok' });

    const getRes = mockRes();
    await unsubscribePage({ params: { token: 'tok' }, headers: {} } as any, getRes);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body).toContain('<form method="POST">');
    expect(m.prisma.lead.update).not.toHaveBeenCalled();

    const postRes = mockRes();
    await unsubscribeOneClick({ params: { token: 'tok' }, headers: { accept: 'text/html' } } as any, postRes);
    expect(postRes.statusCode).toBe(200);
    expect(m.prisma.lead.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { status: 'UNSUBSCRIBED', outreachStatus: 'UNSUBSCRIBED' },
    });
    expect(postRes.body).toContain("You've been unsubscribed");
  });

  it('refuses to resubscribe an unsubscribed contact through MCP', async () => {
    m.prisma.newsletterRecipient.findUnique.mockResolvedValue({ id: 'r1', status: 'UNSUBSCRIBED' });

    const res = await mcpService.callTool(
      'midas_subscribe_contact',
      { email: 'ada@example.com' },
      { userId: 'u1', userEmail: 'owner@example.com', scopes: ['town_crier:write'], baseUrl: 'https://midas.pyrexxai.com' }
    );

    expect(res.isError).toBe(true);
    expect(res.content?.[0]?.text).toContain('unsubscribed');
    expect(m.prisma.newsletterRecipient.upsert).not.toHaveBeenCalled();
  });
});
