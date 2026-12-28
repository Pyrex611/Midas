import prisma from './prisma';
import { logger } from '../config/logger';

export async function claimWebhookEvent(provider: string, eventId: string): Promise<boolean> {
  try {
    await prisma.processedWebhookEvent.create({ data: { provider, eventId } });
    return true;
  } catch (err: any) {
    if (err?.code === 'P2002') return false;
    throw err;
  }
}

export async function releaseWebhookEvent(provider: string, eventId: string): Promise<void> {
  try {
    await prisma.processedWebhookEvent.deleteMany({ where: { provider, eventId } });
  } catch (err: any) {
    logger.warn({ err: err?.message, provider }, 'Failed to release webhook event claim');
  }
}
