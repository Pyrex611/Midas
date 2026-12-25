import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

const m = vi.hoisted(() => {
  const transport = { verify: vi.fn(), sendMail: vi.fn() };
  const imapClient = { connect: vi.fn(), logout: vi.fn() };
  const imapConstructed: any[] = [];
  function ImapFlowMock(this: any, opts: any) {
    imapConstructed.push(opts);
    return imapClient;
  }
  return {
    transport,
    imapClient,
    imapConstructed,
    ImapFlowMock,
    prisma: {
      campaign: { count: vi.fn() },
      lead: { count: vi.fn() },
      knowledgeBase: { count: vi.fn() },
      outboundEmail: { count: vi.fn() },
      domain: {
        findMany: vi.fn(),
        count: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      userSettings: { findUnique: vi.fn(), upsert: vi.fn() },
      sender: { findUnique: vi.fn(), update: vi.fn() },
    },
    nodemailer: { createTransport: vi.fn() },
    imapflow: { ImapFlow: ImapFlowMock },
    planGuard: { assertDomainCapacity: vi.fn() },
    senderService: { createSender: vi.fn() },
    track: { trackFirstEvent: vi.fn(), trackEvent: vi.fn() },
    logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
  };
});

vi.mock('../server/lib/prisma', () => ({ default: m.prisma }));
vi.mock('../server/lib/track', () => m.track);
vi.mock('../server/services/billing/planGuard.service', () => ({ planGuardService: m.planGuard }));
vi.mock('../server/services/sender.service', () => ({ senderService: m.senderService }));
vi.mock('../server/config/logger', () => ({ logger: m.logger }));
vi.mock('nodemailer', () => ({ default: m.nodemailer, ...m.nodemailer }));
vi.mock('imapflow', () => ({ default: m.imapflow, ImapFlow: m.ImapFlowMock }));

import { getFirstEmailChecklist, dismissFirstEmailChecklist } from '../server/controllers/onboarding.controller';
import { explainMailError, mailboxService } from '../server/services/mailbox.service';

const res = () => {
  const r: any = { statusCode: 200 };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: any) => { r.body = b; return r; };
  return r;
};
const req = (body: any = {}) => ({ body, params: {}, user: { id: 'u1', email: 'u@x.io' } }) as any;

beforeAll(() => {
  process.env.ENCRYPTION_KEY = 'a'.repeat(64);
});

beforeEach(() => {
  vi.clearAllMocks();
  m.transport.verify.mockResolvedValue(true);
  m.transport.sendMail.mockResolvedValue({ messageId: '<test@midas>' });
  m.nodemailer.createTransport.mockReturnValue(m.transport);
  m.imapClient.connect.mockResolvedValue(true);
  m.imapClient.logout.mockResolvedValue(true);
  m.imapConstructed.length = 0;
  m.planGuard.assertDomainCapacity.mockResolvedValue(undefined);
  m.track.trackFirstEvent.mockResolvedValue(undefined);
  m.prisma.sender.findUnique.mockResolvedValue(null);
  m.senderService.createSender.mockResolvedValue({ id: 's1', localPart: 'u', status: 'active' });
});

