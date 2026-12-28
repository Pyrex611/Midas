import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  prisma: { domain: { findFirst: vi.fn() } },
  esp: { send: vi.fn() },
}));

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/config/env', () => ({ env: {} }));
vi.mock('../server/services/esp', () => ({ espRouter: m.esp }));
vi.mock('../server/services/emailTemplate.service', () => ({
  emailTemplateService: { wrapInBrandTemplate: (html: string) => html },
}));

import { AuthEmailHookService } from '../server/services/authEmailHook.service';
import { clerkFallbackEmail } from '../server/middleware/auth.middleware';

const AUTH_ENV_KEYS = [
  'AUTH_EMAIL_DOMAIN',
  'AUTH_EMAIL_FROM_ADDRESS',
  'AUTH_EMAIL_MAILGUN_KEY',
  'MAILGUN_API_KEY',
  'SANDBOX_DOMAIN',
  'SANDBOX_MAILGUN_KEY',
  'SANDBOX_REGION',
  'EMAIL_FROM',
];

describe('auth delivery safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of AUTH_ENV_KEYS) delete process.env[key];
    m.esp.send.mockResolvedValue({ success: true, messageId: 'm1' });
  });

  it('never sends auth OTPs from a customer-owned domain', async () => {
    m.prisma.domain.findFirst.mockResolvedValue(null);
    const hook = new AuthEmailHookService();

    await expect(hook.sendPlatformEmail('user@example.com', 'Hello', 'Body')).rejects.toThrow(/No transactional domain/);

    expect(m.prisma.domain.findFirst).toHaveBeenCalledTimes(1);
    expect(m.prisma.domain.findFirst.mock.calls[0][0].where).toMatchObject({ user: { isAdmin: true } });
    expect(m.esp.send).not.toHaveBeenCalled();
  });

  it('uses the admin-owned transactional domain when one is configured', async () => {
    m.prisma.domain.findFirst.mockResolvedValue({
      id: 'd1',
      domainName: 'mail.midas.example',
      status: 'active',
      senders: [{ id: 's1', localPart: 'auth', status: 'active' }],
    });
    const hook = new AuthEmailHookService();
    await hook.sendPlatformEmail('user@example.com', 'Hello', 'Body');

    expect(m.prisma.domain.findFirst).toHaveBeenCalledTimes(1);
    expect(m.esp.send).toHaveBeenCalledWith(expect.objectContaining({
      fromEmail: 'auth@mail.midas.example',
      disableTracking: true,
    }));
  });

  it('keeps Clerk fallback identities unique instead of truncating the id', () => {
    const a = clerkFallbackEmail('user_aaaaaaaa1111');
    const b = clerkFallbackEmail('user_aaaaaaaa2222');
    expect(a).not.toBe(b);
    expect(a).toContain('user_aaaaaaaa1111');
  });
});
