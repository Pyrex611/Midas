import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';

interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

export const getFirstEmailChecklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
  const userId = req.user!.id;

  const [campaignCount, leadCount, knowledgeBasesWithResources, domains, testPassedDomains, sentEmails, settings] = await Promise.all([
    prisma.campaign.count({ where: { userId } }),
    prisma.lead.count({ where: { userId } }),
    prisma.knowledgeBase.count({ where: { userId, resources: { some: {} } } }),
    prisma.domain.findMany({
      where: { userId },
      select: { id: true, smtpConfigEncrypted: true, imapConfigEncrypted: true, status: true, sendTestPassedAt: true },
      take: 20,
    }),
    prisma.domain.count({ where: { userId, sendTestPassedAt: { not: null } } }),
    prisma.outboundEmail.count({ where: { userId, isIncoming: false, status: 'SENT' } }),
    prisma.userSettings.findUnique({
      where: { userId },
      select: { firstEmailChecklistDismissedAt: true, onboardingCompletedAt: true },
    }),
  ]);

  const hasMailbox = domains.some(
    (d) => Boolean(d.smtpConfigEncrypted || d.imapConfigEncrypted) || d.status === 'active' || Boolean(d.sendTestPassedAt)
  );
  const hasSentTestOrEmail = testPassedDomains > 0 || sentEmails > 0;

  const steps: ChecklistItem[] = [
    {
      id: 'campaign',
      title: 'Create your first campaign',
      description: 'Name the outreach you want to send so leads and drafts have a home.',
      href: '/campaigns',
      done: campaignCount > 0,
    },
    {
      id: 'leads',
      title: 'Add leads',
      description: 'Paste a list or upload a CSV or spreadsheet. MIDAS cleans names and removes duplicates.',
      href: '/leads',
      done: leadCount > 0,
    },
    {
      id: 'knowledge',
      title: 'Share your knowledge base',
      description: 'Add your website, a short description or a file so drafts use real details about your business.',
      href: '/profile?tab=knowledge',
      done: knowledgeBasesWithResources > 0,
    },
    {
      id: 'mailbox',
      title: 'Connect a mailbox',
      description: 'Connect Gmail with an app password or any SMTP/IMAP mailbox to send and receive replies.',
      href: '/domains',
      done: hasMailbox,
    },
    {
      id: 'test',
      title: 'Send a test email',
      description: 'Send a test to your own inbox so you know delivery works before contacting prospects.',
      href: '/domains',
      done: hasSentTestOrEmail,
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done)?.id || null;

  res.json({
    steps,
    completed,
    total: steps.length,
    progressPercent: Math.round((completed / steps.length) * 100),
    allDone: completed === steps.length,
    nextStep,
    dismissedAt: settings?.firstEmailChecklistDismissedAt || null,
    onboardingCompletedAt: settings?.onboardingCompletedAt || null,
  });
  } catch (error) { next(error); }
};

export const dismissFirstEmailChecklist = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
  const userId = req.user!.id;
  const updated = await prisma.userSettings.upsert({
    where: { userId },
    update: { firstEmailChecklistDismissedAt: new Date() },
    create: { userId, firstEmailChecklistDismissedAt: new Date() },
    select: { firstEmailChecklistDismissedAt: true },
  });
  res.json({ success: true, dismissedAt: updated.firstEmailChecklistDismissedAt });
  } catch (error) { next(error); }
};
