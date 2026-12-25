import React, { useEffect, useState } from 'react';
import { Sheet } from '../common/Sheet';
import { campaignAPI, leadAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Lead } from '../../types/lead';
import { Icons } from '../../lib/icons';

interface LeadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lead: (Lead & { engagedViaNewsletter?: boolean; timezone?: string | null }) | null;
  campaignId?: string;
  onUpdate?: () => void;
}

const ACTIVITY_LABELS: Record<string, string> = {
  ARTIFACT_VIEW: 'Viewed artifact',
  ARTIFACT_CLICK: 'Clicked artifact',
  ARTIFACT_DOWNLOAD: 'Downloaded artifact',
  OPENED: 'Opened email',
  CLICKED: 'Clicked link',
  REPLIED: 'Replied',
  BOUNCED: 'Bounced',
  UNSUBSCRIBED: 'Unsubscribed',
  OOO_FROZEN: 'Out of office — cadence paused',
};

function parseMetadata(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }
  return typeof raw === 'object' ? raw : {};
}

function activityLabel(eventType?: string): string {
  if (!eventType) return 'Activity';
  return ACTIVITY_LABELS[eventType] || eventType.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export const LeadDrawer: React.FC<LeadDrawerProps> = ({
  isOpen,
  onClose,
  lead,
  campaignId,
  onUpdate,
}) => {
  const { toast } = useToast();
  const [thread, setThread] = useState<any[]>([]);
  const [scheduledEmails, setScheduledEmails] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [replyDraft, setReplyDraft] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);

  const [enriched, setEnriched] = useState<Lead['enrichedData'] | null>(null);
  const [enriching, setEnriching] = useState(false);

  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editBody, setEditBody] = useState('');
  const [savingScheduled, setSavingScheduled] = useState(false);
  const [sendingNowId, setSendingNowId] = useState<string | null>(null);

  const activeCampaignId = campaignId || lead?.campaignId || undefined;

  const loadData = () => {
    if (!isOpen || !lead) return;
    setEnriched(lead.enrichedData || null);
    setLoading(true);

    const threadPromise = activeCampaignId
      ? campaignAPI.getLeadThread(activeCampaignId, lead.id)
      : Promise.resolve(null);
    const draftPromise = activeCampaignId
      ? campaignAPI.getReplyDraft(activeCampaignId, lead.id).catch(() => null)
      : Promise.resolve(null);
    const activityPromise = leadAPI.getActivity(lead.id).catch(() => null);

    Promise.all([threadPromise, draftPromise, activityPromise])
      .then(([threadRes, draftRes, activityRes]) => {
        const threadData = threadRes?.data;
        setThread(Array.isArray(threadData?.emails) ? threadData.emails : []);
        setScheduledEmails(Array.isArray(threadData?.scheduled) ? threadData.scheduled : []);
        const activityList = Array.isArray(activityRes?.data)
          ? activityRes.data
          : Array.isArray(threadData?.activities)
          ? threadData.activities
          : Array.isArray(threadData?.activity)
          ? threadData.activity
          : [];
        setActivities(activityList);
        setReplyDraft(draftRes?.data || null);
      })
      .catch(() => {
        toast.error('Failed to load conversation history', 'Network Error');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [isOpen, lead, activeCampaignId]);

  const handleEnrichLead = async () => {
    if (!lead) return;
    setEnriching(true);
    try {
      const res = await leadAPI.enrich(lead.id);
      setEnriched(res.data?.enrichedData || null);
      toast.success('Lead enriched with corporate insights (2 AI credits)', 'Enriched');
      if (onUpdate) onUpdate();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Lead enrichment failed'), 'AI Credit / Enrichment Error');
    } finally {
      setEnriching(false);
    }
  };

  const handleStartEditScheduled = (item: any) => {
    setEditingScheduledId(item.id);
    setEditSubject(item.rawSubject);
    setEditBody(item.rawBody);
  };

  const handleSaveScheduled = async (pendingId: string) => {
    if (!editSubject.trim() || !editBody.trim() || !activeCampaignId) return;
    setSavingScheduled(true);
    try {
      await campaignAPI.updateScheduledEmail(activeCampaignId, pendingId, {
        subject: editSubject.trim(),
        body: editBody.trim(),
      });
      toast.success('Scheduled email updated', 'Saved');
      setEditingScheduledId(null);
      loadData();
    } catch {
      toast.error('Could not save scheduled email', 'Error');
    } finally {
      setSavingScheduled(false);
    }
  };

  const handleSendNow = async (pendingId: string) => {
    if (!activeCampaignId) return;
    setSendingNowId(pendingId);
    try {
      await campaignAPI.sendScheduledEmailNow(activeCampaignId, pendingId);
      toast.success('Email dispatched immediately', 'Sent');
      loadData();
      if (onUpdate) onUpdate();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to dispatch email'), 'Send Error');
    } finally {
      setSendingNowId(null);
    }
  };

  const handleGenerateReply = async () => {
    if (!lead || !activeCampaignId) return;
    setGenerating(true);
    try {
      const res = await campaignAPI.generateReplyDraft(activeCampaignId, lead.id);
      setReplyDraft(res.data);
      toast.success('AI reply drafted successfully', 'Copilot');
    } catch {
      toast.error('Could not generate AI reply draft', 'Error');
    } finally {
      setGenerating(false);
    }
  };

  const handleSendReply = async () => {
    if (!lead || !activeCampaignId || !replyDraft) return;
    setSending(true);
    try {
      await campaignAPI.sendReplyDraft(activeCampaignId, lead.id, {
        subject: replyDraft.subject,
        body: replyDraft.body,
      });
      toast.success(`Reply sent to ${lead.email}`, 'Dispatched');
      setReplyDraft(null);
      loadData();
      if (onUpdate) onUpdate();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to dispatch reply'), 'Send Error');
    } finally {
      setSending(false);
    }
  };

  if (!lead) return null;

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={lead.name}
      description={`${lead.email} · ${lead.company || 'No Company'} · ${lead.position || 'No Title'}`}
      width="xl"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-royal-700/10">
          <div className="flex flex-wrap gap-2">
            <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-thistle-100 text-royal-950 border border-royal-700/10">
              Status: {lead.status}
            </span>
            <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-royal-700 text-white">
              Outreach: {lead.outreachStatus || 'UNCONTACTED'}
            </span>
            {lead.engagedViaNewsletter && (
              <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                Engaged via Newsletter
              </span>
            )}
            {lead.timezone && (
              <span className="px-2.5 py-1 text-xs font-mono rounded-lg bg-thistle-50 text-royal-800 border border-royal-700/10">
                TZ: {lead.timezone}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleEnrichLead}
            disabled={enriching}
            className="px-3.5 py-1.5 btn-royal rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Icons.Sparkles className="text-gold-300" />
            <span>{enriching ? 'Enriching...' : enriched ? 'Re-Enrich (2 Credits)' : 'Enrich Lead (2 Credits)'}</span>
          </button>
        </div>

        {enriched && (
          <div className="p-4 bg-thistle-50/80 border border-royal-700/12 rounded-2xl space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-royal-700">AI Lead Intelligence</span>
              {enriched.industry && (
                <span className="px-2 py-0.5 rounded bg-white border border-royal-700/10 text-[10px] font-bold text-royal-800">
                  {enriched.industry}
                </span>
              )}
            </div>
            {enriched.companySummary && <p className="text-royal-950/85 leading-relaxed">{enriched.companySummary}</p>}
            {enriched.personalizationHook && (
              <div className="p-2.5 bg-white border border-royal-700/10 rounded-xl">
                <span className="text-[10px] font-bold uppercase text-thistle-500 block">Outreach Opener Hook</span>
                <p className="font-medium text-royal-950 mt-0.5">{enriched.personalizationHook}</p>
              </div>
            )}
            {enriched.likelyPainPoints && enriched.likelyPainPoints.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {enriched.likelyPainPoints.map((p, idx) => (
                  <span key={idx} className="px-2 py-0.5 rounded bg-thistle-100 text-royal-800 border border-royal-700/10 text-[10px]">
                    {p}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {scheduledEmails.length > 0 && (
          <div className="space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-gold-500 animate-pulse" />
              Scheduled Dispatch ({scheduledEmails.length})
            </span>

            {scheduledEmails.map((item) => {
              const isEditing = editingScheduledId === item.id;
              const isSending = sendingNowId === item.id;

              return (
                <div key={item.id} className="p-4 rounded-2xl bg-amber-50/60 border border-royal-700/12 space-y-3 text-xs">
                  <div className="flex items-center justify-between pb-2 border-b border-royal-700/10">
                    <span className="font-bold text-amber-950 text-[11px]">
                      {isEditing ? 'Editing Template' : 'Resolved Live Preview'}
                    </span>

                    <div className="flex items-center gap-2">
                      {!isEditing ? (
                        <>
                          <button onClick={() => handleStartEditScheduled(item)} className="px-2.5 py-1 bg-white hover:bg-thistle-100 text-royal-800 font-bold rounded-lg border border-royal-700/10 text-[10px]">
                            Edit
                          </button>
                          <button onClick={() => handleSendNow(item.id)} disabled={isSending} className="px-3 py-1 btn-royal font-bold rounded-lg text-[10px] flex items-center gap-1">
                            <Icons.Send className="text-gold-300 text-[11px]" />
                            <span>{isSending ? 'Sending...' : 'Send Now'}</span>
                          </button>
                        </>
                      ) : (
                        <div className="flex gap-1.5">
                          <button onClick={() => setEditingScheduledId(null)} className="px-2.5 py-1 text-thistle-500 text-[10px]">Cancel</button>
                          <button onClick={() => handleSaveScheduled(item.id)} disabled={savingScheduled} className="px-3 py-1 btn-royal font-bold rounded-lg text-[10px]">
                            {savingScheduled ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2">
                      <input type="text" value={editSubject} onChange={(e) => setEditSubject(e.target.value)} className="w-full px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg text-xs font-mono" />
                      <textarea rows={6} value={editBody} onChange={(e) => setEditBody(e.target.value)} className="w-full p-3 bg-white border border-royal-700/10 rounded-lg text-xs font-mono" />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="font-bold text-royal-950">{item.resolvedSubject}</p>
                      <p className="whitespace-pre-wrap leading-relaxed text-royal-950/80">{item.resolvedBody}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {activities.length > 0 && (
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-thistle-500 mb-3">Engagement Activity</h3>
            <div className="space-y-2">
              {activities.map((ev) => {
                const meta = parseMetadata(ev.metadata);
                const artifactTitle = meta.artifactTitle || meta.title || meta.artifactName || null;
                return (
                  <div key={ev.id} className="p-3 rounded-xl bg-thistle-50/80 border border-royal-700/10 flex items-start gap-2.5 text-xs">
                    <span className="mt-1 w-2 h-2 rounded-full bg-royal-600 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-royal-950">
                        {activityLabel(ev.eventType)}
                        {artifactTitle ? ` — ${artifactTitle}` : ''}
                      </p>
                      {meta.slug && (
                        <code className="text-[10px] font-mono text-royal-700">{`{{artifact:${meta.slug}}}`}</code>
                      )}
                    </div>
                    <span className="text-[10px] text-thistle-500 whitespace-nowrap">
                      {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-thistle-500 mb-3">Conversation Stream</h3>
          {loading ? (
            <div className="py-12 text-center text-xs text-thistle-500">Loading conversation history...</div>
          ) : thread.length === 0 && scheduledEmails.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-thistle-50 border border-royal-700/10 text-xs text-thistle-500">
              No emails sent or queued yet for this lead.
            </div>
          ) : (
            <div className="space-y-3">
              {thread.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-4 rounded-2xl text-xs space-y-1.5 ${
                    msg.isIncoming
                      ? 'bg-thistle-50 border border-royal-700/10 text-royal-950 mr-6'
                      : 'bg-royal-700 text-white border border-royal-700/12 ml-6 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between opacity-80 text-[10px] pb-1 border-b border-royal-700/10">
                    <span className="font-bold">{msg.isIncoming ? 'Prospect Reply' : 'Outbound Dispatch'}</span>
                    <span>{new Date(msg.sentAt).toLocaleString()}</span>
                  </div>
                  <p className="font-bold pt-0.5">{msg.subject}</p>
                  <p className="whitespace-pre-wrap leading-relaxed opacity-95">{msg.body}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {activeCampaignId && (
          <div className="pt-4 border-t border-royal-700/10">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-royal-800">AI Response Copilot</span>
              {!replyDraft && (
                <button
                  onClick={handleGenerateReply}
                  disabled={generating}
                  className="px-3 py-1.5 btn-royal text-xs font-bold rounded-lg flex items-center gap-1.5"
                >
                  <Icons.Sparkles className="text-gold-300" />
                  <span>{generating ? 'Drafting...' : 'Generate Smart Reply'}</span>
                </button>
              )}
            </div>

            {replyDraft && (
              <div className="p-4 bg-thistle-100/70 border border-royal-700/12 rounded-2xl space-y-3">
                <div>
                  <p className="text-[10px] font-bold uppercase text-royal-700">Subject</p>
                  <p className="text-xs font-semibold text-royal-950">{replyDraft.subject}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-royal-700">Body</p>
                  <p className="text-xs text-royal-950/85 whitespace-pre-wrap">{replyDraft.body}</p>
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-royal-700/10">
                  <button onClick={() => setReplyDraft(null)} className="px-3 py-1 text-xs text-thistle-500 font-bold">Discard</button>
                  <button onClick={handleSendReply} disabled={sending} className="px-4 py-1.5 btn-royal text-xs font-bold rounded-lg">
                    {sending ? 'Sending...' : 'Approve & Send Reply'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
};