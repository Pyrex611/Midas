import prisma from './prisma';
import { senderService } from '../services/sender.service';

/** Picks the dedicated gong/newsletter sender when active, otherwise the first under-cap cooled-down sender. */
export async function selectNewsletterSender(
  userId: string,
  gong: any,
  userSettings: any,
  cooldownSeconds: number
): Promise<any | null> {
  const gongSender = gong?.dedicatedSender;
  if (gongSender && gongSender.status === 'active' && gongSender.domain?.status === 'active') {
    return senderService.ensureSenderDailyReset(gongSender.id);
  }
  if (
    userSettings?.dedicatedNewsletterSender &&
    userSettings.dedicatedNewsletterSender.status === 'active' &&
    userSettings.dedicatedNewsletterSender.domain?.status === 'active'
  ) {
    return senderService.ensureSenderDailyReset(userSettings.dedicatedNewsletterSender.id);
  }

  const rawSenders = await prisma.sender.findMany({
    where: { userId, status: 'active', domain: { status: 'active' } },
    include: { domain: true },
  });
  if (rawSenders.length === 0) return null;
  const activeSenders = await Promise.all(rawSenders.map((s) => senderService.ensureSenderDailyReset(s.id)));
  return (
    activeSenders.find((sender) => {
      if (!sender) return false;
      const fairShareCap = Math.max(5, Math.floor(sender.dailyLimit * 0.5));
      const isUnderCap = sender.sentCountToday < fairShareCap;
      const isCooledDown = !sender.lastDispatchedAt || Date.now() - new Date(sender.lastDispatchedAt).getTime() >= cooldownSeconds * 1000;
      return isUnderCap && isCooledDown;
    }) ||
    activeSenders.find((sender) => sender && sender.sentCountToday < sender.dailyLimit) ||
    null
  );
}
