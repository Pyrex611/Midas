import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { campaignAPI, senderAPI, getErrorMessage } from '../services/api';
import { Sheet } from '../components/common/Sheet';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { TokenTextarea } from '../components/common/TokenTextarea';
import { SequenceCanvas } from '../components/campaigns/SequenceCanvas';
import { LeadDrawer } from '../components/leads/LeadDrawer';
import { UploadArea } from '../components/UploadArea';
import { RenameCampaignModal } from '../components/RenameCampaignModal';
import { DeleteCampaignModal } from '../components/DeleteCampaignModal';
import { EditStrategyModal } from '../components/EditStrategyModal';
import { InviteCollaboratorModal } from '../components/InviteCollaboratorModal';
import { CampaignHeader } from '../components/campaigns/CampaignHeader';
import { CampaignHealthBanner, HealthAlert } from '../components/campaigns/CampaignHealthBanner';
import { CampaignOverviewTab } from '../components/campaigns/tabs/CampaignOverviewTab';
import { CampaignDraftsTab } from '../components/campaigns/tabs/CampaignDraftsTab';
import { CampaignAutomationTab } from '../components/campaigns/tabs/CampaignAutomationTab';
import { CampaignSettingsTab } from '../components/campaigns/tabs/CampaignSettingsTab';
import { DrilldownDrawer } from '../components/campaigns/DrilldownDrawer';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

type TabType = 'dashboard' | 'flow' | 'leads' | 'drafts' | 'automation' | 'settings';
type DrilldownCategory = 'ALL' | 'CONTACTED' | 'OPENED' | 'CLICKED' | 'REPLIED' | 'BOUNCED' | 'UNSUBSCRIBED';

