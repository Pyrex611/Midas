import React, { useEffect, useMemo, useState } from 'react';
import { contentAPI, townCrierAPI, getErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

interface StudioDraft {
  angle: string;
  subject: string;
  slug?: string;
  excerpt?: string;
  seoDescription?: string;
  body: string;
  history?: Array<{ subject: string; body: string }>;
}

interface FinalDraft {
  subject: string;
  slug: string;
  excerpt: string;
  seoDescription: string;
  body: string;
}

const REFINE_CHIPS = ['Sharpen hook', 'Add example', 'Tighten the draft', 'Make it concrete', 'Add sources'];

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export const ContentStudio: React.FC = () => {
  const { toast } = useToast();
  const [gongs, setGongs] = useState<any[]>([]);

  const [gongId, setGongId] = useState('');
  const [topic, setTopic] = useState('');
  const [keywords, setKeywords] = useState('');
  const [audience, setAudience] = useState('');
  const [tone, setTone] = useState('');
  const [targetWords, setTargetWords] = useState(1200);
  const [notes, setNotes] = useState('');

  const [generating, setGenerating] = useState(false);
  const [drafts, setDrafts] = useState<StudioDraft[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [refineOpenIndex, setRefineOpenIndex] = useState<number | null>(null);
  const [refiningIndex, setRefiningIndex] = useState<number | null>(null);
  const [refineInstruction, setRefineInstruction] = useState('');
  const [consolidateNote, setConsolidateNote] = useState('');
  const [consolidating, setConsolidating] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; completed?: number; total?: number } | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [finalDraft, setFinalDraft] = useState<FinalDraft | null>(null);
  const [claims, setClaims] = useState<string[]>([]);
  const [readiness, setReadiness] = useState<{ score: number; checks: Array<{ id: string; label: string; status: string; detail: string }> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [publicPath, setPublicPath] = useState<string | null>(null);

  useEffect(() => {
    townCrierAPI
      .getGongs()
      .then((res) => {
        const data = res.data;
        setGongs(Array.isArray(data) ? data : Array.isArray(data?.gongs) ? data.gongs : []);
      })
      .catch(() => {});
  }, []);

  const busy = generating || consolidating || refiningIndex !== null || saving || publishing;
  const selectedDrafts = useMemo(() => selected.map((index) => drafts[index]).filter(Boolean), [selected, drafts]);
  const canGenerate = topic.trim().length >= 3 && !busy;

  const handleGenerate = async () => {
    if (topic.trim().length < 3) {
      return toast.warning('Add a topic for the brief first', 'Topic Required');
    }
    setGenerating(true);
    setProgress(null);
    setActiveJobId(null);
    setFinalDraft(null);
    setClaims([]);
    setReadiness(null);
    setSavedId(null);
    setPublicPath(null);
    setSelected([]);
    try {
      const res = await contentAPI.portfolio(
        {
          gongId: gongId || undefined,
          topic: topic.trim(),
          audience: audience.trim() || undefined,
          tone: tone.trim() || undefined,
          keywords: keywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
          targetWords,
          notes: notes.trim() || undefined,
        },
        {
          onProgress: (job) => setProgress(job?.result?.progress || null),
          onStarted: (jobId) => setActiveJobId(jobId),
        }
      );
      const nextDrafts: StudioDraft[] = (res.data?.drafts || []).map((d: any) => ({
        angle: String(d.angle || 'Draft'),
        subject: String(d.subject || ''),
        slug: d.slug,
        excerpt: d.excerpt,
        seoDescription: d.seoDescription,
        body: String(d.body || ''),
      }));
      setDrafts(nextDrafts);
      if (res.data?.partial) {
        toast.info('Some angles could not be generated. You can refine or generate again.', 'Partial Portfolio');
      } else {
        toast.success('3 drafts plus an alternate opening and a condensed cut are ready.', 'Portfolio Ready');
      }
    } catch (err: any) {
      if (err?.cancelled) {
        toast.info('Generation cancelled. You can generate again whenever you are ready.', 'Cancelled');
      } else {
        toast.error(getErrorMessage(err, 'Could not generate drafts'), 'Generation Error');
      }
    } finally {
      setGenerating(false);
      setProgress(null);
      setActiveJobId(null);
    }
  };

  const cancelActiveJob = async () => {
    if (!activeJobId) return;
    try {
      await contentAPI.cancelJob(activeJobId);
    } catch {
      // The job may have finished just before the cancel arrived.
    }
  };

  const toggleSelected = (index: number) => {
    setSelected((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((a, b) => a - b)));
  };

  const handleRefine = async (index: number, instruction: string) => {
    const draft = drafts[index];
    if (!draft || !instruction.trim()) return;
    setRefiningIndex(index);
    try {
      const res = await contentAPI.refine({
        gongId: gongId || undefined,
        subject: draft.subject,
        body: draft.body,
        instruction: instruction.trim(),
      });
      setDrafts((prev) =>
        prev.map((item, i) =>
          i === index
            ? {
                ...item,
                subject: res.data?.subject || item.subject,
                body: res.data?.body || item.body,
                history: [...(item.history || []), { subject: item.subject, body: item.body }].slice(-5),
              }
            : item
        )
      );
      if (instruction.trim() !== refineInstruction.trim()) setRefineInstruction('');
      toast.success('Draft refined. The previous version is kept.', 'Refined');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not refine the draft'), 'Refine Error');
    } finally {
      setRefiningIndex(null);
    }
  };

  const restorePrevious = (index: number) => {
    const draft = drafts[index];
    const previous = draft?.history?.[draft.history.length - 1];
    if (!previous) return;
    setDrafts((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, subject: previous.subject, body: previous.body, history: (item.history || []).slice(0, -1) }
          : item
      )
    );
  };

  const handleConsolidate = async () => {
    if (selectedDrafts.length === 0) {
      return toast.warning('Tick at least one draft to consolidate', 'No Draft Selected');
    }
    setConsolidating(true);
    setProgress(null);
    setActiveJobId(null);
    setSavedId(null);
    setPublicPath(null);
    try {
      const res = await contentAPI.consolidate(
        {
          gongId: gongId || undefined,
          note: consolidateNote.trim() || undefined,
          drafts: selectedDrafts.map((d) => ({ subject: d.subject, body: d.body })),
        },
        {
          onProgress: (job) => setProgress(job?.result?.progress || null),
          onStarted: (jobId) => setActiveJobId(jobId),
        }
      );
      setFinalDraft(res.data?.draft || null);
      setClaims(Array.isArray(res.data?.claimsToVerify) ? res.data.claimsToVerify : []);
      setReadiness(res.data?.readiness || null);
      toast.success('Merged into one publish-ready draft. Review flagged claims before publishing.', 'Draft Consolidated');
    } catch (err: any) {
      if (err?.cancelled) {
        toast.info('Consolidation cancelled. Your drafts are untouched.', 'Cancelled');
      } else {
        toast.error(getErrorMessage(err, 'Could not consolidate drafts'), 'Consolidate Error');
      }
    } finally {
      setConsolidating(false);
      setProgress(null);
      setActiveJobId(null);
    }
  };

  const saveDraft = async (): Promise<string | null> => {
    if (!finalDraft) return null;
    if (savedId) return savedId;
    setSaving(true);
    try {
      const res = await townCrierAPI.createBroadcast({
        subject: finalDraft.subject.trim(),
        slug: finalDraft.slug.trim() || undefined,
        excerpt: finalDraft.excerpt.trim() || undefined,
        seoDescription: finalDraft.seoDescription.trim() || undefined,
        body: finalDraft.body.trim(),
        gongId: gongId || undefined,
        deliveryMode: 'WEB_ONLY',
        isPublicArchive: true,
      });
      const id = String(res.data?.id || '');
      setSavedId(id || null);
      toast.success('Essay saved as a draft in Town Crier.', 'Draft Saved');
      return id || null;
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not save the draft'), 'Save Error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const id = savedId || (await saveDraft());
      if (!id) return;
      const res = await townCrierAPI.publishBroadcast(id);
      setPublicPath(res.data?.publicPath || null);
      toast.success('Published to your public blog archive.', 'Published');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not publish the essay'), 'Publish Error');
    } finally {
      setPublishing(false);
    }
  };

  const field = 'w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl text-xs text-royal-950';

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-royal-950 tracking-tight">Content Studio</h1>
          <p className="text-xs text-thistle-500 mt-1">
            One brief, a small portfolio of drafts. Refine with chips, consolidate the strongest into a publish-ready article, then save or publish to your blog.
          </p>
        </div>
        {finalDraft && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={saveDraft} disabled={busy} className="px-4 py-2 bg-white border border-royal-700/12 text-royal-950 rounded-xl text-xs font-bold disabled:opacity-50">
              {saving ? 'Saving...' : savedId ? 'Draft Saved' : 'Save Draft'}
            </button>
            <button type="button" onClick={handlePublish} disabled={busy} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">
              {publishing ? 'Publishing...' : 'Publish to Blog'}
            </button>
          </div>
        )}
      </div>

      {publicPath && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-3">
          <span>Published. Your essay is live on the public archive.</span>
          <a href={publicPath} target="_blank" rel="noreferrer" className="font-bold underline">View live &rarr;</a>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-4 items-start">
        <section className="card-midas rounded-2xl p-5 space-y-3" aria-label="Brief">
          <div>
            <h2 className="text-sm font-black text-royal-950">Brief</h2>
            <p className="text-[11px] text-thistle-500">Grounds every draft in your knowledge base and voice persona.</p>
          </div>
          <div>
            <label htmlFor="studio-topic" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Topic</label>
            <textarea id="studio-topic" rows={2} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Cold email deliverability in 2027" className={field} />
          </div>
          <div>
            <label htmlFor="studio-keywords" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Target keywords</label>
            <input id="studio-keywords" type="text" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="deliverability, SPF DKIM DMARC" className={field} />
          </div>
          <div>
            <label htmlFor="studio-audience" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Audience</label>
            <input id="studio-audience" type="text" value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="B2B SaaS founders" className={field} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="studio-tone" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Tone</label>
              <input id="studio-tone" type="text" value={tone} onChange={(e) => setTone(e.target.value)} placeholder="Practical, calm" className={field} />
            </div>
            <div>
              <label htmlFor="studio-words" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Length (words)</label>
              <input id="studio-words" type="number" min={600} max={2500} step={100} value={targetWords} onChange={(e) => setTargetWords(Number(e.target.value) || 1200)} className={field} />
            </div>
          </div>
          <div>
            <label htmlFor="studio-channel" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Newsletter channel</label>
            <select id="studio-channel" value={gongId} onChange={(e) => setGongId(e.target.value)} className={field}>
              <option value="">Workspace default</option>
              {gongs.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="studio-notes" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Notes for the writer</label>
            <textarea id="studio-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Facts to emphasize, examples to include, things to avoid" className={field} />
          </div>
          <button type="button" onClick={handleGenerate} disabled={!canGenerate} className="w-full px-4 py-2 btn-royal rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Icons.Sparkles className="text-gold-300" />
            <span>{generating ? 'Writing 5 drafts...' : 'Generate draft portfolio (5 credits)'}</span>
          </button>
        </section>

        <div className="space-y-4">
          {drafts.length === 0 && !generating && (
            <div className="card-midas rounded-2xl p-8 text-center text-xs text-thistle-500 space-y-1">
              <p className="font-bold text-royal-950">No drafts yet</p>
              <p>Fill in the brief and generate a portfolio: three drafts plus an alternate opening and a condensed cut.</p>
            </div>
          )}

          {generating && (
            <div role="status" className="card-midas rounded-2xl p-8 text-center text-xs text-thistle-500 space-y-3">
              <p>
                {progress
                  ? `${progress.stage}${progress.total ? ` (${progress.completed ?? 0}/${progress.total})` : ''}...`
                  : 'Writing three angles plus an alternate opening and a condensed cut. This can take up to a minute.'}
              </p>
              {activeJobId && (
                <button
                  type="button"
                  onClick={cancelActiveJob}
                  className="px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950"
                >
                  Cancel generation
                </button>
              )}
            </div>
          )}

          {drafts.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-royal-950">Draft portfolio</h2>
                  <p className="text-[11px] text-thistle-500">Tick the drafts to keep, refine any draft with a chip or your own note, then consolidate.</p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-thistle-100 text-royal-800 border border-royal-700/10">
                  {selected.length} selected
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {drafts.slice(0, 3).map((draft, index) => {
                  const isSelected = selected.includes(index);
                  const isRefineOpen = refineOpenIndex === index;
                  return (
                    <article
                      key={`${draft.angle}-${index}`}
                      className={`rounded-2xl border bg-white p-4 space-y-2 text-xs ${isSelected ? 'border-royal-700 shadow-xs' : 'border-royal-700/10'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSelected(index)}
                          aria-pressed={isSelected}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isSelected ? 'bg-royal-700 text-white border-royal-700' : 'bg-thistle-50 text-royal-800 border-royal-700/10'}`}
                        >
                          {isSelected ? 'Kept' : 'Keep'} · {draft.angle}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRefineOpenIndex(isRefineOpen ? null : index)}
                          aria-expanded={isRefineOpen}
                          className="text-[10px] font-bold text-royal-700 underline"
                        >
                          Refine
                        </button>
                      </div>
                      <h3 className="text-[13px] font-black text-royal-950 leading-snug">{draft.subject}</h3>
                      <p className="text-[11.5px] text-thistle-600 leading-relaxed line-clamp-3">{draft.excerpt || draft.body.slice(0, 220)}</p>
                      <p className="text-[10px] text-thistle-500">{wordCount(draft.body)} words · {draft.history?.length ? `${draft.history.length} earlier version(s)` : 'first version'}</p>
                      {isRefineOpen && (
                        <div className="space-y-2 pt-1">
                          <div className="flex flex-wrap gap-1.5">
                            {REFINE_CHIPS.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                disabled={busy}
                                onClick={() => handleRefine(index, chip)}
                                className="px-2 py-1 rounded-lg border border-royal-700/10 bg-thistle-50 text-[10px] font-bold text-royal-800 hover:bg-thistle-100 disabled:opacity-50"
                              >
                                {chip}
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] text-thistle-500">Or describe the change below.</p>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {drafts.length > 3 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {drafts.slice(3).map((draft, offset) => {
                    const index = offset + 3;
                    const isSelected = selected.includes(index);
                    return (
                      <article key={`${draft.angle}-${index}`} className={`rounded-2xl border bg-white p-3.5 space-y-1.5 text-xs ${isSelected ? 'border-royal-700 shadow-xs' : 'border-royal-700/10'}`}>
                        <button
                          type="button"
                          onClick={() => toggleSelected(index)}
                          aria-pressed={isSelected}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isSelected ? 'bg-royal-700 text-white border-royal-700' : 'bg-thistle-50 text-royal-800 border-royal-700/10'}`}
                        >
                          {isSelected ? 'Kept' : 'Keep'} · {draft.angle}
                        </button>
                        <h3 className="text-[12px] font-black text-royal-950">{draft.subject}</h3>
                        <p className="text-[11px] text-thistle-600 line-clamp-2">{draft.excerpt || draft.body.slice(0, 180)}</p>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="rounded-2xl border border-royal-700/10 bg-thistle-50/70 p-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="studio-refine-note" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Refine the first kept draft with your own note</label>
                    <input
                      id="studio-refine-note"
                      type="text"
                      value={refineInstruction}
                      onChange={(e) => setRefineInstruction(e.target.value)}
                      placeholder="e.g. Focus on founders who send fewer than 500 emails a day"
                      className={field}
                    />
                  </div>
                  <div>
                    <label htmlFor="studio-consolidate-note" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Consolidation note</label>
                    <input
                      id="studio-consolidate-note"
                      type="text"
                      value={consolidateNote}
                      onChange={(e) => setConsolidateNote(e.target.value)}
                      placeholder="Keep the checklist structure and the verified examples"
                      className={field}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={busy || selected.length === 0 || refineInstruction.trim().length < 3}
                    onClick={() => handleRefine(selected[0], refineInstruction)}
                    className="px-4 py-2 bg-white border border-royal-700/12 text-royal-950 rounded-xl font-bold disabled:opacity-50"
                  >
                    {refiningIndex === selected[0] && selected.length > 0 ? 'Refining...' : 'Apply note to first kept draft (1 credit)'}
                  </button>
                  <button
                    type="button"
                    disabled={busy || selected.length === 0}
                    onClick={handleConsolidate}
                    className="px-4 py-2 btn-royal rounded-xl font-bold disabled:opacity-50"
                  >
                    {consolidating ? 'Consolidating...' : `Consolidate ${selected.length} kept draft(s) (2 credits)`}
                  </button>
                </div>
                {consolidating && (
                  <div role="status" className="flex flex-wrap items-center gap-2 text-[11px] text-thistle-500">
                    <span>{progress ? `${progress.stage}...` : 'Consolidating...'}</span>
                    {activeJobId && (
                      <button type="button" onClick={cancelActiveJob} className="font-bold text-royal-800 underline">Cancel</button>
                    )}
                  </div>
                )}
                <p className="text-[11px] text-thistle-500">
                  Consolidation merges the kept drafts and flags any number or claim that is not backed by your knowledge base for review before publishing.
                </p>
              </div>
            </>
          )}

          {finalDraft && (
            <section className="card-midas rounded-2xl p-5 space-y-3 text-xs" aria-label="Consolidated draft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black text-royal-950">Publish-ready draft</h2>
                {savedId && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Saved as draft</span>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="studio-final-subject" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Title</label>
                  <input id="studio-final-subject" type="text" value={finalDraft.subject} onChange={(e) => setFinalDraft({ ...finalDraft, subject: e.target.value })} className={field} />
                </div>
                <div>
                  <label htmlFor="studio-final-slug" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Web slug</label>
                  <input id="studio-final-slug" type="text" value={finalDraft.slug} onChange={(e) => setFinalDraft({ ...finalDraft, slug: e.target.value })} className={`${field} font-mono`} />
                </div>
              </div>
              <div>
                <label htmlFor="studio-final-excerpt" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Excerpt</label>
                <input id="studio-final-excerpt" type="text" value={finalDraft.excerpt} onChange={(e) => setFinalDraft({ ...finalDraft, excerpt: e.target.value })} className={field} />
              </div>
              <div>
                <label htmlFor="studio-final-body" className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Body</label>
                <textarea id="studio-final-body" rows={12} value={finalDraft.body} onChange={(e) => setFinalDraft({ ...finalDraft, body: e.target.value })} className={`${field} font-mono leading-relaxed`} />
              </div>
              {readiness && (
                <div className="p-3 rounded-xl border border-royal-700/10 bg-thistle-50/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-royal-950">Publish readiness</p>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${readiness.score >= 80 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      {readiness.score}%
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {readiness.checks.map((check) => (
                      <li key={check.id} className="flex items-start gap-2">
                        {check.status === 'pass' ? (
                          <Icons.CheckCircle className="text-emerald-600 mt-0.5" />
                        ) : (
                          <Icons.Warning className="text-amber-600 mt-0.5" />
                        )}
                        <span>
                          <span className="font-bold text-royal-950">{check.label}:</span> <span className="text-thistle-600">{check.detail}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {claims.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
                  <p className="font-bold">Review these claims before publishing:</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {claims.map((claim) => (
                      <li key={claim}>{claim}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
