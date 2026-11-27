import React, { useState, useEffect } from 'react';
import { Sheet } from '../../common/Sheet';
import { TokenTextarea } from '../../common/TokenTextarea';
import { townCrierAPI, knowledgeAPI, getErrorMessage } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { ArtifactsPanel } from '../../artifacts/ArtifactsPanel';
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
  const [broadcastBody, setBroadcastBody] = useState('');
  const [selectedGongId, setSelectedGongId] = useState('');
  const [selectedKbId, setSelectedKbId] = useState('');
  const [knowledgeBases, setKnowledgeBases] = useState<any[]>([]);
  const [templateStyle, setTemplateStyle] = useState<'card' | 'editorial' | 'minimal' | 'plain'>('card');
  const [broadcastTagFilter, setBroadcastTagFilter] = useState('');
  const [isPublicArchive, setIsPublicArchive] = useState(true);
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
        body: broadcastBody.trim(),
        gongId: selectedGongId || undefined,
        knowledgeBaseId: selectedKbId || undefined,
        tagFilter: broadcastTagFilter.trim() || undefined,
        templateStyle,
        isPublicArchive,
      });
      toast.success('Broadcast created as Draft', 'Saved');
      setBroadcastSubject('');
      setBroadcastBody('');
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
      title="Compose Newsletter Broadcast"
      description="Stage a newsletter edition. Dispatched via paced 5-send batches to protect domain reputation."
      width="xl"
    >
      <form onSubmit={handleCreateBroadcast} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Target Newsletter Channel</label>
            <select
              value={selectedGongId}
              onChange={(e) => setSelectedGongId(e.target.value)}
              className="w-full px-3.5 py-2 bg-thistle-50 border border-gold-500/40 rounded-xl font-bold text-royal-950 focus:outline-none focus:border-gold-500"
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
              className="w-full px-3.5 py-2 bg-thistle-50 border border-gold-500/40 rounded-xl font-semibold text-royal-950 focus:outline-none focus:border-gold-500"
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

        <ArtifactsPanel gongId={selectedGongId || undefined} compact />

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">
            Email Layout Design (Card Enabled by Default)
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
                    : 'border-gold-500/35 bg-white hover:bg-thistle-50 text-royal-800'
                }`}
              >
                <p className="text-xs">{label}</p>
                <p className="text-[10px] text-thistle-500 font-normal mt-0.5">{desc}</p>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Broadcast Subject Line *</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={broadcastSubject}
              onChange={(e) => setBroadcastSubject(e.target.value)}
              placeholder="e.g. Issue #42: Scaling Outbound Infrastructure"
              required
              className="flex-1 px-3.5 py-2 bg-thistle-50 border border-gold-500/40 rounded-xl font-medium focus:outline-none focus:border-gold-500"
            />
            <button
              type="button"
              onClick={handleSendTestPreview}
              disabled={sendingPreview}
              className="px-3.5 py-2 bg-white hover:bg-thistle-100 border border-gold-500/40 text-royal-800 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5"
            >
              <Icons.Send className="text-gold-600" />
              <span>{sendingPreview ? 'Sending...' : 'Send Preview to Me'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Subscriber Tag Filter (Optional)</label>
            <input
              type="text"
              value={broadcastTagFilter}
              onChange={(e) => setBroadcastTagFilter(e.target.value)}
              placeholder="e.g. vip, webflow (blank for all subscribers)"
              className="w-full px-3.5 py-2 bg-thistle-50 border border-gold-500/40 rounded-xl font-mono text-[11px] focus:outline-none focus:border-gold-500"
            />
          </div>
          <label className="flex items-center gap-2 pt-4 cursor-pointer font-semibold text-royal-950">
            <input
              type="checkbox"
              checked={isPublicArchive}
              onChange={(e) => setIsPublicArchive(e.target.checked)}
              className="rounded border-thistle-400 text-royal-700"
            />
            <span>Include in Public Newsletter Web Archive</span>
          </label>
        </div>

        <div>
          <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">
            Newsletter Body (Mustache, Spintax &amp; {'{{artifact:slug}}'} Enabled)
          </label>
          <TokenTextarea
            rows={10}
            value={broadcastBody}
            onChange={setBroadcastBody}
            gongId={selectedGongId || undefined}
            gongName={activeGong?.name || 'Newsletter'}
            placeholder="Write your newsletter edition here... Type {{ to autocomplete tokens or artifacts."
            required
          />
        </div>

        <div className="pt-3 border-t border-gold-500/35 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 font-bold text-thistle-500 hover:text-royal-950">
            Cancel
          </button>
          <button type="submit" disabled={savingBroadcast} className="px-5 py-2 btn-royal font-bold rounded-xl">
            {savingBroadcast ? 'Saving Draft...' : 'Save Broadcast Draft'}
          </button>
        </div>
      </form>
    </Sheet>
  );
};