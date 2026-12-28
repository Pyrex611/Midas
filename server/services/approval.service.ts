import crypto from 'crypto';
import prisma from '../lib/prisma';
import { notificationService } from './notification.service';

/** Tools that send real email or change an external repository. An outside agent may request them, but only a person can approve. */
export const APPROVAL_TOOLS = new Set([
  'midas_publish_newsletter_issue',
  'midas_enroll_leads',
  'midas_control_campaign',
  'midas_reply_inbox_thread',
  'midas_open_website_integration_pr',
]);
const TTL_MS = 30 * 60 * 1000;

export function hashArgs(tool: string, args: Record<string, any>): string {
  const { confirmSend, approvalId, ...rest } = args || {};
  const canonical = JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k]]));
  return crypto.createHash('sha256').update(`${tool}:${canonical}`).digest('hex');
}

export type ApprovalCheck = { ok: true } | { ok: false; approvalId: string; message: string };

class ApprovalService {
  /** Returns ok when a human already approved these exact arguments (single use); otherwise opens a request. */
  async check(userId: string, tool: string, args: Record<string, any>, summary: string): Promise<ApprovalCheck> {
    const argsHash = hashArgs(tool, args);
    if (args.approvalId) {
      const a = await prisma.toolApproval.findFirst({ where: { id: String(args.approvalId), userId } });
      if (a && a.status === 'APPROVED' && a.argsHash === argsHash && a.expiresAt > new Date()) {
        await prisma.toolApproval.update({ where: { id: a.id }, data: { status: 'CONSUMED' } });
        return { ok: true };
      }
      if (a && a.status === 'PENDING' && a.expiresAt > new Date()) {
        return { ok: false, approvalId: a.id, message: `Still waiting for the account owner to approve this in MIDAS (Approvals). Approval ID: ${a.id}.` };
      }
    }
    const existing = await prisma.toolApproval.findFirst({ where: { userId, toolName: tool, argsHash, status: 'PENDING', expiresAt: { gt: new Date() } } });
    const approval = existing || (await prisma.toolApproval.create({ data: { userId, toolName: tool, argsHash, summary: summary.slice(0, 300), expiresAt: new Date(Date.now() + TTL_MS) } }));
    if (!existing) {
      void notificationService.create({ userId, title: 'Approval needed', message: `An AI agent wants to: ${summary.slice(0, 140)}`, type: 'URGENT', link: '/approvals', metadata: { approvalId: approval.id } });
    }
    return { ok: false, approvalId: approval.id, message: `APPROVAL REQUIRED: a person must approve this in the MIDAS dashboard (Approvals) before it runs. When approved, call this tool again with the same arguments plus approvalId "${approval.id}". Approval expires in 30 minutes.` };
  }

  list(userId: string) {
    return prisma.toolApproval.findMany({ where: { userId, status: 'PENDING', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  async decide(userId: string, id: string, approve: boolean) {
    const res = await prisma.toolApproval.updateMany({ where: { id, userId, status: 'PENDING', expiresAt: { gt: new Date() } }, data: { status: approve ? 'APPROVED' : 'DENIED', decidedAt: new Date() } });
    return res.count === 1;
  }
}

export const approvalService = new ApprovalService();
