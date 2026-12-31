import React, { useState, useEffect } from 'react';
import { Sheet } from '../../common/Sheet';
import { TokenTextarea } from '../../common/TokenTextarea';
import { townCrierAPI, knowledgeAPI, getErrorMessage } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { Link } from 'react-router-dom';
import { Icons } from '../../../lib/icons';

interface TownCrierComposerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  gongs?: any[];
}

export const TownCrierComposerDrawer: React.FC<TownCrierComposerDrawerProps> = ({
  isOpen,
  onClose,
  onSuccess,
  gongs = [],
}) => {
  const { toast } = useToast();
  const [broadcastSubject, setBroadcastSubject] = useState('');
  const [broadcastSlug, setBroadcastSlug] = useState('');
  const [broadcastExcerpt, setBroadcastExcerpt] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'EMAIL_AND_WEB' | 'WEB_ONLY'>('EMAIL_AND_WEB');
  const [scheduledFor, setScheduledFor] = useState('');

  const [selectedGongId, setSelectedGongId] = useState('');
  const [selectedKbId, setSelectedKbId] = useState('');
  const [knowledgeBases, setKnowledgeBases] = useState<any[]>([]);
  const [templateStyle, setTemplateStyle] = useState<'card' | 'editorial' | 'minimal' | 'plain'>('card');
  const [broadcastTagFilter, setBroadcastTagFilter] = useState('');
  const [isPublicArchive, setIsPublicArchive] = useState(true);

  // AI Personal Newsletter Writer (3 Variants + Anti-Slop)
  const [aiWriterOpen, setAiWriterOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState('');
  const [aiGoal, setAiGoal] = useState('');
  const [aiVariants, setAiVariants] = useState<any[]>([]);
  const [generatingVariants, setGeneratingVariants] = useState(false);

  const [sendingPreview, setSendingPreview] = useState(false);
  const [savingBroadcast, setSavingBroadcast] = useState(false);

  useEffect(() => {
    if (isOpen) {
      knowledgeAPI
        .listBases()
        .then((res) => setKnowledgeBases(res.data || []))
        .catch(() => {});
    }
  }, [isOpen]);

  const activeGong = gongs.find((g) => g.id === selectedGongId);

  const handleGenerateAiVariants = async () => {
    if (!aiTopic.trim()) return toast.warning('Enter a topic or idea first', 'Topic Required');
    setGeneratingVariants(true);
    try {
      const res = await townCrierAPI.generateBroadcastVariants({
        gongId: selectedGongId || undefined,
        topic: aiTopic.trim(),
        goal: aiGoal.trim() || undefined,
        contentType: deliveryMode === 'WEB_ONLY' ? 'editorial_essay' : 'personal_newsletter',
        count: 3,
      });
      setAiVariants(res.data?.variants || []);
      toast.success('Generated 3 Anti-Slop variants grounded in your Voice & KB', '3 Drafts Ready');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not synthesize newsletter variants'), 'AI Studio Error');
    } finally {
      setGeneratingVariants(false);
    }
  };

  const applyVariant = (v: any) => {
    setBroadcastSubject(v.subject || '');
    setBroadcastSlug(v.slug || '');
    setBroadcastExcerpt(v.excerpt || '');
    setSeoDescription(v.seoDescription || '');
    setBroadcastBody(v.body || '');
    setAiWriterOpen(false);
    toast.info(`Loaded "${v.angle}" draft into editor`, 'Draft Loaded');
  };

  const handleSendTestPreview = async () => {
    if (!broadcastSubject.trim() || !broadcastBody.trim()) {
      return toast.warning('Add a subject and body before sending a preview', 'Validation');
    }
    setSendingPreview(true);
    try {
      const res = await townCrierAPI.sendTestPreview({
        subject: broadcastSubject.trim(),
        body: broadcastBody.trim(),
        templateStyle,
        gongId: selectedGongId || undefined,
        gongName: activeGong?.name,
      });
      toast.success(`Preview dispatched to ${res.data.to} via ${res.data.via}`, 'Preview Sent');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to send test preview'), 'Preview Error');
    } finally {
      setSendingPreview(false);
    }
  };

  const handleCreateBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastSubject.trim() || !broadcastBody.trim()) return;

    setSavingBroadcast(true);
    try {
      await townCrierAPI.createBroadcast({
        subject: broadcastSubject.trim(),
        slug: broadcastSlug.trim() || undefined,
        excerpt: broadcastExcerpt.trim() || undefined,
        seoDescription: seoDescription.trim() || undefined,
        coverImageUrl: coverImageUrl.trim() || undefined,
        body: broadcastBody.trim(),
        gongId: selectedGongId || undefined,
        knowledgeBaseId: selectedKbId || undefined,
        tagFilter: broadcastTagFilter.trim() || undefined,
        templateStyle,
        deliveryMode,
        scheduledFor: deliveryMode === 'EMAIL_AND_WEB' && scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
        isPublicArchive: deliveryMode === 'WEB_ONLY' ? true : isPublicArchive,
      });
      toast.success(
        deliveryMode === 'WEB_ONLY'
          ? 'Web essay saved as a draft. Use Publish to Web in Town Crier when it is ready.'
          : scheduledFor
          ? 'Broadcast scheduled!'
          : 'Broadcast created as Draft',
        'Saved'
      );
      setBroadcastSubject('');
      setBroadcastSlug('');
      setBroadcastExcerpt('');
      setSeoDescription('');
      setCoverImageUrl('');
      setBroadcastBody('');
      setScheduledFor('');
      setDeliveryMode('EMAIL_AND_WEB');
      setSelectedGongId('');
      setSelectedKbId('');
      setBroadcastTagFilter('');
      setTemplateStyle('card');
      setIsPublicArchive(true);
      onClose();
      onSuccess();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not create broadcast'), 'Error');
    } finally {
      setSavingBroadcast(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="Personal Newsletter & Editorial Issue Studio"
      description="Write, synthesize 3 Anti-Slop AI variants, publish web-only essays, or schedule subscriber email blasts."
      width="xl"
    >
      <form onSubmit={handleCreateBroadcast} className="space-y-4 text-xs">
        {/* Delivery Mode Switcher: Email+Web vs Web-Only Essay */}
        <div className="flex p-1 bg-thistle-100 border border-royal-700/10 rounded-xl gap-1">
          <button
            type="button"
            onClick={() => setDeliveryMode('EMAIL_AND_WEB')}
            className={`flex-1 py-2 font-bold rounded-lg transition-colors ${
              deliveryMode === 'EMAIL_AND_WEB' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'
            }`}
          >
            Send Email + Publish Web Archive
          </button>
          <button
            type="button"
            onClick={() => { setDeliveryMode('WEB_ONLY'); setTemplateStyle('editorial'); setIsPublicArchive(true); }}
            className={`flex-1 py-2 font-bold rounded-lg transition-colors ${
              deliveryMode === 'WEB_ONLY' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'
            }`}
          >
            Web-Only Personal Essay / Blog
          </button>
        </div>

        {/* AI 3-Variant Editorial Writer */}
        <div className="p-3.5 bg-thistle-50/80 border border-royal-700/10 rounded-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-black text-royal-950 flex items-center gap-1.5">
                <Icons.Sparkles className="text-gold-600" />
                <span>AI Issue Writer (Internal Anti-Slop Ops Skill)</span>
              </span>
              <p className="text-[11px] text-thistle-500">Generates 3 tonal angles grounded in your Knowledge Base &amp; Voice Persona.</p>
            </div>
            <button
              type="button"
              onClick={() => setAiWriterOpen((p) => !p)}
              className="px-3 py-1 bg-white border border-royal-700/10 rounded-lg font-bold text-royal-800"
            >
              {aiWriterOpen ? 'Hide Writer' : 'Draft with AI'}
            </button>
          </div>

          {aiWriterOpen && (
            <div className="space-y-2.5 pt-2 border-t border-royal-700/10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="Topic * (e.g. Why we replaced legacy forms with website signup modals)"
                  className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg"
                />
                <input
                  type="text"
                  value={aiGoal}
                  onChange={(e) => setAiGoal(e.target.value)}
                  placeholder="Goal (optional, e.g. invite replies or demo)"
                  className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={generatingVariants}
                onClick={handleGenerateAiVariants}
                className="px-4 py-1.5 btn-royal rounded-lg font-bold"
              >
                {generatingVariants ? 'Synthesizing 3 Anti-Slop Variants...' : 'Generate 3 Variants'}
              </button>

              {aiVariants.length > 0 && (
                <div className="grid grid-cols-1 gap-2 pt-2">
                  {aiVariants.map((v, i) => (
                    <div key={i} className="p-3 bg-white border border-royal-700/10 rounded-xl space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-black uppercase text-royal-700">{v.angle}</span>
                        <button type="button" onClick={() => applyVariant(v)} className="px-2.5 py-0.5 btn-royal rounded-md text-[10px] font-bold">
                          Load Into Editor
                        </button>
                      </div>
                      <p className="font-bold text-royal-950">{v.subject}</p>
                      <p className="text-[11px] text-thistle-500 line-clamp-2">{v.body}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Target Newsletter Channel</label>
            <select
              value={selectedGongId}
              onChange={(e) => setSelectedGongId(e.target.value)}
              className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold text-royal-950 focus:outline-none focus:border-gold-500"
            >
              <option value="">-- All Active Subscribers --</option>
              {gongs.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} (/{g.slug} · {g.cadence?.toUpperCase() || 'WEEKLY'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Knowledge Base Override</label>
            <select
              value={selectedKbId}
              onChange={(e) => setSelectedKbId(e.target.value)}
              className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold text-royal-950 focus:outline-none focus:border-gold-500"
            >
              <option value="">-- Channel / Workspace Default --</option>
              {knowledgeBases.map((kb) => (
                <option key={kb.id} value={kb.id}>
                  {kb.name} ({kb.resources?.length || 0} resources)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-royal-700/10 bg-thistle-50/70 p-3 text-xs">
          <div>
            <p className="font-bold text-royal-950">Artifacts &amp; Attachment Files</p>
            <p className="text-[11px] text-thistle-500 mt-0.5">Manage smart links and attachments for this newsletter in Settings.</p>
          </div>
          <Link
            to={selectedGongId ? `/profile?tab=artifacts&gongId=${encodeURIComponent(selectedGongId)}` : '/profile?tab=artifacts'}
            className="px-3 py-1.5 btn-royal rounded-lg font-bold text-[11px] whitespace-nowrap"
          >
            Manage newsletter artifacts
          </Link>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">
            Email Layout Design
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ['card', 'Card Envelope', 'Centered 580px rounded box'],
              ['editorial', 'Editorial', 'Substack/Beehiiv publication'],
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

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Issue Title / Subject Line *</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={broadcastSubject}
              onChange={(e) => setBroadcastSubject(e.target.value)}
              placeholder="e.g. Issue #42: Why We Built Website Signup Modals"
              required
              className="flex-1 px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-medium focus:outline-none focus:border-gold-500"
            />
            <button
              type="button"
              onClick={handleSendTestPreview}
              disabled={sendingPreview}
              className="px-3.5 py-2 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5"
            >
              <Icons.Send className="text-gold-600" />
              <span>{sendingPreview ? 'Sending...' : 'Send Preview to Me'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Friendly URL Slug (Optional)</label>
            <input
              type="text"
              value={broadcastSlug}
              onChange={(e) => setBroadcastSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="why-we-built-signup-modals"
              className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Cover Image URL (Optional)</label>
            <input
              type="url"
              value={coverImageUrl}
              onChange={(e) => setCoverImageUrl(e.target.value)}
              placeholder="https://cdn.example.com/issue-cover.png"
              className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]"
            />
          </div>
          <input
            type="text"
            value={broadcastExcerpt}
            onChange={(e) => setBroadcastExcerpt(e.target.value)}
            placeholder="Short Archive Excerpt (Optional)"
            className="px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px]"
          />
          <input
            type="text"
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            placeholder="SEO Meta Description (<155 chars, Optional)"
            className="px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px]"
          />
        </div>

        {deliveryMode === 'EMAIL_AND_WEB' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Tag Filter (Optional)</label>
              <input
                type="text"
                value={broadcastTagFilter}
                onChange={(e) => setBroadcastTagFilter(e.target.value)}
                placeholder="vip, founders"
                className="w-full px-3.5 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Schedule Send (Optional)</label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px]"
              />
            </div>
            <label className="flex items-center gap-2 pt-4 cursor-pointer font-semibold text-royal-950">
              <input
                type="checkbox"
                checked={isPublicArchive}
                onChange={(e) => setIsPublicArchive(e.target.checked)}
                className="rounded border-thistle-400 text-royal-700"
              />
              <span>Publish to Web Archive</span>
            </label>
          </div>
        )}

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">
            Issue Body (Variables, Conditional {'{{#if}}'}, Message variations &amp; {'{{artifact:slug}}'} Enabled)
          </label>
          <TokenTextarea
            rows={9}
            value={broadcastBody}
            onChange={setBroadcastBody}
            gongId={selectedGongId || undefined}
            gongName={activeGong?.name || 'Newsletter'}
            placeholder="Write your newsletter or essay here... Type {{ to autocomplete tokens or artifacts."
            required
          />
        </div>

        <div className="pt-3 border-t border-royal-700/10 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 font-bold text-thistle-500 hover:text-royal-950">
            Cancel
          </button>
          <button type="submit" disabled={savingBroadcast} className="px-5 py-2 btn-royal font-bold rounded-xl">
            {savingBroadcast
              ? 'Saving...'
              : deliveryMode === 'WEB_ONLY'
              ? 'Save Web Essay Draft'
              : scheduledFor
              ? 'Schedule Broadcast'
              : 'Save Broadcast Draft'}
          </button>
        </div>
      </form>
    </Sheet>
  );
};