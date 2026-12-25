import { Router } from 'express';
import { z } from 'zod';
import { domainService } from '../services/domain.service';
import { senderService } from '../services/sender.service';
import { dnsService } from '../services/dns.service';
import { dnsProvisioningService } from '../services/dnsProvisioning.service';
import { snapshotService } from '../services/snapshot.service';
import { mailboxService, ConnectMailboxInput } from '../services/mailbox.service';
import prisma from '../lib/prisma';
import { encrypt } from '../lib/encryption';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';

const router = Router();

const ConnectMailgunSchema = z.object({
  domainName: z.string().trim().min(3).max(255),
  mailgunApiKey: z.string().trim().min(8),
  mailgunWebhookKey: z.string().trim().optional().nullable(),
  region: z.enum(['us', 'eu']).optional().nullable(),
  testRecipientEmail: z.string().email().optional(),
});

const ProvisionDnsSchema = z.object({
  trackingDomain: z.string().trim().min(3).max(255).optional(),
  dkimSelector: z.string().trim().regex(/^[a-z0-9_-]{1,63}$/i).optional(),
  customRecords: z
    .array(
      z.object({
        type: z.enum(['TXT', 'CNAME', 'MX']),
        name: z.string().trim().min(1).max(255),
        value: z.string().trim().min(1).max(4096),
        priority: z.number().int().min(0).max(65535).optional(),
        purpose: z.enum(['SPF', 'DKIM', 'DMARC', 'MX', 'TRACKING', 'CUSTOM']).optional(),
      })
    )
    .max(30)
    .optional(),
  provider: z.enum(['auto', 'cloudflare', 'vercel', 'manual']).optional(),
  attachHostname: z.boolean().optional(),
  createEspDomain: z.boolean().optional(),
});

const VerifyDomainSchema = z.object({
  dkimSelector: z.string().trim().regex(/^[a-z0-9_-]{1,63}$/i).optional(),
});

const ConnectMailboxSchema = z.object({
  email: z.string().trim().email(),
  mode: z.enum(['gmail', 'custom']),
  appPassword: z.string().optional(),
  smtp: z.object({
    host: z.string().trim().optional(),
    port: z.number().int().min(1).max(65535).optional(),
    secure: z.boolean().optional(),
    user: z.string().trim().optional(),
    pass: z.string().optional(),
  }).optional(),
  imap: z.object({
    host: z.string().trim().optional(),
    port: z.number().int().min(1).max(65535).optional(),
    secure: z.boolean().optional(),
    user: z.string().trim().optional(),
    pass: z.string().optional(),
  }).optional(),
  testRecipientEmail: z.string().trim().email().optional(),
  displayName: z.string().trim().max(150).optional(),
});

const ConnectEspSchema = z.object({
  domainName: z.string().trim().min(3).max(255),
  espProvider: z.enum(['resend', 'smtp']),
  apiKey: z.string().optional(),
  smtpConfig: z
    .object({
      host: z.string().trim().min(1),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean(),
      user: z.string().trim().min(1),
      pass: z.string().min(1),
    })
    .optional(),
});

router.get('/', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const domains = await domainService.getDomains(req.user.id);
    res.json(domains);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', requireScopeIfApiKey('domains:write'), idempotencyGuard(), async (req: any, res) => {
  try {
    const parsed = ConnectMailgunSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid domain payload' });
    }
    const { domainName, mailgunApiKey, mailgunWebhookKey, region, testRecipientEmail } = parsed.data;
    const domain = await domainService.connectWithKey(
      req.user.id,
      domainName,
      mailgunApiKey,
      region || null,
      testRecipientEmail || req.user.email,
      mailgunWebhookKey
    );
    res.status(201).json(domain);
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'This domain is already registered in MIDAS.' });
    }
    res.status(400).json({ error: error.message });
  }
});

router.patch('/:id/imap-config', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { host, port, secure, user, pass } = req.body || {};
    const dom = await prisma.domain.findFirst({ where: { id: req.params.id, userId: req.user.id } });
    if (!dom) return res.status(404).json({ error: 'Domain not found' });

    if (!host || !user || !pass) {
      await prisma.domain.update({ where: { id: dom.id }, data: { imapConfigEncrypted: null } });
      return res.json({ success: true, imapConfigured: false });
    }

    await prisma.domain.update({
      where: { id: dom.id },
      data: {
        imapConfigEncrypted: encrypt(JSON.stringify({
          host: String(host).trim(),
          port: Number(port) || 993,
          secure: secure !== false,
          user: String(user).trim(),
          pass: String(pass),
        })),
      },
    });
    res.json({ success: true, imapConfigured: true });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.patch('/:id/resend-webhook', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const secret = req.body?.resendWebhookSecret;
    res.json(await domainService.updateResendWebhookSecret(req.user.id, req.params.id, typeof secret === 'string' ? secret : null));
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.patch('/:id/webhook-key', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const webhookSigningKey = req.body?.mailgunWebhookKey;
    const updated = await domainService.updateMailgunWebhookKey(
      req.user.id,
      req.params.id,
      typeof webhookSigningKey === 'string' ? webhookSigningKey : null
    );
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/mailbox', requireScopeIfApiKey('domains:write'), idempotencyGuard(), async (req: any, res) => {
  try {
    const parsed = ConnectMailboxSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid mailbox details' });
    }
    const result = await mailboxService.connectMailbox(req.user.id, parsed.data as ConnectMailboxInput);
    res.status(201).json(result);
  } catch (error: any) {
    res.status(error?.code === 'P2002' ? 409 : 400).json({ error: error.message || 'Mailbox could not be connected' });
  }
});