export const CampaignDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [campaign, setCampaign] = useState<any>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const isFirstLoadRef = useRef(true);

  const [activeTab, setActiveTab] = useState<TabType>('dashboard');

  const [drilldownCategory, setDrilldownCategory] = useState<DrilldownCategory | null>(null);
  const [drilldownSearch, setDrilldownSearch] = useState('');

  const [healthAlerts, setHealthAlerts] = useState<HealthAlert[]>([]);
  const [isDispatchingNow, setIsDispatchingNow] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [isRepersonalizing, setIsRepersonalizing] = useState(false);

  const [isUploadDrawerOpen, setIsUploadDrawerOpen] = useState(false);

  const [showRenameModal, setShowRenameModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showStrategyModal, setShowStrategyModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);

  const [previewLead, setPreviewLead] = useState<any | null>(null);
  const [isLeadDrawerOpen, setIsLeadDrawerOpen] = useState(false);

  const [isDraftDrawerOpen, setIsDraftDrawerOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<any | null>(null);
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [sendingPreview, setSendingPreview] = useState(false);
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [generatingPortfolio, setGeneratingPortfolio] = useState(false);

  const [pendingDeleteDraftId, setPendingDeleteDraftId] = useState<string | null>(null);
  const [deletingDraft, setDeletingDraft] = useState(false);

  const [userSenders, setUserSenders] = useState<any[]>([]);
  const [campaignSenderIds, setCampaignSenderIds] = useState<Set<string>>(new Set());
  const [updatingSender, setUpdatingSender] = useState(false);

  const [autoReplyEnabled, setAutoReplyEnabled] = useState(false);
  const [savingAutoReply, setSavingAutoReply] = useState(false);
  const [sendHourUTC, setSendHourUTC] = useState(9);
  const [savingSendHour, setSavingSendHour] = useState(false);
  const [activeStartHour, setActiveStartHour] = useState<number | ''>('');
  const [activeEndHour, setActiveEndHour] = useState<number | ''>('');
  const [timezone, setTimezone] = useState('UTC');
  const [useRecipientTimezone, setUseRecipientTimezone] = useState(false);
  const [pauseOnNewsletterSignup, setPauseOnNewsletterSignup] = useState(true);
  const [savingActiveHours, setSavingActiveHours] = useState(false);
  const [followUpSteps, setFollowUpSteps] = useState<any[]>([]);
  const [savingSteps, setSavingSteps] = useState(false);
  const [generatingDraftFor, setGeneratingDraftFor] = useState<number | null>(null);

  const role: 'OWNER' | 'EDITOR' | 'VIEWER' = campaign?.role || 'VIEWER';
  const canEdit = role === 'OWNER' || role === 'EDITOR';
  const canDelete = role === 'OWNER';

  const fetchCampaign = useCallback(async () => {
    if (!id) return;
    if (isFirstLoadRef.current) setInitialLoading(true);

    try {
      const [res, healthRes] = await Promise.all([
        campaignAPI.get(id),
        campaignAPI.getHealth(id).catch(() => ({ data: { alerts: [] } })),
      ]);

      setCampaign(res.data);
      setAutoReplyEnabled(res.data.autoReplyEnabled || false);
      setSendHourUTC(res.data.sendHourUTC ?? 9);
      setActiveStartHour(res.data.activeStartHour ?? '');
      setActiveEndHour(res.data.activeEndHour ?? '');
      setTimezone(res.data.timezone || 'UTC');
      setUseRecipientTimezone(Boolean(res.data.useRecipientTimezone));
      setPauseOnNewsletterSignup(res.data.pauseOnNewsletterSignup !== false);
      setFollowUpSteps((res.data.followUpSteps || []).sort((a: any, b: any) => a.stepNumber - b.stepNumber));
      setHealthAlerts(healthRes.data?.alerts || []);
    } catch {
      toast.error('Failed to load campaign data', 'Network Error');
    } finally {
      isFirstLoadRef.current = false;
      setInitialLoading(false);
    }
  }, [id, toast]);

  const fetchSenders = useCallback(async () => {
    if (!id) return;
    try {
      const [allRes, assignedRes] = await Promise.all([
        senderAPI.listAll(),
        campaignAPI.getCampaignSenders(id),
      ]);
      setUserSenders(allRes.data || []);
      setCampaignSenderIds(new Set((assignedRes.data || []).map((s: any) => s.id)));
    } catch {}
  }, [id]);

  useEffect(() => {
    fetchCampaign();
    fetchSenders();
  }, [fetchCampaign, fetchSenders]);

  const handleReconcileQueue = async () => {
    if (!id) return;
    setIsReconciling(true);
    try {
      const res = await campaignAPI.reconcileQueue(id);
      toast.success(res.data?.message || 'Queue synced', 'Queue Staged');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not sync queue'), 'Queue Error');
    } finally {
      setIsReconciling(false);
    }
  };

  const handleRepersonalizeQueue = async () => {
    if (!id) return;
    setIsRepersonalizing(true);
    try {
      const res = await campaignAPI.repersonalizeQueue(id);
      toast.success(res.data?.message || 'Queue refreshed from active reserves', 'Re-Personalized');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not refresh queue from reserves'), 'Error');
    } finally {
      setIsRepersonalizing(false);
    }
  };

  const handleTogglePauseResume = async () => {
    if (!id || !campaign) return;
    try {
      if (campaign.status === 'PAUSED') {
        await campaignAPI.resume(id);
        toast.success('Campaign outreach resumed and queue synced', 'Active');
      } else {
        await campaignAPI.pause(id);
        toast.warning('Campaign outreach paused', 'Halted');
      }
      await fetchCampaign();
    } catch {
      toast.error('Could not update campaign status', 'Error');
    }
  };

  const handleDispatchNow = async () => {
    if (!id) return;
    setIsDispatchingNow(true);
    try {
      const res = await campaignAPI.dispatchNow(id);
      const sent = res.data?.summary?.sent || 0;
      toast.success(`Dispatched send batch: ${sent} email(s) sent`, 'Batch Sent (≤5)');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not trigger queue sweep'), 'Dispatch Error');
    } finally {
      setIsDispatchingNow(false);
    }
  };

  const handleAlertAction = (actionType?: string) => {
    switch (actionType) {
      case 'RESUME':
      case 'ACTIVATE':
        handleTogglePauseResume();
        break;
      case 'RECONCILE_QUEUE':
        handleReconcileQueue();
        break;
      case 'REPERSONALIZE':
        handleRepersonalizeQueue();
        break;
      case 'ASSIGN_SENDERS':
        setActiveTab('settings');
        break;
      case 'NAVIGATE_DOMAINS':
        navigate('/domains');
        break;
      case 'DISPATCH_NOW':
        handleDispatchNow();
        break;
      case 'ADJUST_HOURS':
        setActiveTab('automation');
        break;
      default:
        break;
    }
  };

  const handleDeleteCampaign = async () => {
    if (!id) return;
    try {
      await campaignAPI.delete(id);
      toast.info('Campaign purged permanently', 'Deleted');
      navigate('/campaigns');
    } catch {
      toast.error('Could not delete campaign', 'Error');
    }
  };

  const handleToggleSender = async (senderId: string, checked: boolean) => {
    if (!id) return;
    setUpdatingSender(true);
    try {
      if (checked) {
        await campaignAPI.addSenderToCampaign(id, senderId);
        setCampaignSenderIds((prev) => new Set(prev).add(senderId));
        toast.success('Mailbox attached to campaign rotation', 'Sender Active');
      } else {
        await campaignAPI.removeSenderFromCampaign(id, senderId);
        setCampaignSenderIds((prev) => {
          const next = new Set(prev);
          next.delete(senderId);
          return next;
        });
        toast.info('Mailbox unlinked from rotation', 'Sender Removed');
      }
      await fetchCampaign();
    } catch {
      toast.error('Could not update sender link', 'Error');
    } finally {
      setUpdatingSender(false);
    }
  };

  const handleOpenDraftDrawer = (draft?: any) => {
    if (draft) {
      setEditingDraft(draft);
      setDraftSubject(draft.subject || '');
      setDraftBody(draft.body || '');
    } else {
      setEditingDraft(null);
      setDraftSubject('');
      setDraftBody('');
    }
    setIsDraftDrawerOpen(true);
  };

  const handleSaveDraft = async () => {
    if (!id || !draftSubject.trim() || !draftBody.trim()) return;
    setSavingDraft(true);
    try {
      if (editingDraft) {
        await campaignAPI.updateDraft(id, editingDraft.id, { subject: draftSubject, body: draftBody });
        toast.success('Draft variation updated', 'Saved');
      } else {
        await campaignAPI.createCustomDraft(id, { subject: draftSubject, body: draftBody });
        toast.success('New draft variation created', 'Saved');
      }
      setIsDraftDrawerOpen(false);
      await fetchCampaign();
    } catch {
      toast.error('Could not save draft', 'Error');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleSendDraftPreview = async () => {
    if (!id || !draftSubject.trim() || !draftBody.trim()) {
      return toast.warning('Enter subject and body before sending preview', 'Validation');
    }
    setSendingPreview(true);
    try {
      const res = await campaignAPI.sendDraftPreview(id, { subject: draftSubject, body: draftBody });
      toast.success(`Preview dispatched to ${res.data.to} via ${res.data.via}`, 'Preview Sent');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not send preview'), 'Preview Error');
    } finally {
      setSendingPreview(false);
    }
  };

  const handleConfirmDeleteDraft = async () => {
    if (!id || !pendingDeleteDraftId) return;
    setDeletingDraft(true);
    try {
      await campaignAPI.deleteDraft(id, pendingDeleteDraftId);
      toast.info('Draft variation deleted', 'Deleted');
      setPendingDeleteDraftId(null);
      await fetchCampaign();
    } catch {
      toast.error('Could not delete draft', 'Error');
    } finally {
      setDeletingDraft(false);
    }
  };

  const handleGeneratePortfolio = async () => {
    if (!id) return;
    setGeneratingPortfolio(true);
    try {
      const res = await campaignAPI.generateAdaptivePortfolio(id);
      toast.success(`Created ${res.data?.drafts?.length || 0} adaptive multi-tier draft(s)`, 'Adaptive Portfolio Ready');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not generate adaptive draft portfolio'), 'AI Error');
    } finally {
      setGeneratingPortfolio(false);
    }
  };

  const handleGenerateAiDraft = async () => {
    if (!id) return;
    setGeneratingDraft(true);
    try {
      await campaignAPI.generateDraft(id);
      toast.success('AI synthesized a fresh tonal draft variation', 'Synthesized');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to synthesize draft with active AI provider'), 'AI Error');
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleGenerateStepDraft = async (stepNumber: number) => {
    if (!id) return;
    setGeneratingDraftFor(stepNumber);
    try {
      await campaignAPI.generateStepDraft(id, stepNumber);
      toast.success(`Synthesized AI draft for step #${stepNumber}`, 'Complete');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, `Failed to generate draft for step #${stepNumber}`), 'AI Step Draft Error');
    } finally {
      setGeneratingDraftFor(null);
    }
  };

  const handleToggleAutoReply = async (checked: boolean) => {
    if (!id) return;
    setAutoReplyEnabled(checked);
    setSavingAutoReply(true);
    try {
      await campaignAPI.updateAutoReply(id, { autoReplyEnabled: checked });
      toast.success(`Autonomous AI auto-reply is now ${checked ? 'ACTIVE' : 'PAUSED'}`, 'Auto-Reply');
    } catch (err: any) {
      setAutoReplyEnabled(!checked);
      toast.error(getErrorMessage(err, 'Could not update auto-reply setting'), 'Plan / Feature Gate');
    } finally {
      setSavingAutoReply(false);
    }
  };

  const handleSaveSendHour = async () => {
    if (!id) return;
    setSavingSendHour(true);
    try {
      await campaignAPI.updateSendHour(id, sendHourUTC);
      toast.success(`Preferred send window anchored to ${sendHourUTC}:00 UTC`, 'Saved');
    } catch {
      toast.error('Could not update preferred send hour', 'Error');
    } finally {
      setSavingSendHour(false);
    }
  };

  const handleSaveActiveHours = async () => {
    if (!id) return;
    setSavingActiveHours(true);
    try {
      await campaignAPI.updateActiveHours(id, {
        activeStartHour: activeStartHour === '' ? null : Number(activeStartHour),
        activeEndHour: activeEndHour === '' ? null : Number(activeEndHour),
        timezone,
        useRecipientTimezone,
        pauseOnNewsletterSignup,
      });
      toast.success('Automation window and deliverability guardrails updated', 'Saved');
    } catch {
      toast.error('Could not update automation settings', 'Error');
    } finally {
      setSavingActiveHours(false);
    }
  };

  const handleSaveFollowUpSteps = async () => {
    if (!id) return;
    setSavingSteps(true);
    try {
      await campaignAPI.setFollowUpSteps(
        id,
        followUpSteps.map((s) => ({ stepNumber: s.stepNumber, delayDays: s.delayDays }))
      );
      toast.success('Follow-up sequence timeline persisted', 'Flow Updated');
      await fetchCampaign();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not save follow-up sequence'), 'Flow Error');
    } finally {
      setSavingSteps(false);
    }
  };

  if (initialLoading && !campaign) {
    return <div className="py-24 text-center text-xs text-thistle-500">Loading campaign workflow...</div>;
  }
  if (!campaign) {
    return <div className="py-24 text-center text-rose-500">Campaign not found.</div>;
  }

  const analytics = campaign.analytics || {
    totalLeads: campaign.leads?.length || 0,
    contactedCount: 0,
    queuedCount: campaign.queuedCount || 0,
    sentCount: 0,
    openRate: 0,
    clickRate: 0,
    replyRate: 0,
    bounceRate: 0,
    unsubscribedCount: 0,
  };

  const unsubscribeRate =
    analytics.sentCount > 0 ? Number(((analytics.unsubscribedCount / analytics.sentCount) * 100).toFixed(1)) : 0;

  const getFilteredLeadsForCategory = () => {
    const list = campaign.leads || [];
    const emails = campaign.emails || [];

    switch (drilldownCategory) {
      case 'CONTACTED':
        return list.filter((l: any) => l.outreachStatus === 'SENT' || l.status === 'CONTACTED' || l.status === 'REPLIED');
      case 'OPENED': {
        const openedLeadIds = new Set(
          analytics.openedLeadIds || emails.filter((e: any) => e.openedAt && !e.isIncoming).map((e: any) => e.leadId)
        );
        return list.filter((l: any) => openedLeadIds.has(l.id));
      }
      case 'CLICKED': {
        const clickedLeadIds = new Set(
          analytics.clickedLeadIds || emails.filter((e: any) => e.clickedAt && !e.isIncoming).map((e: any) => e.leadId)
        );
        return list.filter((l: any) => clickedLeadIds.has(l.id));
      }
      case 'REPLIED': {
        const repliedLeadIds = new Set(
          analytics.repliedLeadIds ||
            emails.filter((e: any) => e.isIncoming && e.intent !== 'OUT_OF_OFFICE').map((e: any) => e.leadId)
        );
        return list.filter((l: any) => l.status === 'REPLIED' || repliedLeadIds.has(l.id));
      }
      case 'BOUNCED':
        return list.filter((l: any) => l.status === 'BOUNCED' || l.outreachStatus === 'BOUNCED');
      case 'UNSUBSCRIBED':
        return list.filter((l: any) => l.status === 'UNSUBSCRIBED');
      case 'ALL':
      default:
        return list;
    }
  };

  const filteredDrilldownLeads = getFilteredLeadsForCategory().filter((l: any) => {
    if (!drilldownSearch.trim()) return true;
    const q = drilldownSearch.toLowerCase();
    return (
      (l.name || '').toLowerCase().includes(q) ||
      (l.email || '').toLowerCase().includes(q) ||
      (l.company || '').toLowerCase().includes(q)
    );
  });

  const openLeadDrawer = (lead: any) => {
    setPreviewLead(lead);
    setIsLeadDrawerOpen(true);
  };

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <CampaignHeader
        campaign={campaign}
        role={role}
        canEdit={canEdit}
        canDelete={canDelete}
        onUploadLeadsClick={() => setIsUploadDrawerOpen(true)}
        onInviteClick={() => setShowInviteModal(true)}
        onTogglePauseResume={handleTogglePauseResume}
        onReconcileQueue={handleReconcileQueue}
        onRepersonalizeQueue={handleRepersonalizeQueue}
        onRenameClick={() => setShowRenameModal(true)}
        onStrategyClick={() => setShowStrategyModal(true)}
        onDeleteClick={() => setShowDeleteModal(true)}
        isReconciling={isReconciling}
        isRepersonalizing={isRepersonalizing}
      />

      <CampaignHealthBanner
        alerts={healthAlerts}
        onAction={handleAlertAction}
        isDispatchingNow={isDispatchingNow}
        isReconciling={isReconciling}
        isRepersonalizing={isRepersonalizing}
      />

      <div className="border-b border-royal-700/10">
        <nav className="flex space-x-8 overflow-x-auto" aria-label="Campaign views">
          {[
            ['dashboard', 'Overview & Analytics'],
            ['flow', 'Sequence Flow'],
            ['leads', `Leads (${campaign.leads?.length || 0})`],
            ['drafts', `Copywriting (${campaign.drafts?.length || 0})`],
            ['automation', 'Automation Rules'],
            ['settings', 'Senders & Strategy'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key as TabType)}
              className={`py-3 px-1 border-b-2 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === key
                  ? 'border-royal-700 text-royal-800'
                  : 'border-transparent text-thistle-500 hover:text-royal-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      {activeTab === 'dashboard' && (
        <CampaignOverviewTab
          analytics={analytics}
          unsubscribeRate={unsubscribeRate}
          campaign={campaign}
          onSelectCategory={(cat) => setDrilldownCategory(cat)}
          onReconcileQueue={handleReconcileQueue}
          onDispatchNow={handleDispatchNow}
          isReconciling={isReconciling}
          isDispatchingNow={isDispatchingNow}
        />
      )}

      {activeTab === 'flow' && (
        <div className="space-y-8">
          <SequenceCanvas
            steps={followUpSteps}
            drafts={campaign.drafts || []}
            canEdit={canEdit}
            onAddStep={() => {
              const nextNum = (followUpSteps[followUpSteps.length - 1]?.stepNumber || 0) + 1;
              const lastDelay = followUpSteps.length > 0 ? (followUpSteps[followUpSteps.length - 1]?.delayDays || 0) : 0;
              setFollowUpSteps([...followUpSteps, { stepNumber: nextNum, delayDays: lastDelay + 3 }]);
            }}
            onUpdateDelay={(idx, days) => {
              const next = [...followUpSteps];
              next[idx] = { ...next[idx], delayDays: days };
              setFollowUpSteps(next);
            }}
            onRemoveStep={(idx) => setFollowUpSteps(followUpSteps.filter((_, i) => i !== idx))}
            onGenerateDraft={handleGenerateStepDraft}
            generatingDraftFor={generatingDraftFor}
          />

          {canEdit && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveFollowUpSteps}
                disabled={savingSteps}
                className="px-5 py-2.5 btn-royal text-xs font-bold rounded-xl"
              >
                {savingSteps ? 'Saving...' : 'Save Sequence Timeline'}
              </button>
            </div>
          )}
        </div>
      )}

      {activeTab === 'leads' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-xs font-bold text-thistle-500 uppercase tracking-wider">Prospects in this Sequence</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => setIsUploadDrawerOpen(true)}
                className="px-3.5 py-1.5 btn-royal text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <Icons.Plus className="text-gold-300" />
                <span>Upload Leads to Campaign</span>
              </button>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-royal-700/10 overflow-hidden shadow-xs">
            {(!campaign.leads || campaign.leads.length === 0) ? (
              <div className="py-20 text-center text-xs text-thistle-500 space-y-2">
                <p>No leads attached to this sequence yet.</p>
                {canEdit && (
                  <button type="button" onClick={() => setIsUploadDrawerOpen(true)} className="text-royal-700 font-bold hover:underline">
                    Upload and map your first lead list
                  </button>
                )}
              </div>
            ) : (
              <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
                <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10">
                  <tr>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Company</th>
                    <th className="py-3 px-4">Outreach Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
                  {campaign.leads.map((l: any) => (
                    <tr
                      key={l.id}
                      tabIndex={0}
                      role="button"
                      aria-label={`Inspect conversation and enrichment for ${l.name}`}
                      onClick={() => openLeadDrawer(l)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openLeadDrawer(l);
                        }
                      }}
                      className="hover:bg-thistle-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-bold text-royal-950">{l.name}</td>
                      <td className="py-3 px-4 font-mono text-thistle-500">{l.email}</td>
                      <td className="py-3 px-4 text-royal-950/75">{l.company || '—'}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded font-semibold text-[10px] bg-thistle-100 text-royal-800 border border-royal-700/10">
                          {l.outreachStatus || l.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === 'drafts' && (
        <CampaignDraftsTab
          campaignId={campaign.id}
          drafts={campaign.drafts || []}
          canEdit={canEdit}
          onGenerateAiDraft={handleGenerateAiDraft}
          onGeneratePortfolio={handleGeneratePortfolio}
          generatingPortfolio={generatingPortfolio}
          onOpenCustomDraftModal={() => handleOpenDraftDrawer()}
          onEditDraft={handleOpenDraftDrawer}
          onDeleteDraft={(draftId) => setPendingDeleteDraftId(draftId)}
          generatingDraft={generatingDraft}
        />
      )}

      {activeTab === 'automation' && (
        <CampaignAutomationTab
          canEdit={canEdit}
          autoReplyEnabled={autoReplyEnabled}
          savingAutoReply={savingAutoReply}
          onToggleAutoReply={handleToggleAutoReply}
          sendHourUTC={sendHourUTC}
          savingSendHour={savingSendHour}
          onSendHourChange={setSendHourUTC}
          onSaveSendHour={handleSaveSendHour}
          activeStartHour={activeStartHour}
          activeEndHour={activeEndHour}
          timezone={timezone}
          useRecipientTimezone={useRecipientTimezone}
          pauseOnNewsletterSignup={pauseOnNewsletterSignup}
          savingActiveHours={savingActiveHours}
          onStartHourChange={setActiveStartHour}
          onEndHourChange={setActiveEndHour}
          onTimezoneChange={setTimezone}
          onUseRecipientTimezoneChange={setUseRecipientTimezone}
          onPauseOnNewsletterChange={setPauseOnNewsletterSignup}
          onSaveActiveHours={handleSaveActiveHours}
        />
      )}

      {activeTab === 'settings' && (
        <CampaignSettingsTab
          campaign={campaign}
          userSenders={userSenders}
          campaignSenderIds={campaignSenderIds}
          canEdit={canEdit}
          updatingSender={updatingSender}
          onToggleSender={handleToggleSender}
          onEditStrategyClick={() => setShowStrategyModal(true)}
        />
      )}

      <DrilldownDrawer
        isOpen={Boolean(drilldownCategory)}
        onClose={() => {
          setDrilldownCategory(null);
          setDrilldownSearch('');
        }}
        category={drilldownCategory}
        leads={filteredDrilldownLeads}
        searchQuery={drilldownSearch}
        onSearchChange={setDrilldownSearch}
        onLeadClick={(lead) => openLeadDrawer(lead)}
      />

      <Sheet
        isOpen={isUploadDrawerOpen}
        onClose={() => setIsUploadDrawerOpen(false)}
        title={`Import Leads into "${campaign.name}"`}
        description="Ingest, verify, and match fields directly. Ingested leads are queued for outreach immediately."
        width="2xl"
      >
        <UploadArea
          campaignId={campaign.id}
          onJobComplete={() => {
            fetchCampaign();
            setIsUploadDrawerOpen(false);
          }}
        />
      </Sheet>

      <LeadDrawer
        isOpen={isLeadDrawerOpen}
        onClose={() => setIsLeadDrawerOpen(false)}
        lead={previewLead}
        campaignId={campaign.id}
        onUpdate={() => fetchCampaign()}
      />

      <Sheet
        isOpen={isDraftDrawerOpen}
        onClose={() => setIsDraftDrawerOpen(false)}
        title={editingDraft ? 'Edit Copywriting Draft' : 'Create Custom Draft'}
        description="Include message variations {Option A|Option B}, {{name}}, {{company}}, or {{artifact:slug}} tokens."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-royal-800 uppercase mb-1">Subject Line</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={draftSubject}
                onChange={(e) => setDraftSubject(e.target.value)}
                className="flex-1 px-3 py-2 border border-royal-700/10 rounded-xl text-xs font-medium focus:outline-none focus:border-gold-500"
              />
              <button
                type="button"
                onClick={handleSendDraftPreview}
                disabled={sendingPreview}
                className="px-3 py-2 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1"
              >
                <Icons.Send className="text-gold-600" />
                <span>{sendingPreview ? 'Sending...' : 'Preview to Me'}</span>
              </button>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-royal-800 uppercase mb-1">Body Text</label>
            <TokenTextarea
              rows={10}
              value={draftBody}
              onChange={setDraftBody}
              campaignId={campaign.id}
              placeholder="Write your cold email template... Type {{ for token autocomplete."
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-royal-700/10">
            <button type="button" onClick={() => setIsDraftDrawerOpen(false)} className="px-3 py-1.5 text-xs text-thistle-500 hover:text-royal-950 font-bold">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft}
              className="px-4 py-2 btn-royal text-xs font-bold rounded-xl"
            >
              {savingDraft ? 'Saving...' : 'Save Draft'}
            </button>
          </div>
        </div>
      </Sheet>

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteDraftId)}
        onClose={() => setPendingDeleteDraftId(null)}
        onConfirm={handleConfirmDeleteDraft}
        title="Delete Draft Variation"
        description="Are you sure you want to permanently delete this email draft variation?"
        confirmLabel="Delete Draft"
        loading={deletingDraft}
      />

      <RenameCampaignModal isOpen={showRenameModal} onClose={() => setShowRenameModal(false)} campaign={campaign} onSuccess={() => fetchCampaign()} />
      <DeleteCampaignModal isOpen={showDeleteModal} onClose={() => setShowDeleteModal(false)} onConfirm={handleDeleteCampaign} campaignName={campaign.name} />
      <EditStrategyModal isOpen={showStrategyModal} onClose={() => setShowStrategyModal(false)} campaign={campaign} onSuccess={() => fetchCampaign()} />
      <InviteCollaboratorModal isOpen={showInviteModal} onClose={() => setShowInviteModal(false)} campaignId={campaign.id} onSuccess={() => fetchCampaign()} />
    </div>
  );
};