describe('first-email checklist (A1)', () => {
  it('derives every step from real workspace data', async () => {
    m.prisma.campaign.count.mockResolvedValue(1);
    m.prisma.lead.count.mockResolvedValue(0);
    m.prisma.knowledgeBase.count.mockResolvedValue(1);
    m.prisma.domain.findMany.mockResolvedValue([
      { id: 'd1', smtpConfigEncrypted: null, imapConfigEncrypted: null, status: 'active', sendTestPassedAt: null },
    ]);
    m.prisma.domain.count.mockResolvedValue(0);
    m.prisma.outboundEmail.count.mockResolvedValue(0);
    m.prisma.userSettings.findUnique.mockResolvedValue(null);

    const r = res();
    await getFirstEmailChecklist(req(), r, vi.fn() as any);

    expect(r.statusCode).toBe(200);
    const steps = Object.fromEntries(r.body.steps.map((s: any) => [s.id, s.done]));
    expect(steps).toEqual({ campaign: true, leads: false, knowledge: true, mailbox: true, test: false });
    expect(r.body.completed).toBe(3);
    expect(r.body.total).toBe(5);
    expect(r.body.progressPercent).toBe(60);
    expect(r.body.nextStep).toBe('leads');
    expect(r.body.allDone).toBe(false);
  });

  it('marks the test step done after a live send and reports allDone', async () => {
    m.prisma.campaign.count.mockResolvedValue(2);
    m.prisma.lead.count.mockResolvedValue(50);
    m.prisma.knowledgeBase.count.mockResolvedValue(1);
    m.prisma.domain.findMany.mockResolvedValue([
      { id: 'd1', smtpConfigEncrypted: 'v1:x', imapConfigEncrypted: 'v1:y', status: 'active', sendTestPassedAt: new Date() },
    ]);
    m.prisma.domain.count.mockResolvedValue(1);
    m.prisma.outboundEmail.count.mockResolvedValue(0);
    m.prisma.userSettings.findUnique.mockResolvedValue({ firstEmailChecklistDismissedAt: null, onboardingCompletedAt: null });

    const r = res();
    await getFirstEmailChecklist(req(), r, vi.fn() as any);
    expect(r.body.completed).toBe(5);
    expect(r.body.progressPercent).toBe(100);
    expect(r.body.allDone).toBe(true);
    expect(r.body.nextStep).toBeNull();
  });

  it('persists checklist dismissal', async () => {
    const dismissedAt = new Date('2026-12-26T10:00:00.000Z');
    m.prisma.userSettings.upsert.mockResolvedValue({ firstEmailChecklistDismissedAt: dismissedAt });
    const r = res();
    await dismissFirstEmailChecklist(req(), r, vi.fn() as any);
    expect(r.body.success).toBe(true);
    expect(new Date(r.body.dismissedAt).toISOString()).toBe(dismissedAt.toISOString());
    expect(m.prisma.userSettings.upsert.mock.calls[0][0].update.firstEmailChecklistDismissedAt).toBeInstanceOf(Date);
  });
});

