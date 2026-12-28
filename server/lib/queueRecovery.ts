import { Prisma } from '@prisma/client';
import prisma from './prisma';

export type QueueTable = 'PendingEmail' | 'NewsletterQueueItem' | 'SequenceDelivery';
const QUEUE_TABLES = new Set<QueueTable>(['PendingEmail', 'NewsletterQueueItem', 'SequenceDelivery']);

/** Requeues abandoned claims and holds dispatches whose outcome is unknown after a worker restart. */
export async function recoverStuckQueueRows(table: QueueTable, heldMessage: string): Promise<void> {
  if (!QUEUE_TABLES.has(table)) {
    throw new Error(`Unsupported queue table: ${table}`);
  }
  const quotedTable = Prisma.raw(`"${table}"`);

  await prisma.$executeRaw`
    UPDATE ${quotedTable}
    SET status = 'PENDING', updated_at = NOW()
    WHERE status = 'PROCESSING'
    AND updated_at < NOW() - INTERVAL '10 minutes'
  `;

  await prisma.$executeRaw`
    UPDATE ${quotedTable}
    SET status = 'FAILED', error = ${heldMessage}, updated_at = NOW()
    WHERE status = 'DISPATCHING'
    AND updated_at < NOW() - INTERVAL '10 minutes'
  `;
}
