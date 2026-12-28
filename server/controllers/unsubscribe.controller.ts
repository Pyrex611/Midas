import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { logger } from '../config/logger';

function escHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function doUnsubscribe(token: string) {
  const lead = await prisma.lead.findUnique({ where: { unsubscribeToken: token } });
  if (!lead) return null;

  if (lead.status !== 'UNSUBSCRIBED') {
    await prisma.lead.update({
      where: { id: lead.id },
      data: { status: 'UNSUBSCRIBED', outreachStatus: 'UNSUBSCRIBED' },
    });
    await prisma.pendingEmail.deleteMany({ where: { leadId: lead.id } });
    logger.info({ leadId: lead.id }, 'Lead unsubscribed via one-click link');
  }
  return lead;
}

export const unsubscribeOneClick = async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    const lead = await doUnsubscribe(token);
    if (!lead) return res.status(404).send('Not found');
    if ((req.headers.accept || '').includes('text/html')) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(`
        <html><body style="font-family: sans-serif; max-width: 480px; margin: 80px auto; text-align: center;">
          <h2>You've been unsubscribed</h2>
          <p>${escHtml(lead.email)} will not receive any further emails from this sender.</p>
        </body></html>
      `);
    }
    res.status(200).send('OK');
  } catch (error) {
    logger.error({ error }, 'One-click unsubscribe failed');
    res.status(500).send('Error');
  }
};

export const unsubscribePage = async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    // GET only renders: link scanners and prefetchers must never unsubscribe anyone.
    const lead = await prisma.lead.findUnique({ where: { unsubscribeToken: token } });

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!lead) {
      return res.status(404).send(`
        <html><body style="font-family: sans-serif; max-width: 480px; margin: 80px auto; text-align: center;">
          <h2>Link not found</h2>
          <p>This unsubscribe link is invalid or has expired.</p>
        </body></html>
      `);
    }

    if (lead.status === 'UNSUBSCRIBED') {
      return res.send(`
        <html><body style="font-family: sans-serif; max-width: 480px; margin: 80px auto; text-align: center;">
          <h2>You've been unsubscribed</h2>
          <p>${escHtml(lead.email)} will not receive any further emails from this sender.</p>
        </body></html>
      `);
    }

    res.send(`
      <html><body style="font-family: sans-serif; max-width: 480px; margin: 80px auto; text-align: center;">
        <h2>Unsubscribe from these emails?</h2>
        <p>${escHtml(lead.email)} will not receive any further emails from this sender.</p>
        <form method="POST"><button type="submit" style="padding: 12px 22px; border: 0; border-radius: 10px; background: #4A2559; color: #fff; font-weight: 700; cursor: pointer;">Unsubscribe</button></form>
      </body></html>
    `);
  } catch (error) {
    logger.error({ error }, 'Unsubscribe page failed');
    res.status(500).send('Something went wrong. Please try again later.');
  }
};