router.post('/esp', requireScopeIfApiKey('domains:write'), idempotencyGuard(), async (req: any, res) => {
  try {
    const parsed = ConnectEspSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ESP domain payload' });
    }
    const domain = await domainService.connectEspDomain(req.user.id, {
      domainName: parsed.data.domainName,
      espProvider: parsed.data.espProvider,
      apiKey: parsed.data.apiKey,
      smtpConfig: parsed.data.smtpConfig as any,
    });
    res.status(201).json(domain);
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'This domain is already registered in MIDAS.' });
    }
    res.status(400).json({ error: error.message });
  }
});

router.post('/:id/send-test', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { testRecipientEmail } = req.body;
    const domain = await domainService.runSendTest(req.user.id, req.params.id, testRecipientEmail || req.user.email);
    res.json(domain);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/:id/receiving-test/reset', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const domain = await domainService.resetReceivingTest(req.user.id, req.params.id);
    res.json(domain);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/:id/receiving-test', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const result = await domainService.checkReceivingTest(req.user.id, req.params.id);
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/:id/dns-inspect', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const report = await dnsService.inspectDomainDns(
      req.user.id,
      req.params.id,
      req.query.dkimSelector as string | undefined
    );
    res.json(report);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/:id/dns/provision', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const parsed = ProvisionDnsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid DNS provisioning payload' });
    }
    const result = await dnsProvisioningService.provisionDomain(req.user.id, req.params.id, parsed.data);
    res.json(result);
  } catch (error: any) {
    res.status(error?.message === 'Domain not found' ? 404 : 400).json({ error: error.message });
  }
});

router.post('/:id/verify', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const parsed = VerifyDomainSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification payload' });
    }
    const result = await dnsProvisioningService.verifyDomain(req.user.id, req.params.id, parsed.data);
    res.json(result);
  } catch (error: any) {
    res.status(error?.message === 'Domain not found' ? 404 : 400).json({ error: error.message });
  }
});

router.post('/:id/tracking-domain', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { trackingDomain } = req.body;
    if (!trackingDomain || typeof trackingDomain !== 'string') {
      return res.status(400).json({ error: 'trackingDomain string is required' });
    }
    const result = await dnsService.configureTrackingDomain(req.user.id, req.params.id, trackingDomain);
    res.json(result);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/:id/snapshots', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const days = parseInt((req.query.days as string) || '30', 10);
    const snapshots = await snapshotService.getDomainSnapshots(req.user.id, req.params.id, days);
    res.json(snapshots);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/:id/dmarc-bimi', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const domains = await domainService.getDomains(req.user.id);
    const domain = domains.find((d: any) => d.id === req.params.id);
    if (!domain) return res.status(404).json({ error: 'Domain not found' });

    const report = await domainService.checkDmarcPolicy(domain.domainName);
    res.json(report);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/:id/bimi', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { bimiEnabled, bimiSvgUrl, bimiVmcUrl } = req.body;
    const updated = await domainService.updateBimiSettings(req.user.id, req.params.id, {
      bimiEnabled: Boolean(bimiEnabled),
      bimiSvgUrl,
      bimiVmcUrl,
    });
    res.json(updated);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.delete('/:id', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    await domainService.deleteDomain(req.user.id, req.params.id);
    res.json({ success: true });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.get('/senders/all', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const senders = await senderService.listAllSendersForUser(req.user.id);
    res.json(senders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/:id/senders', requireScopeIfApiKey('domains:read'), async (req: any, res) => {
  try {
    const senders = await senderService.listSendersForDomain(req.user.id, req.params.id);
    res.json(senders);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/:id/senders', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { localPart, displayName, dailyLimit } = req.body;
    if (!localPart || typeof localPart !== 'string') return res.status(400).json({ error: 'localPart is required' });
    const sender = await senderService.createSender(req.user.id, req.params.id, localPart, displayName, dailyLimit);
    res.status(201).json(sender);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.patch('/senders/:senderId', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    const { displayName, dailyLimit, status } = req.body;
    const sender = await senderService.updateSender(req.user.id, req.params.senderId, { displayName, dailyLimit, status });
    res.json(sender);
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

router.delete('/senders/:senderId', requireScopeIfApiKey('domains:write'), async (req: any, res) => {
  try {
    await senderService.deleteSender(req.user.id, req.params.senderId);
    res.json({ success: true });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

export default router;