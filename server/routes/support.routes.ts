import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.middleware';
import { aiService } from '../services/ai.service';
import { notificationService } from '../services/notification.service';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';

const router = Router();

const SYSTEM = `You are MIDAS Support, a concise, friendly assistant inside the MIDAS email platform.
MIDAS has: Campaigns (cold outreach sequences with AI drafts), Town Crier (newsletters and signup forms), Unified Inbox, Leads, Sending Domains and mailboxes, Knowledge Bases, a GitHub integration that opens pull requests, and an AI chat on the home page.
Answer only questions about using MIDAS, in 1 to 4 short sentences. If you are not sure, or the user reports a bug, billing problem or anything you cannot fix, say so plainly and tell them to press "Send to the team". Never invent features, prices or settings.`;

const sent = new Map<string, number[]>();
function withinLimit(userId: string, max = 20, windowMs = 3_600_000) {
  const now = Date.now();
  const recent = (sent.get(userId) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  sent.set(userId, recent);
  return true;
}

router.post('/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  const message = String(req.body?.message || '').trim().slice(0, 1000);
  if (!message) return res.status(400).json({ error: 'Please type a message.' });
  if (!withinLimit(req.user!.id)) return res.status(429).json({ error: 'You have reached the hourly chat limit. Use "Send to the team" and we will reply by email.' });
  const history = (Array.isArray(req.body?.history) ? req.body.history : []).slice(-6)
    .map((m: any) => `${m.role === 'user' ? 'User' : 'Support'}: ${String(m.text || '').slice(0, 600)}`).join('\n');
  try {
    const reply = await aiService.completeValidated(`${history}\nUser: ${message}\nSupport:`, SYSTEM, req.user!.id, (r) => r.trim().length > 2);
    res.json({ reply: (reply || 'I could not answer that just now. Please press "Send to the team" and we will help.').trim() });
  } catch (err: any) {
    logger.error({ err: err.message }, '[SUPPORT] chat failed');
    res.status(502).json({ error: 'Support chat is unavailable. Please use "Send to the team".' });
  }
});

router.post('/ticket', requireAuth, async (req: AuthRequest, res: Response) => {
  const message = String(req.body?.message || '').trim().slice(0, 4000);
  const page = String(req.body?.page || '').slice(0, 300);
  if (message.length < 5) return res.status(400).json({ error: 'Please describe the problem in a sentence or two.' });
  if (!withinLimit(`t:${req.user!.id}`, 5)) return res.status(429).json({ error: 'You have sent several requests already. We will reply by email soon.' });
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true, name: true } });
  await notificationService.notifyAdminsOfSupport(user?.email || req.user!.email, user?.name, message, page);
  res.status(201).json({ success: true });
});

export default router;