describe('mailbox wizard service (A2)', () => {
  it('explains login failures in plain words, including Gmail app passwords', () => {
    const msg = explainMailError({ code: 'EAUTH', message: 'Invalid login: 535' }, 'smtp');
    expect(msg).toContain('outgoing mail (SMTP)');
    expect(msg).toContain('2-Step Verification');
    expect(msg).toContain('App Password');
    expect(msg).not.toContain('EAUTH');
  });

  it('explains network and TLS failures in plain words', () => {
    expect(explainMailError({ code: 'ETIMEDOUT' }, 'imap')).toContain('could not reach your mail server');
    expect(explainMailError({ message: 'self signed certificate' }, 'send')).toContain('secure connection');
  });

  it('rejects missing details before contacting any mail server', async () => {
    await expect(mailboxService.connectMailbox('u1', { email: 'not-an-email', mode: 'gmail' })).rejects.toThrow(/full mailbox email/);
    await expect(mailboxService.connectMailbox('u1', { email: 'me@gmail.com', mode: 'gmail' })).rejects.toThrow(/App Password is required/);
    await expect(mailboxService.connectMailbox('u1', { email: 'me@company.com', mode: 'custom', smtp: { host: 'smtp.x.com', user: 'me', pass: 'pw' } })).rejects.toThrow(/Incoming mail/);
    expect(m.nodemailer.createTransport).not.toHaveBeenCalled();
  });

  it('connects a Gmail mailbox, encrypts credentials, sends a test and returns a plain summary', async () => {
    m.prisma.domain.findUnique.mockResolvedValue(null);
    m.prisma.domain.create.mockImplementation(async ({ data }: any) => ({ id: 'd1', ...data, status: 'active' }));

    const result = await mailboxService.connectMailbox('u1', {
      email: 'Founder@Gmail.com',
      mode: 'gmail',
      appPassword: 'abcd efgh ijkl mnop',
      displayName: 'Founder',
    });

    expect(result.success).toBe(true);
    expect(result.testRecipientEmail).toBe('founder@gmail.com');
    expect(result.message).toContain('founder@gmail.com');
    expect(m.nodemailer.createTransport.mock.calls[0][0]).toMatchObject({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      auth: { user: 'founder@gmail.com', pass: 'abcdefghijklmnop' },
    });
    expect(m.transport.verify).toHaveBeenCalled();
    expect(m.transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: 'founder@gmail.com', to: 'founder@gmail.com' }));
    expect(m.imapConstructed[0]).toEqual(expect.objectContaining({ host: 'imap.gmail.com', port: 993, secure: true }));
    expect(m.imapClient.connect).toHaveBeenCalled();
    expect(m.planGuard.assertDomainCapacity).toHaveBeenCalledWith('u1');

    const created = m.prisma.domain.create.mock.calls[0][0].data;
    expect(created.espProvider).toBe('smtp');
    expect(created.status).toBe('active');
    expect(created.sendTestPassedAt).toBeInstanceOf(Date);
    expect(created.smtpConfigEncrypted).toMatch(/^v1:/);
    expect(created.smtpConfigEncrypted).not.toContain('abcdefghijklmnop');
    expect(created.imapConfigEncrypted).not.toContain('abcdefghijklmnop');
    expect(result.domain.smtpConfigEncrypted).toBeUndefined();
    expect(result.domain.imapConfigEncrypted).toBeUndefined();

    expect(m.senderService.createSender).toHaveBeenCalledWith('u1', 'd1', 'founder', 'Founder');
    expect(m.track.trackFirstEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', event: 'mailbox_connected', source: 'gmail_wizard' }));
  });

  it('connects a Google Workspace mailbox through Gmail servers with an App Password', async () => {
    m.prisma.domain.findUnique.mockResolvedValue(null);
    m.prisma.domain.create.mockImplementation(async ({ data }: any) => ({ id: 'd3', ...data }));

    const result = await mailboxService.connectMailbox('u1', {
      email: 'Founder@Company.com',
      mode: 'gmail',
      appPassword: 'abcd efgh ijkl mnop',
    });

    expect(result.success).toBe(true);
    expect(m.nodemailer.createTransport.mock.calls[0][0]).toMatchObject({
      host: 'smtp.gmail.com',
      port: 587,
      auth: { user: 'founder@company.com', pass: 'abcdefghijklmnop' },
    });
    expect(m.imapConstructed[0]).toEqual(expect.objectContaining({ host: 'imap.gmail.com', port: 993, secure: true }));
    expect(m.transport.sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'founder@company.com' }));
  });

  it('connects a custom SMTP + IMAP mailbox and uses the test recipient', async () => {
    m.prisma.domain.findUnique.mockResolvedValue(null);
    m.prisma.domain.create.mockImplementation(async ({ data }: any) => ({ id: 'd2', ...data }));

    const result = await mailboxService.connectMailbox('u1', {
      email: 'hello@acme.test',
      mode: 'custom',
      testRecipientEmail: 'check@acme.test',
      smtp: { host: 'smtp.acme.test', port: 465, secure: true, user: 'hello@acme.test', pass: 'smtp-secret' },
      imap: { host: 'imap.acme.test', port: 993, secure: true, user: 'hello@acme.test', pass: 'imap-secret' },
    });

    expect(result.testRecipientEmail).toBe('check@acme.test');
    expect(m.transport.sendMail.mock.calls[0][0].to).toBe('check@acme.test');
    expect(m.imapConstructed[0]).toEqual(expect.objectContaining({ host: 'imap.acme.test', port: 993 }));
    expect(m.track.trackFirstEvent).toHaveBeenCalledWith(expect.objectContaining({ source: 'smtp_wizard' }));
  });

  it('surfaces a plain error when the mail server rejects the login', async () => {
    m.transport.verify.mockRejectedValue({ code: 'EAUTH', message: 'Invalid login: 535' });
    await expect(mailboxService.connectMailbox('u1', { email: 'me@gmail.com', mode: 'gmail', appPassword: 'bad' }))
      .rejects.toThrow(/App Password/);
    expect(m.prisma.domain.create).not.toHaveBeenCalled();
    expect(m.track.trackFirstEvent).not.toHaveBeenCalled();
  });
});
