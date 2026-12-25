import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock('../server/services/esp', () => ({ espRouter: { send: mocks.send } }));

import { EmailService } from '../server/services/email.service';

const domain = { domainName: 'cold.example', senderLocalPart: 'alex', espProvider: 'resend' };

describe('Cold outreach classification', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.send.mockResolvedValue({ success: true, messageId: 'm1' });
  });

  it('marks campaign replies as non-cold so Resend can deliver them', async () => {
    await new EmailService().sendEmailNow(
      domain, 'lead@example.com', 'Re: Hello', '<p>hi</p>', 'hi', 'oe_cuid', 'Alex',
      '<prev@example.com>', undefined, { leadId: 'lead_1', campaignId: 'camp_1', isReply: true }
    );

    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ isColdOutreach: false }));
  });

  it('keeps cold campaign sends and thread follow-ups classified as cold outreach', async () => {
    const svc = new EmailService();
    await svc.sendEmailNow(domain, 'lead@example.com', 'Hi', '<p>hi</p>', 'hi', 'oe_cuid', 'Alex');
    await svc.sendEmailNow(
      domain, 'lead@example.com', 'Follow up', '<p>hi</p>', 'hi', 'oe_cuid2', 'Alex',
      '<cold@example.com>', undefined, { leadId: 'lead_1', campaignId: 'camp_1' }
    );

    expect(mocks.send).toHaveBeenNthCalledWith(1, expect.objectContaining({ isColdOutreach: true }));
    expect(mocks.send).toHaveBeenNthCalledWith(2, expect.objectContaining({ isColdOutreach: true }));
  });

  it('treats Town Crier tc_ dispatches as non-cold', async () => {
    await new EmailService().sendEmailNow(
      domain, 'reader@example.com', 'Issue', '<p>hi</p>', 'hi', 'tc_q1', 'News'
    );

    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ isColdOutreach: false }));
  });
});
