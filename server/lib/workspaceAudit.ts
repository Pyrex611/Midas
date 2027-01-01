import prisma from './prisma';
import { logger } from '../config/logger';

export interface WorkspaceAuditInput {
  workspaceId: string;
  actorId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, any> | null;
}

export async function recordWorkspaceAudit(input: WorkspaceAuditInput): Promise<void> {
  try {
    await prisma.workspaceAuditLog.create({
      data: {
        workspaceId: input.workspaceId,
        actorId: input.actorId || null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId || null,
        metadata: (input.metadata || null) as any,
      },
    });
  } catch (err: any) {
    logger.warn({ err: err?.message, action: input.action }, '[WORKSPACE-AUDIT] Failed to record audit entry');
  }
}
