import prisma from './prisma';

/** Atomically reserves one send from a mailbox's daily quota. False means the mailbox is full. */
export async function claimSenderDailySlot(senderId: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "Sender"
    SET "sent_count_today" = "sent_count_today" + 1,
        "last_dispatched_at" = NOW()
    WHERE id = ${senderId} AND "sent_count_today" < "daily_limit"
    RETURNING id
  `;
  return rows.length > 0;
}

/** Gives back a reserved slot when the provider rejected the message. */
export async function releaseSenderDailySlot(senderId: string): Promise<void> {
  try {
    await prisma.sender.update({ where: { id: senderId }, data: { sentCountToday: { decrement: 1 } } });
  } catch {}
}
