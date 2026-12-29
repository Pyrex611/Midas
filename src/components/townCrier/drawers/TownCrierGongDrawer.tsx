import React, { useState, useEffect } from 'react';
import { Sheet } from '../../common/Sheet';
import { TokenTextarea } from '../../common/TokenTextarea';
import { townCrierAPI, senderAPI, domainAPI, knowledgeAPI, artifactAPI, getErrorMessage } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { Icons } from '../../../lib/icons';

interface TownCrierGongDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (savedGong: any) => void;
  editingGong?: any | null;
}

const DEFAULT_RECOVERY_SUBJECT = 'Complete your signup for {{gongName}}';
const DEFAULT_RECOVERY_BODY =
  'Hi {{name|there}},\n\nWe noticed you started subscribing to {{gongName}} but didn\'t get a chance to finish.\n\nComplete your signup in one click here: {{complete_url}}\n\nOr resume where you left off: {{resume_url}}';

export const TownCrierGongDrawer: React.FC<TownCrierGongDrawerProps> = ({
  isOpen,
  onClose,
  onSuccess,
  editingGong,
}) => {
  const { toast } = useToast();

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [cadence, setCadence] = useState<'daily' | 'weekly' | 'biweekly' | 'monthly'>('weekly');
  const [templateStyle, setTemplateStyle] = useState<'card' | 'editorial' | 'minimal' | 'plain'>('card');
  const [tagsText, setTagsText] = useState('');

  const [publishableKey, setPublishableKey] = useState('');
  const [allowedOriginsText, setAllowedOriginsText] = useState('');
  const [rotatingKey, setRotatingKey] = useState(false);

  const [knowledgeBases, setKnowledgeBases] = useState<any[]>([]);
  const [selectedKbId, setSelectedKbId] = useState('');

  const [welcomeEmailEnabled, setWelcomeEmailEnabled] = useState(false);
  const [welcomeSubject, setWelcomeSubject] = useState('');
  const [welcomeBody, setWelcomeBody] = useState('');

  const [cartRecoveryEnabled, setCartRecoveryEnabled] = useState(false);
  const [cartRecoveryMode, setCartRecoveryMode] = useState<'default' | 'custom'>('default');
  const [cartRecoveryDelayMinutes, setCartRecoveryDelayMinutes] = useState(30);
  const [cartRecoverySubject, setCartRecoverySubject] = useState(DEFAULT_RECOVERY_SUBJECT);
  const [cartRecoveryBody, setCartRecoveryBody] = useState(DEFAULT_RECOVERY_BODY);

  const [embedTheme, setEmbedTheme] = useState<'minimal' | 'card' | 'dark' | 'floating'>('card');
  const [themeMode, setThemeMode] = useState<'custom' | 'match-host'>('custom');
  const [accentColor, setAccentColor] = useState('#4A2559');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [textColor, setTextColor] = useState('#1F1124');
  const [buttonTextColor, setButtonTextColor] = useState('');
  const [showMidasBranding, setShowMidasBranding] = useState(true);
  const [archiveEnabled, setArchiveEnabled] = useState(true);
  const [doubleOptInEnabled, setDoubleOptInEnabled] = useState(false);

  const [headline, setHeadline] = useState('Join our newsletter');
  const [subheadline, setSubheadline] = useState('Get the latest updates delivered directly to your inbox.');
  const [buttonText, setButtonText] = useState('Subscribe');
  const [consentText, setConsentText] = useState('');
  const [consentRecords, setConsentRecords] = useState<any[]>([]);
  const [consentLoading, setConsentLoading] = useState(false);

  const [activeSenders, setActiveSenders] = useState<any[]>([]);
  const [selectedSenderId, setSelectedSenderId] = useState('');
  const [verifiedDomains, setVerifiedDomains] = useState<any[]>([]);

  const [isCreatingMailbox, setIsCreatingMailbox] = useState(false);
  const [newMailboxDomainId, setNewMailboxDomainId] = useState('');
  const [newMailboxLocalPart, setNewMailboxLocalPart] = useState('community');
  const [newMailboxDisplayName, setNewMailboxDisplayName] = useState('');
  const [provisioningSender, setProvisioningSender] = useState(false);

  const [sendingPreviewFor, setSendingPreviewFor] = useState<'welcome' | 'recovery' | null>(null);
  const [saving, setSaving] = useState(false);

  const [sequenceSteps, setSequenceSteps] = useState<any[]>([]);
  const [sequenceSummary, setSequenceSummary] = useState<any | null>(null);
  const [sequenceArtifacts, setSequenceArtifacts] = useState<any[]>([]);
  const [sequenceLoading, setSequenceLoading] = useState(false);
  const [sequenceError, setSequenceError] = useState('');
  const [sequenceSaving, setSequenceSaving] = useState(false);
  const [sequenceSweeping, setSequenceSweeping] = useState(false);
  const [sequenceTestingKey, setSequenceTestingKey] = useState<string | null>(null);
  const [newSequenceStep, setNewSequenceStep] = useState({
    subject: '',
    body: '',
    delayHours: 24,
    templateStyle: '',
    artifactId: '',
  });
  const [editingSequenceStep, setEditingSequenceStep] = useState<{
    id: string;
    subject: string;
    body: string;
    delayHours: number;
    templateStyle: string;
    artifactId: string;
  } | null>(null);

  const loadDrawerMetadata = async () => {
    try {
      const [sRes, dRes, kbRes] = await Promise.all([
        senderAPI.listAll(),
        domainAPI.getAll(),
        knowledgeAPI.listBases().catch(() => ({ data: [] })),
      ]);
      const validSenders = (sRes.data || []).filter((s: any) => s.status === 'active' && s.domain?.status === 'active');
      const validDomains = (dRes.data || []).filter((d: any) => d.status === 'active' && d.sendTestPassedAt);
      setActiveSenders(validSenders);
      setVerifiedDomains(validDomains);
      setKnowledgeBases(kbRes.data || []);
      if (validDomains.length > 0 && !newMailboxDomainId) {
        setNewMailboxDomainId(validDomains[0].id);
      }
    } catch {}
  };

  useEffect(() => {
    if (isOpen) {
      loadDrawerMetadata();
      if (editingGong) {
        setName(editingGong.name || '');
        setSlug(editingGong.slug || '');
        setDescription(editingGong.description || '');
        setCadence(editingGong.cadence || 'weekly');
        setTemplateStyle(editingGong.templateStyle || 'card');
        setTagsText((editingGong.tags || []).join(', '));
        setPublishableKey(editingGong.publishableKey || '');
        setAllowedOriginsText((editingGong.allowedOrigins || []).join(', '));
        setSelectedKbId(editingGong.knowledgeBaseId || '');

        setWelcomeEmailEnabled(Boolean(editingGong.welcomeEmailEnabled));
        setWelcomeSubject(editingGong.welcomeSubject || '');
        setWelcomeBody(editingGong.welcomeBody || '');

        setCartRecoveryEnabled(Boolean(editingGong.cartRecoveryEnabled));
        setCartRecoveryMode(editingGong.cartRecoveryMode === 'custom' ? 'custom' : 'default');
        setCartRecoveryDelayMinutes(editingGong.cartRecoveryDelayMinutes || 30);
        setCartRecoverySubject(editingGong.cartRecoverySubject || DEFAULT_RECOVERY_SUBJECT);
        setCartRecoveryBody(editingGong.cartRecoveryBody || DEFAULT_RECOVERY_BODY);

        setEmbedTheme(editingGong.embedTheme || 'card');
        setThemeMode(editingGong.themeMode === 'match-host' ? 'match-host' : 'custom');
        setAccentColor(editingGong.accentColor || '#4A2559');
        setBgColor(editingGong.bgColor || '#FFFFFF');
        setTextColor(editingGong.textColor || '#1F1124');
        setButtonTextColor(editingGong.buttonTextColor || '');
        setShowMidasBranding(editingGong.showMidasBranding !== false);
        setArchiveEnabled(editingGong.archiveEnabled !== false);
        setDoubleOptInEnabled(Boolean(editingGong.doubleOptInEnabled));

        setHeadline(editingGong.headline || 'Join our newsletter');
        setSubheadline(editingGong.subheadline || 'Get the latest updates delivered directly to your inbox.');
        setButtonText(editingGong.buttonText || 'Subscribe');
        setConsentText(editingGong.consentText || '');
        setSelectedSenderId(editingGong.dedicatedSenderId || '');
      } else {
        setName('');
        setSlug('');
        setDescription('');
        setCadence('weekly');
        setTemplateStyle('card');
        setTagsText('');
        setPublishableKey('');
        setAllowedOriginsText('');
        setSelectedKbId('');

        setWelcomeEmailEnabled(false);
        setWelcomeSubject('');
        setWelcomeBody('');

        setCartRecoveryEnabled(false);
        setCartRecoveryMode('default');
        setCartRecoveryDelayMinutes(30);
        setCartRecoverySubject(DEFAULT_RECOVERY_SUBJECT);
        setCartRecoveryBody(DEFAULT_RECOVERY_BODY);

        setEmbedTheme('card');
        setThemeMode('custom');
        setAccentColor('#4A2559');
        setBgColor('#FFFFFF');
        setTextColor('#1F1124');
        setButtonTextColor('');
        setShowMidasBranding(true);
        setArchiveEnabled(true);
        setDoubleOptInEnabled(false);

        setHeadline('Join our newsletter');
        setSubheadline('Get the latest updates delivered directly to your inbox.');
        setButtonText('Subscribe');
        setConsentText('');
        setConsentRecords([]);
        setSelectedSenderId('');
      }
    }
  }, [isOpen, editingGong]);

  useEffect(() => {
    if (!isOpen || !editingGong?.id) {
      setSequenceSteps([]);
      setSequenceSummary(null);
      setSequenceError('');
      setEditingSequenceStep(null);
      return;
    }
    artifactAPI
      .list()
      .then((res) => setSequenceArtifacts(Array.isArray(res.data) ? res.data : []))
      .catch(() => setSequenceArtifacts([]));
    loadSequenceData(editingGong.id);
    loadConsentRecords(editingGong.id);
  }, [isOpen, editingGong?.id]);

  const loadConsentRecords = async (gongId?: string) => {
    const targetGongId = gongId || editingGong?.id;
    if (!targetGongId) return;
    setConsentLoading(true);
    try {
      const res = await townCrierAPI.getConsentRecords({ gongId: targetGongId, limit: 10 });
      setConsentRecords(Array.isArray(res.data?.records) ? res.data.records : []);
    } catch {
      setConsentRecords([]);
    } finally {
      setConsentLoading(false);
    }
  };

  const loadSequenceData = async (gongId?: string) => {
    const targetGongId = gongId || editingGong?.id;
    if (!targetGongId) return;
    setSequenceLoading(true);
    setSequenceError('');
    try {
      const res = await townCrierAPI.getSequenceSteps(targetGongId);
      setSequenceSteps(Array.isArray(res.data?.steps) ? res.data.steps : []);
      setSequenceSummary(res.data?.summary || null);
    } catch (err: any) {
      setSequenceError(getErrorMessage(err, 'Could not load the follow-up sequence'));
    } finally {
      setSequenceLoading(false);
    }
  };

  const handleAddSequenceStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGong?.id) return;
    if (!newSequenceStep.subject.trim() || !newSequenceStep.body.trim()) {
      return toast.warning('Subject and body are required before adding a sequence step', 'Validation');
    }
    setSequenceSaving(true);
    try {
      await townCrierAPI.createSequenceStep(editingGong.id, {
        subject: newSequenceStep.subject.trim(),
        body: newSequenceStep.body.trim(),
        delayHours: Number(newSequenceStep.delayHours) || 0,
        templateStyle: newSequenceStep.templateStyle || null,
        artifactId: newSequenceStep.artifactId || null,
      });
      toast.success('Sequence step added and will apply to new subscribers', 'Step Saved');
      setNewSequenceStep({ subject: '', body: '', delayHours: 24, templateStyle: '', artifactId: '' });
      await loadSequenceData(editingGong.id);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not add sequence step'), 'Error');
    } finally {
      setSequenceSaving(false);
    }
  };

  const handleStartEditSequenceStep = (step: any) => {
    setEditingSequenceStep({
      id: step.id,
      subject: step.subject || '',
      body: step.body || '',
      delayHours: Number(step.delayHours ?? 24),
      templateStyle: step.templateStyle || '',
      artifactId: step.artifactId || '',
    });
  };

  const handleSaveSequenceStepEdit = async () => {
    if (!editingSequenceStep || !editingGong?.id) return;
    if (!editingSequenceStep.subject.trim() || !editingSequenceStep.body.trim()) {
      return toast.warning('Subject and body are required', 'Validation');
    }
    setSequenceSaving(true);
    try {
      await townCrierAPI.updateSequenceStep(editingSequenceStep.id, {
        subject: editingSequenceStep.subject.trim(),
        body: editingSequenceStep.body.trim(),
        delayHours: Number(editingSequenceStep.delayHours) || 0,
        templateStyle: editingSequenceStep.templateStyle || null,
        artifactId: editingSequenceStep.artifactId || null,
      });
      toast.success('Sequence step updated. Pending deliveries were rescheduled; sent steps were untouched.', 'Step Updated');
      setEditingSequenceStep(null);
      await loadSequenceData(editingGong.id);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update sequence step'), 'Error');
    } finally {
      setSequenceSaving(false);
    }
  };

  const handleDeleteSequenceStep = async (stepId: string, index: number) => {
    if (!editingGong?.id) return;
    if (typeof window !== 'undefined' && !window.confirm(`Delete step #${index + 1}? Its pending deliveries will be skipped.`)) return;
    setSequenceSaving(true);
    try {
      await townCrierAPI.deleteSequenceStep(stepId);
      toast.success('Sequence step deleted; pending deliveries skipped', 'Step Deleted');
      await loadSequenceData(editingGong.id);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not delete sequence step'), 'Error');
    } finally {
      setSequenceSaving(false);
    }
  };

  const handleMoveSequenceStep = async (index: number, direction: -1 | 1) => {
    if (!editingGong?.id) return;
    const target = index + direction;
    if (target < 0 || target >= sequenceSteps.length) return;
    const ids = sequenceSteps.map((step) => step.id as string);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    setSequenceSaving(true);
    try {
      await townCrierAPI.reorderSequenceSteps(editingGong.id, ids);
      await loadSequenceData(editingGong.id);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not reorder sequence steps'), 'Error');
    } finally {
      setSequenceSaving(false);
    }
  };

  const handleSequenceTest = async (key: string, payload: Record<string, any>) => {
    if (!editingGong?.id && !payload.stepId) return;
    setSequenceTestingKey(key);
    try {
      const res = await townCrierAPI.sendSequenceTest({
        gongId: editingGong?.id,
        ...payload,
      });
      toast.success(`Test sent to ${res.data?.to || 'your inbox'} via ${res.data?.via || 'email'}`, 'Test Sent');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not send sequence test'), 'Test Failed');
    } finally {
      setSequenceTestingKey(null);
    }
  };

  const handleSequenceSweep = async () => {
    setSequenceSweeping(true);
    try {
      const res = await townCrierAPI.triggerSequenceSweep();
      const summary = res.data?.summary || {};
      toast.success(
        `Sweep complete: ${summary.sent ?? 0} sent, ${summary.deferred ?? 0} deferred, ${summary.skipped ?? 0} skipped`,
        'Sequence Sweep'
      );
      if (editingGong?.id) await loadSequenceData(editingGong.id);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Sequence sweep failed'), 'Error');
    } finally {
      setSequenceSweeping(false);
    }
  };

  const handleInPlaceCreateSender = async () => {
    if (!newMailboxDomainId || !newMailboxLocalPart.trim()) {
      return toast.warning('Select a domain and enter an address (e.g. community)', 'Validation');
    }

    setProvisioningSender(true);
    try {
      const res = await senderAPI.create(
        newMailboxDomainId,
        newMailboxLocalPart.trim(),
        newMailboxDisplayName.trim() || undefined
      );
      toast.success(`Provisioned mailbox ${res.data.localPart}@${res.data.domain.domainName}`, 'Mailbox Ready');
      await loadDrawerMetadata();
      setSelectedSenderId(res.data.id);
      setIsCreatingMailbox(false);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not create mailbox'), 'Error');
    } finally {
      setProvisioningSender(false);
    }
  };

  const handleRotatePublishableKey = async () => {
    if (!editingGong?.id) return;
    setRotatingKey(true);
    try {
      const res = await townCrierAPI.rotateGongKey(editingGong.id);
      setPublishableKey(res.data.publishableKey);
      toast.success('Publishable key rotated immediately', 'Key Rotated');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not rotate publishable key'), 'Error');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleSendTestPreview = async (kind: 'welcome' | 'recovery') => {
    const subject = kind === 'welcome' ? welcomeSubject : cartRecoverySubject;
    const body = kind === 'welcome' ? welcomeBody : cartRecoveryBody;
    if (!subject.trim() || !body.trim()) {
      return toast.warning('Enter a subject and body before sending a preview', 'Validation');
    }
    setSendingPreviewFor(kind);
    try {
      const res = await townCrierAPI.sendTestPreview({
        subject,
        body,
        templateStyle,
        gongId: editingGong?.id,
        gongName: name.trim() || 'Preview Channel',
      });
      toast.success(`Preview sent to ${res.data.to} via ${res.data.via}`, 'Preview Sent');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not send preview email'), 'Preview Error');
    } finally {
      setSendingPreviewFor(null);
    }
  };

  const handleSaveGong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: (slug || name).toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-'),
        description: description.trim() || undefined,
        cadence,
        templateStyle,
        tags: tagsText.split(/[,;]/).map((t) => t.trim()).filter(Boolean),
        allowedOrigins: allowedOriginsText.split(/[,;\n]/).map((o) => o.trim()).filter(Boolean),
        knowledgeBaseId: selectedKbId || null,
        archiveEnabled,
        doubleOptInEnabled,
        showMidasBranding,
        welcomeEmailEnabled,
        welcomeSubject: welcomeSubject.trim() || undefined,
        welcomeBody: welcomeBody.trim() || undefined,
        cartRecoveryEnabled,
        cartRecoveryMode,
        cartRecoveryDelayMinutes: Number(cartRecoveryDelayMinutes) || 30,
        cartRecoverySubject: cartRecoverySubject.trim() || undefined,
        cartRecoveryBody: cartRecoveryBody.trim() || undefined,
        embedTheme,
        themeMode,
        accentColor,
        bgColor,
        textColor,
        buttonTextColor: buttonTextColor.trim() || undefined,
        headline: headline.trim(),
        subheadline: subheadline.trim(),
        buttonText: buttonText.trim(),
        consentText: consentText.trim() || null,
        dedicatedSenderId: selectedSenderId || null,
      };

      const res = editingGong?.id
        ? await townCrierAPI.updateGong(editingGong.id, payload)
        : await townCrierAPI.createGong(payload);
      toast.success(`Newsletter Channel "${name.trim()}" saved`, 'Channel Active');
      onClose();
      onSuccess(res.data?.gong || payload);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to save Newsletter Channel'), 'Error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={editingGong ? `Edit Newsletter Channel: ${editingGong.name}` : 'Create Newsletter Channel'}
      description="Isolated subscriber channels with publishable keys, color-matched embeds, welcome autoresponders, and Cart Recovery."
      width="xl"
    >
      <form onSubmit={handleSaveGong} className="space-y-6 text-xs">
        <div className="space-y-3">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Channel Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editingGong && !slug) setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'));
              }}
              placeholder="e.g. Pyrexx AI Weekly Briefing"
              required
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950 focus:outline-none focus:border-gold-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Public Slug</label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))}
                placeholder="weekly-briefing"
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-royal-950 focus:outline-none focus:border-gold-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Publication Cadence</label>
              <select
                value={cadence}
                onChange={(e) => setCadence(e.target.value as any)}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950 focus:outline-none"
              >
                <option value="daily">Daily Digest</option>
                <option value="weekly">Weekly Digest</option>
                <option value="biweekly">Bi-Weekly Roundup</option>
                <option value="monthly">Monthly Deep Dive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Default Channel Tags</label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="newsletter, founders"
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Attached Knowledge Base</label>
              <select
                value={selectedKbId}
                onChange={(e) => setSelectedKbId(e.target.value)}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold text-royal-950 focus:outline-none"
              >
                <option value="">-- Workspace Default Knowledge Base --</option>
                {knowledgeBases.map((kb) => (
                  <option key={kb.id} value={kb.id}>
                    {kb.name} ({kb.resources?.length || 0} resources)
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-thistle-500 mt-1">
                Used for welcome emails, sequences, and AI newsletter or article drafts for this channel. Leave blank to use the workspace default.
              </p>
            </div>
          </div>
        </div>

        {/* Publishable Key & Origin Pinning */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700 flex items-center gap-1.5">
                <Icons.Key className="text-gold-600" />
                <span>Channel Publishable Key (Safe for Client HTML/React)</span>
              </span>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                Write-only ingestion key pinned strictly to this channel. Never exposes subscribers or secret <code className="font-mono">midas_live_</code> scopes.
              </p>
            </div>
            {editingGong?.id && publishableKey && (
              <button
                type="button"
                onClick={handleRotatePublishableKey}
                disabled={rotatingKey}
                className="px-2.5 py-1 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-lg text-[10px] font-bold whitespace-nowrap"
              >
                {rotatingKey ? 'Rotating...' : 'Rotate Public Key'}
              </button>
            )}
          </div>

          {publishableKey ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={publishableKey}
                className="flex-1 px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono text-[11px] font-bold text-royal-950 select-all"
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(publishableKey);
                  toast.success('Publishable key copied', 'Copied');
                }}
                className="px-3 py-1.5 btn-royal rounded-lg text-[11px] font-bold"
              >
                Copy
              </button>
            </div>
          ) : (
            <p className="text-[11px] font-mono text-royal-700 bg-white px-3 py-2 rounded-lg border border-royal-700/10">
              Auto-provisioned immediately upon saving (<code className="font-bold">midas_pk_...</code>)
            </p>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">
              Allowed Origins (Optional Pinning, comma-separated)
            </label>
            <input
              type="text"
              value={allowedOriginsText}
              onChange={(e) => setAllowedOriginsText(e.target.value)}
              placeholder="https://yoursite.com, https://*.webflow.io (leave blank to allow all origins)"
              className="w-full px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-mono text-[11px]"
            />
          </div>
        </div>

        {/* Dedicated Sending Mailbox */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">Dedicated Sending Mailbox</span>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                Isolates this newsletter&apos;s reputation from your cold prospecting mailboxes.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsCreatingMailbox((prev) => !prev)}
              className="px-2.5 py-1 bg-white hover:bg-thistle-100 text-royal-800 border border-royal-700/10 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap"
            >
              {isCreatingMailbox ? 'Cancel Mailbox Form' : '+ Create Mailbox in Place'}
            </button>
          </div>

          {!isCreatingMailbox ? (
            <select
              value={selectedSenderId}
              onChange={(e) => setSelectedSenderId(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono text-xs font-bold text-royal-950 focus:outline-none"
            >
              <option value="">-- Use Default Newsletter Sender (or 50% Fair-Share Pool) --</option>
              {activeSenders.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.localPart}@{s.domain?.domainName} ({s.displayName || 'No Name'})
                </option>
              ))}
            </select>
          ) : (
            <div className="p-3 bg-white border border-royal-700/12 rounded-xl space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Target Domain</label>
                  <select
                    value={newMailboxDomainId}
                    onChange={(e) => setNewMailboxDomainId(e.target.value)}
                    className="w-full px-2 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg font-mono text-[11px]"
                  >
                    {verifiedDomains.map((d) => (
                      <option key={d.id} value={d.id}>{d.domainName}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Local Address</label>
                  <input
                    type="text"
                    value={newMailboxLocalPart}
                    onChange={(e) => setNewMailboxLocalPart(e.target.value)}
                    placeholder="community"
                    className="w-full px-2 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg font-mono text-[11px] font-bold"
                  />
                </div>
              </div>
              <input
                type="text"
                value={newMailboxDisplayName}
                onChange={(e) => setNewMailboxDisplayName(e.target.value)}
                placeholder="Display Name (e.g. Pyrexx Community)"
                className="w-full px-2 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-[11px]"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleInPlaceCreateSender}
                  disabled={provisioningSender || !newMailboxDomainId}
                  className="px-3 py-1.5 btn-royal rounded-lg text-[11px] font-bold"
                >
                  {provisioningSender ? 'Provisioning...' : 'Provision & Attach'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Email Envelope Layout */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-2">
          <label className="block text-[10px] font-bold uppercase tracking-wider text-thistle-500">
            Default Newsletter Layout (Card Enabled by Default)
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['card', 'Card Envelope', 'Centered 580px box'],
              ['editorial', 'Editorial', 'Substack/Beehiiv style'],
              ['minimal', 'Clean Minimal', 'Accent line & header'],
              ['plain', 'Conversational', 'Raw HTML format'],
            ].map(([id, label, desc]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTemplateStyle(id as any)}
                className={`p-2.5 rounded-xl border text-left transition-all ${
                  templateStyle === id
                    ? 'border-gold-500 bg-thistle-100 text-royal-950 shadow-2xs font-bold'
                    : 'border-royal-700/10 bg-white hover:bg-thistle-50 text-royal-800'
                }`}
              >
                <p className="text-xs">{label}</p>
                <p className="text-[10px] text-thistle-500 font-normal mt-0.5">{desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Welcome Autoresponder */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">Preset Welcome Autoresponder</span>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                Automatically sends an onboarding email or lead magnet within 60s of subscribing.
              </p>
            </div>
            <input
              type="checkbox"
              checked={welcomeEmailEnabled}
              onChange={(e) => setWelcomeEmailEnabled(e.target.checked)}
              aria-label="Enable preset welcome autoresponder"
              className="h-4 w-4 rounded border-thistle-400 text-royal-700"
            />
          </div>

          {welcomeEmailEnabled && (
            <div className="space-y-3 pt-2 border-t border-royal-700/10">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={welcomeSubject}
                  onChange={(e) => setWelcomeSubject(e.target.value)}
                  placeholder="Welcome Subject Line"
                  required={welcomeEmailEnabled}
                  className="flex-1 px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl text-xs font-semibold"
                />
                <button
                  type="button"
                  onClick={() => handleSendTestPreview('welcome')}
                  disabled={sendingPreviewFor === 'welcome'}
                  className="px-3 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-xl text-[11px] font-bold whitespace-nowrap flex items-center gap-1"
                >
                  <Icons.Send className="text-gold-600" />
                  <span>{sendingPreviewFor === 'welcome' ? 'Sending...' : 'Send Preview to Me'}</span>
                </button>
              </div>
              <TokenTextarea
                rows={5}
                value={welcomeBody}
                onChange={setWelcomeBody}
                gongId={editingGong?.id}
                gongName={name || 'Newsletter'}
                placeholder="Hi {{firstName|there}}, Welcome! Access your guide here: {{artifact:welcome-guide}}"
                required={welcomeEmailEnabled}
              />
            </div>
          )}
        </div>

        {/* Follow-up Sequence Timeline */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">
                  Follow-up Sequence Timeline
                </span>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-gold-200 text-royal-950 border border-royal-700/10">
                  WELCOME STEP ZERO + DRIP
                </span>
              </div>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                The welcome autoresponder stays step zero. These steps start after signup, respect each subscriber&apos;s quiet hours (21:00–08:00 local time), and stop on unsubscribe or reply.
              </p>
            </div>
            {editingGong?.id && (
              <button
                type="button"
                onClick={handleSequenceSweep}
                disabled={sequenceSweeping}
                className="px-3 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-lg text-[11px] font-bold whitespace-nowrap"
              >
                {sequenceSweeping ? 'Sweeping...' : 'Run Due Sweep'}
              </button>
            )}
          </div>

          {!editingGong?.id ? (
            <p className="p-3 bg-white border border-royal-700/10 rounded-xl text-[11px] text-thistle-500">
              Save this Newsletter Channel first, then reopen it to build its follow-up sequence.
            </p>
          ) : (
            <>
              {sequenceSummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ['Sent', sequenceSummary.sent || 0],
                    ['Pending', sequenceSummary.pending || 0],
                    ['Opened', sequenceSummary.opened || 0],
                    ['Clicked', sequenceSummary.clicked || 0],
                  ].map(([label, value]) => (
                    <div key={label as string} className="p-2 bg-white border border-royal-700/10 rounded-xl">
                      <p className="text-[9px] font-bold uppercase text-thistle-500">{label as string}</p>
                      <p className="text-sm font-black text-royal-950">{value as number}</p>
                    </div>
                  ))}
                  {sequenceSummary.nextDueAt && (
                    <p className="col-span-2 sm:col-span-4 text-[10px] text-thistle-500">
                      Next due delivery: {new Date(sequenceSummary.nextDueAt).toLocaleString()}
                    </p>
                  )}
                </div>
              )}

              {sequenceError && (
                <p className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-[11px] text-red-700">{sequenceError}</p>
              )}

              {sequenceLoading ? (
                <p className="text-[11px] text-thistle-500">Loading sequence steps...</p>
              ) : sequenceSteps.length === 0 ? (
                <p className="p-3 bg-white border border-royal-700/10 rounded-xl text-[11px] text-thistle-500">
                  No drip steps yet. Add the first follow-up below; it will be scheduled for new subscribers from signup.
                </p>
              ) : (
                <div className="space-y-2">
                  {sequenceSteps.map((step, index) => {
                    const metrics = step.metrics || {};
                    const isEditing = editingSequenceStep?.id === step.id;
                    return (
                      <div key={step.id} className="p-3 bg-white border border-royal-700/10 rounded-xl space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-royal-700 text-white text-[10px] font-black">
                              {index + 1}
                            </span>
                            <span className="text-xs font-bold text-royal-950">{step.subject}</span>
                            <span className="text-[10px] font-mono text-thistle-500">
                              waits {step.delayHours}h {index === 0 ? 'after signup' : 'after previous step'}
                            </span>
                            {!step.enabled && (
                              <span className="px-1.5 py-0.5 rounded bg-thistle-100 text-thistle-600 text-[9px] font-bold uppercase">
                                paused
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleSequenceTest(step.id, { stepId: step.id })}
                              disabled={sequenceTestingKey === step.id}
                              className="px-2 py-1 bg-thistle-50 hover:bg-thistle-100 border border-royal-700/10 rounded-lg text-[10px] font-bold text-royal-800"
                            >
                              {sequenceTestingKey === step.id ? 'Sending...' : 'Test'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveSequenceStep(index, -1)}
                              disabled={index === 0 || sequenceSaving}
                              aria-label={`Move step ${index + 1} up`}
                              className="px-2 py-1 bg-thistle-50 hover:bg-thistle-100 border border-royal-700/10 rounded-lg text-[10px] font-bold text-royal-800 disabled:opacity-40"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveSequenceStep(index, 1)}
                              disabled={index === sequenceSteps.length - 1 || sequenceSaving}
                              aria-label={`Move step ${index + 1} down`}
                              className="px-2 py-1 bg-thistle-50 hover:bg-thistle-100 border border-royal-700/10 rounded-lg text-[10px] font-bold text-royal-800 disabled:opacity-40"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() => (isEditing ? setEditingSequenceStep(null) : handleStartEditSequenceStep(step))}
                              className="px-2 py-1 bg-thistle-50 hover:bg-thistle-100 border border-royal-700/10 rounded-lg text-[10px] font-bold text-royal-800"
                            >
                              {isEditing ? 'Close' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSequenceStep(step.id, index)}
                              disabled={sequenceSaving}
                              className="px-2 py-1 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg text-[10px] font-bold text-red-700"
                            >
                              Delete
                            </button>
                          </div>
                        </div>

                        {!isEditing && (
                          <>
                            <p className="text-[11px] text-royal-900/80 whitespace-pre-wrap line-clamp-2">{step.body}</p>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-thistle-500 font-mono">
                              <span>sent {metrics.sent ?? 0}</span>
                              <span>pending {metrics.pending ?? 0}</span>
                              <span>opened {metrics.opened ?? 0}</span>
                              <span>clicked {metrics.clicked ?? 0}</span>
                              <span>unsubscribed {metrics.unsubscribed ?? 0}</span>
                              <span>skipped {metrics.skipped ?? 0}</span>
                              {metrics.failed ? <span className="text-red-600">failed {metrics.failed}</span> : null}
                              {step.artifact?.title && <span>artifact: {step.artifact.title}</span>}
                            </div>
                          </>
                        )}

                        {isEditing && editingSequenceStep && (
                          <div className="space-y-2 pt-2 border-t border-royal-700/10">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <div className="sm:col-span-2">
                                <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Subject</label>
                                <input
                                  type="text"
                                  value={editingSequenceStep.subject}
                                  onChange={(e) => setEditingSequenceStep({ ...editingSequenceStep, subject: e.target.value })}
                                  className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                                />
                              </div>
                              <div>
                                <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Wait (hours)</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={8760}
                                  value={editingSequenceStep.delayHours}
                                  onChange={(e) =>
                                    setEditingSequenceStep({ ...editingSequenceStep, delayHours: Number(e.target.value) })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg font-mono text-xs font-bold"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Layout</label>
                                <select
                                  value={editingSequenceStep.templateStyle}
                                  onChange={(e) =>
                                    setEditingSequenceStep({ ...editingSequenceStep, templateStyle: e.target.value })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                                >
                                  <option value="">Channel default</option>
                                  <option value="card">Card Envelope</option>
                                  <option value="editorial">Editorial</option>
                                  <option value="minimal">Clean Minimal</option>
                                  <option value="plain">Conversational</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Artifact</label>
                                <select
                                  value={editingSequenceStep.artifactId}
                                  onChange={(e) =>
                                    setEditingSequenceStep({ ...editingSequenceStep, artifactId: e.target.value })
                                  }
                                  className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                                >
                                  <option value="">None</option>
                                  {sequenceArtifacts.map((artifact) => (
                                    <option key={artifact.id} value={artifact.id}>
                                      {artifact.title || artifact.slug}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>
                            <TokenTextarea
                              rows={4}
                              value={editingSequenceStep.body}
                              onChange={(value) => setEditingSequenceStep({ ...editingSequenceStep, body: value })}
                              gongId={editingGong?.id}
                              gongName={name || 'Newsletter'}
                              placeholder="Hi {{firstName|there}}, ..."
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingSequenceStep(null)}
                                className="px-3 py-1.5 text-thistle-500 font-bold text-[11px]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveSequenceStepEdit}
                                disabled={sequenceSaving}
                                className="px-3 py-1.5 btn-royal rounded-lg text-[11px] font-bold"
                              >
                                {sequenceSaving ? 'Saving...' : 'Save Step'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <form onSubmit={handleAddSequenceStep} className="p-3 bg-white border border-royal-700/10 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">
                    Add Step #{sequenceSteps.length + 1}
                  </span>
                  <span className="text-[10px] text-thistle-500">Delay is cumulative from signup.</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Subject</label>
                    <input
                      type="text"
                      value={newSequenceStep.subject}
                      onChange={(e) => setNewSequenceStep({ ...newSequenceStep, subject: e.target.value })}
                      placeholder="A quick follow-up for {{firstName|there}}"
                      className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Wait (hours)</label>
                    <input
                      type="number"
                      min={0}
                      max={8760}
                      value={newSequenceStep.delayHours}
                      onChange={(e) => setNewSequenceStep({ ...newSequenceStep, delayHours: Number(e.target.value) })}
                      className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg font-mono text-xs font-bold"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Layout</label>
                    <select
                      value={newSequenceStep.templateStyle}
                      onChange={(e) => setNewSequenceStep({ ...newSequenceStep, templateStyle: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                    >
                      <option value="">Channel default</option>
                      <option value="card">Card Envelope</option>
                      <option value="editorial">Editorial</option>
                      <option value="minimal">Clean Minimal</option>
                      <option value="plain">Conversational</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Artifact</label>
                    <select
                      value={newSequenceStep.artifactId}
                      onChange={(e) => setNewSequenceStep({ ...newSequenceStep, artifactId: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs font-semibold"
                    >
                      <option value="">None</option>
                      {sequenceArtifacts.map((artifact) => (
                        <option key={artifact.id} value={artifact.id}>
                          {artifact.title || artifact.slug}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <TokenTextarea
                  rows={4}
                  value={newSequenceStep.body}
                  onChange={(value) => setNewSequenceStep({ ...newSequenceStep, body: value })}
                  gongId={editingGong?.id}
                  gongName={name || 'Newsletter'}
                  placeholder="Hi {{firstName|there}}, just checking you saw this..."
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleSequenceTest('new', {
                        subject: newSequenceStep.subject,
                        body: newSequenceStep.body,
                        delayHours: newSequenceStep.delayHours,
                        templateStyle: newSequenceStep.templateStyle || null,
                        artifactId: newSequenceStep.artifactId || null,
                      })
                    }
                    disabled={sequenceTestingKey === 'new' || !newSequenceStep.subject.trim() || !newSequenceStep.body.trim()}
                    className="px-3 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-lg text-[11px] font-bold disabled:opacity-40"
                  >
                    {sequenceTestingKey === 'new' ? 'Sending...' : 'Send Test to Me'}
                  </button>
                  <button
                    type="submit"
                    disabled={sequenceSaving || !newSequenceStep.subject.trim() || !newSequenceStep.body.trim()}
                    className="px-3 py-1.5 btn-royal rounded-lg text-[11px] font-bold disabled:opacity-40"
                  >
                    {sequenceSaving ? 'Saving...' : 'Add Sequence Step'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        {/* Progressive Profiling Partial Capture & Cart Recovery */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">
                  Partial Capture &amp; Cart Recovery
                </span>
                <span className="px-2 py-0.2 rounded-full text-[9px] font-black bg-gold-200 text-royal-950 border border-royal-700/10">
                  RECOVERY ENGINE
                </span>
              </div>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                Captures email on Step 1 / blur during progressive profiling. If a visitor drops off before completing, sends a 1-click recovery nudge.
              </p>
            </div>
            <input
              type="checkbox"
              checked={cartRecoveryEnabled}
              onChange={(e) => setCartRecoveryEnabled(e.target.checked)}
              aria-label="Enable progressive profiling cart recovery"
              className="h-4 w-4 rounded border-thistle-400 text-royal-700"
            />
          </div>

          {cartRecoveryEnabled && (
            <div className="space-y-3 pt-2 border-t border-royal-700/10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Recovery Logic Flow</label>
                  <select
                    value={cartRecoveryMode}
                    onChange={(e) => setCartRecoveryMode(e.target.value as any)}
                    className="w-full px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950"
                  >
                    <option value="default">Default Preset Flow (Zero Config)</option>
                    <option value="custom">Custom Recovery Copy</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">Abandonment Delay</label>
                  <select
                    value={cartRecoveryDelayMinutes}
                    onChange={(e) => setCartRecoveryDelayMinutes(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950"
                  >
                    <option value={15}>15 minutes after drop-off</option>
                    <option value={30}>30 minutes after drop-off (Recommended)</option>
                    <option value={60}>1 hour after drop-off</option>
                    <option value={1440}>24 hours after drop-off</option>
                  </select>
                </div>
              </div>

              {cartRecoveryMode === 'custom' ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={cartRecoverySubject}
                      onChange={(e) => setCartRecoverySubject(e.target.value)}
                      placeholder={DEFAULT_RECOVERY_SUBJECT}
                      className="flex-1 px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => handleSendTestPreview('recovery')}
                      disabled={sendingPreviewFor === 'recovery'}
                      className="px-3 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-xl text-[11px] font-bold whitespace-nowrap flex items-center gap-1"
                    >
                      <Icons.Send className="text-gold-600" />
                      <span>{sendingPreviewFor === 'recovery' ? 'Sending...' : 'Send Preview to Me'}</span>
                    </button>
                  </div>
                  <TokenTextarea
                    rows={5}
                    value={cartRecoveryBody}
                    onChange={setCartRecoveryBody}
                    includeRecoveryTokens
                    gongId={editingGong?.id}
                    gongName={name || 'Newsletter'}
                    placeholder={DEFAULT_RECOVERY_BODY}
                  />
                </div>
              ) : (
                <div className="p-3 bg-white border border-royal-700/10 rounded-xl text-[11px] text-royal-950/80 flex items-center justify-between gap-2">
                  <span>
                    Uses smart preset: <em>&quot;Complete your signup for {name || 'this channel'}&quot;</em> with 1-click subscribe &amp; resume links.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSendTestPreview('recovery')}
                    disabled={sendingPreviewFor === 'recovery'}
                    className="px-2.5 py-1 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 text-royal-800 rounded-lg font-bold whitespace-nowrap"
                  >
                    {sendingPreviewFor === 'recovery' ? '...' : 'Preview Preset'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Full Color Palette & Host-Software Theme Matching */}
        <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">
                Embed Color Palette &amp; Theme Matching
              </span>
              <p className="text-[11px] text-thistle-500 mt-0.5">
                Match the host software&apos;s palette automatically or specify an exact 4-color brand palette.
              </p>
            </div>

            <div className="flex p-1 bg-thistle-200/70 rounded-xl gap-1 text-[11px] self-start">
              <button
                type="button"
                onClick={() => setThemeMode('custom')}
                className={`px-3 py-1 rounded-lg font-bold ${
                  themeMode === 'custom' ? 'bg-royal-700 text-white shadow-2xs' : 'text-royal-800'
                }`}
              >
                Custom Palette
              </button>
              <button
                type="button"
                onClick={() => setThemeMode('match-host')}
                className={`px-3 py-1 rounded-lg font-bold ${
                  themeMode === 'match-host' ? 'bg-royal-700 text-white shadow-2xs' : 'text-royal-800'
                }`}
              >
                Match Host App
              </button>
            </div>
          </div>

          {themeMode === 'match-host' && (
            <div className="p-3 bg-white border border-royal-700/10 rounded-xl text-[11px] text-royal-950/80">
              In <strong>Match Host App</strong> mode, modals and inline forms automatically sample your host site&apos;s background color, text color, font family, and primary button/CSS variable (<code className="font-mono">--primary</code> / <code className="font-mono">--accent</code>), using your custom palette below only as a fallback.
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ['Accent / Button', accentColor, setAccentColor],
              ['Surface / Bg', bgColor, setBgColor],
              ['Text Color', textColor, setTextColor],
              ['Button Text (opt)', buttonTextColor, setButtonTextColor],
            ].map(([label, val, setter]) => (
              <div key={label as string}>
                <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-1">{label as string}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={(val as string) || '#FFFFFF'}
                    onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                    className="w-7 h-7 p-0.5 border border-royal-700/10 rounded-md cursor-pointer bg-white shrink-0"
                  />
                  <input
                    type="text"
                    value={val as string}
                    onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                    placeholder="Auto"
                    className="w-full px-2 py-1 bg-white border border-royal-700/10 rounded-lg font-mono text-[11px] font-bold"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <select
              value={embedTheme}
              onChange={(e) => setEmbedTheme(e.target.value as any)}
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950"
            >
              <option value="minimal">Inline Row Layout</option>
              <option value="card">Elevated Card Layout</option>
              <option value="dark">Dark Contrast</option>
              <option value="floating">Floating Popover</option>
            </select>
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Form Headline"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl text-xs"
            />
            <input
              type="text"
              value={buttonText}
              onChange={(e) => setButtonText(e.target.value)}
              placeholder="Button Label"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl text-xs font-bold"
            />
          </div>

          <div className="pt-3 border-t border-royal-700/10 space-y-1.5">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-royal-700">
              Consent Text Shown on Forms
            </label>
            <textarea
              value={consentText}
              onChange={(e) => setConsentText(e.target.value)}
              rows={2}
              maxLength={4000}
              placeholder="By subscribing, you agree to receive emails from this channel. You can unsubscribe at any time."
              className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-xs resize-y"
            />
            <p className="text-[11px] text-thistle-500">
              Shown on your embed forms and saved with each subscriber&apos;s consent audit trail alongside the time, source, hashed IP, phone and submitted form fields. Leave blank to use the default wording.
            </p>
          </div>

          <div className="flex flex-wrap gap-4 pt-2 border-t border-royal-700/10 text-[11px]">
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-royal-950">
              <input
                type="checkbox"
                checked={archiveEnabled}
                onChange={(e) => setArchiveEnabled(e.target.checked)}
                className="rounded border-thistle-400 text-royal-700"
              />
              <span>Publish Public Newsletter Archive (/g/{slug || 'slug'})</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-royal-950">
              <input
                type="checkbox"
                checked={doubleOptInEnabled}
                onChange={(e) => setDoubleOptInEnabled(e.target.checked)}
                className="rounded border-thistle-400 text-royal-700"
              />
              <span>Require Double Opt-In Email Confirmation</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-royal-950">
              <input
                type="checkbox"
                checked={showMidasBranding}
                onChange={(e) => setShowMidasBranding(e.target.checked)}
                className="rounded border-thistle-400 text-royal-700"
              />
              <span>Show &quot;Powered by MIDAS&quot; Badge (Paid tier toggleable)</span>
            </label>
          </div>
        </div>

        {editingGong?.id && (
          <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-royal-700">Consent Audit Trail</span>
                <p className="text-[11px] text-thistle-500 mt-0.5">
                  What each subscriber saw and submitted, with time, source, hashed IP, phone and form fields. An audit trail for your records, not a compliance determination.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadConsentRecords(editingGong.id)}
                disabled={consentLoading}
                className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-800 hover:border-royal-700/30 disabled:opacity-50"
              >
                {consentLoading ? 'Loading...' : 'Refresh'}
              </button>
            </div>
            {consentRecords.length === 0 ? (
              <p className="text-[11px] text-thistle-500">{consentLoading ? 'Loading consent records...' : 'No consent records yet. New form submissions will appear here.'}</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {consentRecords.map((rec) => (
                  <div key={rec.id} className="p-3 bg-white border border-royal-700/10 rounded-xl space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-royal-950">{rec.email}</span>
                      <span className="text-[10px] font-bold uppercase tracking-wide text-thistle-500">{rec.source}</span>
                    </div>
                    <div className="text-[11px] text-thistle-500">
                      {rec.createdAt ? new Date(rec.createdAt).toLocaleString() : ''}
                      {rec.phone ? ` · Phone: ${rec.phone}` : ''}
                      {rec.ipHash ? ` · IP hash: ${String(rec.ipHash).slice(0, 12)}...` : ''}
                    </div>
                    {rec.consentText && <p className="text-[11px] text-royal-950/80">&ldquo;{rec.consentText}&rdquo;</p>}
                    {rec.formFields && (
                      <p className="text-[10px] text-thistle-500 font-mono break-words">{JSON.stringify(rec.formFields)}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-royal-700/10 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-thistle-500 font-bold hover:text-royal-950">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-5 py-2 btn-royal font-bold rounded-xl">
            {saving ? 'Saving...' : 'Save Newsletter Channel'}
          </button>
        </div>
      </form>
    </Sheet>
  );
};