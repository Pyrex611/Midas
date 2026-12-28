import React, { useState } from 'react';
import { campaignAPI, getErrorMessage } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { DeliverabilityGrader } from '../DeliverabilityGrader';
import { SpintaxSimulator } from '../SpintaxSimulator';
import { Dialog } from '../../common/Dialog';
import { normalizeEmailBody } from '../../../lib/emailFormat';
import { Link } from 'react-router-dom';
import { Icons } from '../../../lib/icons';

interface CampaignDraftsTabProps {
  campaignId: string;
  drafts: any[];
  canEdit: boolean;
  onGenerateAiDraft: () => void;
  onGeneratePortfolio?: () => void;
  generatingPortfolio?: boolean;
  onOpenCustomDraftModal: () => void;
  onEditDraft: (draft: any) => void;
  onDeleteDraft: (draftId: string) => void;
  generatingDraft: boolean;
}

export const CampaignDraftsTab: React.FC<CampaignDraftsTabProps> = ({
  campaignId,
  drafts,
  canEdit,
  onGenerateAiDraft,
  onOpenCustomDraftModal,
  onEditDraft,
  onDeleteDraft,
  generatingDraft,
  onGeneratePortfolio,
  generatingPortfolio,
}) => {
  const { toast } = useToast();
  const [previewingDraftId, setPreviewingDraftId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<any | null>(null);
  const [tool, setTool] = useState<{ kind: 'audit' | 'spin'; draft: any } | null>(null);

  const handleSendPreview = async (draft: any) => {
    setPreviewingDraftId(draft.id);
    try {
      const res = await campaignAPI.sendDraftPreview(campaignId, {
        subject: draft.subject,
        body: draft.body,
      });
      toast.success(`Test preview sent to ${res.data.to} via ${res.data.via}`, 'Preview Sent');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not send preview email'), 'Preview Error');
    } finally {
      setPreviewingDraftId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-royal-700/10 bg-white p-4">
        <div>
          <h3 className="text-sm font-black text-royal-950 tracking-tight">Artifacts &amp; Smart Links</h3>
          <p className="text-[11px] text-thistle-500 mt-0.5">Hosted pages, files, and tracked links for this campaign live in Settings.</p>
        </div>
        <Link
          to={`/profile?tab=artifacts&campaignId=${encodeURIComponent(campaignId)}`}
          className="px-3 py-1.5 btn-royal rounded-lg font-bold text-[11px] whitespace-nowrap"
        >
          Manage campaign artifacts
        </Link>
      </div>

      <div className="flex justify-between items-center pb-3 border-b border-royal-700/10">
        <h3 className="text-xs font-bold text-thistle-500 uppercase tracking-wider">Copywriting Variations ({drafts.length})</h3>
        {canEdit && (
          <div className="flex gap-2">
            {onGeneratePortfolio && (
              <button
                type="button"
                onClick={onGeneratePortfolio}
                disabled={generatingPortfolio}
                className="px-3.5 py-1.5 btn-royal text-xs font-bold rounded-xl flex items-center gap-1.5"
              >
                <Icons.Sparkles className="text-gold-300" />
                <span>{generatingPortfolio ? 'Building Portfolio...' : 'Generate Adaptive Portfolio'}</span>
              </button>
            )}
            <button
              onClick={onGenerateAiDraft}
              disabled={generatingDraft}
              className="px-3.5 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 text-xs font-bold rounded-xl flex items-center gap-1.5"
            >
              <span>{generatingDraft ? 'Synthesizing...' : 'Single AI Draft'}</span>
            </button>
            <button
              onClick={onOpenCustomDraftModal}
              className="px-3.5 py-1.5 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 text-xs font-bold rounded-xl glow-gold-hover flex items-center gap-1.5"
            >
              <Icons.Plus className="text-gold-600" />
              <span>Custom Draft</span>
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {drafts.map((draft: any) => (
          <div key={draft.id} className="p-5 card-midas rounded-2xl space-y-4">
            <div className="flex justify-between items-start gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-thistle-100 text-royal-800 border border-royal-700/10">
                  {draft.tone} ({draft.useCase}{draft.stepNumber ? ` #${draft.stepNumber}` : ''})
                </span>
                {draft.personalizationTier && (
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-royal-700 text-gold-300">
                    {draft.personalizationTier} TIER
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => handleSendPreview(draft)}
                  disabled={previewingDraftId === draft.id}
                  className="text-royal-700 hover:underline flex items-center gap-1"
                >
                  <Icons.Send className="text-gold-600 text-[12px]" />
                  <span>{previewingDraftId === draft.id ? 'Sending...' : 'Preview to Me'}</span>
                </button>
                {canEdit && (
                  <>
                    <button onClick={() => onEditDraft(draft)} className="text-royal-700 hover:underline">
                      Edit
                    </button>
                    <button onClick={() => onDeleteDraft(draft.id)} className="text-rose-600 hover:underline">
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>

            <button type="button" onClick={() => setViewing(draft)} className="block w-full text-left space-y-1 group" aria-label={`Open draft: ${draft.subject}`}>
              <h4 className="text-sm font-bold text-royal-950 group-hover:underline">{draft.subject}</h4>
              <p className="text-xs text-royal-950/75 whitespace-pre-wrap font-sans line-clamp-4">{normalizeEmailBody(draft.body)}</p>
            </button>

            <div className="p-2.5 bg-thistle-50/80 border border-royal-700/10 rounded-xl flex items-center justify-between text-[11px] text-thistle-500">
              <div>Sent: <strong className="text-royal-950">{draft.sentCount || 0}</strong></div>
              <div>Opens: <strong className="text-royal-700">{draft.openCount || 0} ({draft.openRate || 0}%)</strong></div>
              <div>Clicks: <strong className="text-royal-600">{draft.clickCount || 0} ({draft.clickRate || 0}%)</strong></div>
              <div>Replies: <strong className="text-emerald-700">{draft.replyCount || 0} ({draft.replyRate || 0}%)</strong></div>
            </div>

            <div className="flex flex-wrap gap-2 pt-3 border-t border-royal-700/10">
              <button type="button" onClick={() => setTool({ kind: 'audit', draft })} className="px-3 py-1.5 rounded-xl bg-white border border-royal-700/10 text-[11px] font-bold text-royal-950 hover:bg-thistle-50">Audit deliverability</button>
              <button type="button" onClick={() => setTool({ kind: 'spin', draft })} className="px-3 py-1.5 rounded-xl bg-royal-950 text-gold-300 border border-royal-700/10 text-[11px] font-bold hover:bg-royal-800">Spin 3 permutations</button>
            </div>
          </div>
        ))}
      </div>

      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.subject || 'Draft'}
        wide
        leading={canEdit && viewing ? (
          <button type="button" onClick={() => { const d = viewing; setViewing(null); onEditDraft(d); }} aria-label="Edit this draft" title="Edit this draft" className="p-1.5 rounded-lg border border-royal-700/10 text-royal-800 hover:bg-thistle-100">
            <i className="lni lni-pencil" aria-hidden="true" />
          </button>
        ) : undefined}
      >
        <p className="text-sm text-royal-950 whitespace-pre-wrap font-sans leading-relaxed">{viewing ? normalizeEmailBody(viewing.body) : ''}</p>
      </Dialog>

      <Dialog open={!!tool} onClose={() => setTool(null)} title={tool?.kind === 'audit' ? 'Deliverability audit' : 'Message variations'} wide>
        {tool?.kind === 'audit' && <DeliverabilityGrader autoRun campaignId={campaignId} subject={tool.draft.subject} body={tool.draft.body} />}
        {tool?.kind === 'spin' && <SpintaxSimulator autoRun subject={tool.draft.subject} body={tool.draft.body} />}
      </Dialog>
    </div>
  );
};