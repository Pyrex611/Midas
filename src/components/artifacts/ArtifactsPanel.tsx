import React, { useEffect, useMemo, useRef, useState } from 'react';
import { artifactAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Dialog } from '../common/Dialog';
import { Icons } from '../../lib/icons';

interface ArtifactsPanelProps {
  campaignId?: string;
  gongId?: string;
  broadcastId?: string;
  canEdit?: boolean;
}

interface UsageInfo {
  used: number;
  limit: number;
  remaining: number;
  maxFileSizeMb: number;
  maxAttachmentSizeMb: number;
  plan: string;
  displayName: string;
  isAdmin?: boolean;
  unlimited?: boolean;
}

const MAX_INLINE_BYTES = 4 * 1024 * 1024;

const PLAN_LADDER = [
  { tier: 'Scout', count: 1, sizeMb: 10 },
  { tier: 'Chief', count: 10, sizeMb: 50 },
  { tier: 'Syndicate', count: 50, sizeMb: 100 },
];

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function artifactLabel(a: any): string {
  if (a.mode === 'ADAPTIVE' || a.kind === 'TEMPLATE') return 'PAGE';
  if (a.kind === 'FILE') {
    const ext = String(a.mimeType || '').split('/')[1] || String(a.url || '').split('?')[0].split('.').pop() || 'FILE';
    return ext.slice(0, 4).toUpperCase();
  }
  return a.type === 'IMAGE' ? 'IMG' : 'LINK';
}

function artifactTypeClass(a: any): string {
  if (a.mode === 'ADAPTIVE' || a.kind === 'TEMPLATE') return 'bg-indigo-50 text-indigo-700';
  if (a.kind !== 'FILE') return 'bg-gold-100 text-amber-800';
  if (String(a.mimeType || '').startsWith('image/')) return 'bg-sky-50 text-sky-700';
  if (String(a.mimeType || '').startsWith('video/')) return 'bg-indigo-50 text-indigo-700';
  if (a.mimeType === 'application/pdf') return 'bg-rose-50 text-rose-700';
  return 'bg-emerald-50 text-emerald-700';
}

function isDirectUploadUnavailable(err: any): boolean {
  if (err?.fallback) return true;
  const status = err?.response?.status;
  return status === 404 || status === 405 || status === 501 || !status;
}

export const ArtifactsPanel: React.FC<ArtifactsPanelProps> = ({
  campaignId,
  gongId,
  broadcastId,
  canEdit = true,
}) => {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dragDepth = useRef(0);

  const supportsAttachments = Boolean(gongId || broadcastId);

  const [artifacts, setArtifacts] = useState<any[]>([]);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'LINK' | 'UPLOAD' | 'ADAPTIVE'>('LINK');

  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [usagePrompt, setUsagePrompt] = useState('');
  const [attachmentMode, setAttachmentMode] = useState<'LINK' | 'MIME_ATTACHMENT'>('LINK');
  const [isOneTime, setIsOneTime] = useState(Boolean(broadcastId));
  const [linkUrl, setLinkUrl] = useState('');
  const [adaptiveFormat, setAdaptiveFormat] = useState<'MARKDOWN' | 'HTML'>('MARKDOWN');
  const [templateBody, setTemplateBody] = useState('');
  const [adaptiveDefaults, setAdaptiveDefaults] = useState('');
  const [adaptivePreview, setAdaptivePreview] = useState<{
    loading: boolean;
    html?: string;
    values?: Record<string, string>;
    unresolved?: string[];
    error?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [preview, setPreview] = useState<any | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const scopeFilters = useMemo(() => ({ campaignId, gongId, broadcastId }), [campaignId, gongId, broadcastId]);

  const fetchAll = async () => {
    try {
      const [listRes, usageRes] = await Promise.all([
        artifactAPI.list(scopeFilters),
        artifactAPI.getUsage(scopeFilters).catch(() => null),
      ]);
      const list = Array.isArray(listRes.data) ? listRes.data : [];
      setArtifacts(list);
      const usageData = usageRes?.data;
      if (usageData && typeof usageData.limit === 'number' && typeof usageData.used === 'number') {
        setUsage(usageData);
      }
    } catch {
      // Keep the last known list on transient failures.
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetchAll();
  }, [scopeFilters]);

  useEffect(() => {
    if (!supportsAttachments) setAttachmentMode('LINK');
  }, [supportsAttachments]);

  const usedCount = usage?.used ?? artifacts.length;
  const limit = usage?.limit ?? null;
  const remaining = usage?.remaining ?? (limit !== null ? Math.max(0, limit - usedCount) : null);
  const maxFileSizeMb = usage?.maxFileSizeMb ?? 50;
  const maxAttachmentSizeMb = usage?.maxAttachmentSizeMb ?? 5;
  const unlimited = Boolean(usage?.unlimited);
  const atCapacity = !unlimited && limit !== null && remaining !== null && remaining <= 0;
  const meterPercent = unlimited || !limit ? 0 : Math.min(100, Math.round((usedCount / limit) * 100));

  const resetForm = () => {
    setTitle(''); setSlug(''); setDescription(''); setUsagePrompt(''); setLinkUrl('');
    setTemplateBody(''); setAdaptiveDefaults(''); setAdaptiveFormat('MARKDOWN');
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !linkUrl.trim()) return;
    setSaving(true);
    try {
      await artifactAPI.createLink({
        title: title.trim(),
        slug: slug.trim() || undefined,
        description: description.trim() || undefined,
        usagePrompt: usagePrompt.trim() || undefined,
        url: linkUrl.trim(),
        type: 'LINK',
        attachmentMode: 'LINK',
        isOneTime,
        campaignId: campaignId || null,
        gongId: gongId || null,
        broadcastId: broadcastId || null,
      });
      toast.success('Artifact link saved', 'Artifact Added');
      resetForm();
      await fetchAll();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to save artifact link'), 'Plan Limit');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAdaptive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !templateBody.trim()) return;
    let defaults: Record<string, string> | null = null;
    if (adaptiveDefaults.trim()) {
      try {
        const parsed = JSON.parse(adaptiveDefaults);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Defaults must be a JSON object.');
        }
        defaults = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v ?? '')]));
      } catch {
        toast.error('Default values must be valid JSON, for example {"niche": "your industry"}.', 'Template Defaults');
        return;
      }
    }
    setSaving(true);
    try {
      await artifactAPI.createAdaptive({
        title: title.trim(),
        slug: slug.trim() || undefined,
        description: description.trim() || undefined,
        usagePrompt: usagePrompt.trim() || undefined,
        templateBody,
        format: adaptiveFormat,
        defaults,
        url: linkUrl.trim() || null,
        isOneTime,
        campaignId: campaignId || null,
        gongId: gongId || null,
        broadcastId: broadcastId || null,
      });
      toast.success('Adaptive page saved', 'Artifact Added');
      resetForm();
      await fetchAll();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to save adaptive page'), 'Artifact');
    } finally {
      setSaving(false);
    }
  };

  const openPreview = (artifact: any) => {
    setPreview(artifact);
    setAdaptivePreview(null);
    if (artifact.mode === 'ADAPTIVE' || artifact.kind === 'TEMPLATE') {
      setAdaptivePreview({ loading: true });
      artifactAPI
        .previewAdaptive(artifact.id, {
          name: 'Alex Morgan',
          firstName: 'Alex',
          company: 'Bright Smiles Dental',
          niche: 'Dental',
          email: 'alex@brightsmiles.example',
        })
        .then((res) => {
          const data = res.data || {};
          setAdaptivePreview({
            loading: false,
            html: data.contentHtml || '',
            values: data.values || {},
            unresolved: data.unresolved || [],
          });
        })
        .catch((err: any) => {
          setAdaptivePreview({ loading: false, error: getErrorMessage(err, 'Could not render preview') });
        });
    }
  };

  const closePreview = () => {
    setPreview(null);
    setAdaptivePreview(null);
  };

  const handleFileUpload = async (file: File) => {
    if (!file) return;
    if (file.size > maxFileSizeMb * 1024 * 1024) {
      toast.error(
        `Your ${usage?.displayName || 'current'} plan allows files up to ${maxFileSizeMb}MB. Upgrade for larger uploads.`,
        'Upload Limit'
      );
      return;
    }
    const effectiveAttachmentMode = supportsAttachments ? attachmentMode : 'LINK';
    if (effectiveAttachmentMode === 'MIME_ATTACHMENT' && file.size > maxAttachmentSizeMb * 1024 * 1024) {
      toast.error(`Email attachments must be ${maxAttachmentSizeMb}MB or smaller. Choose tracked link delivery instead.`, 'Attachment Limit');
      return;
    }
    if (/\.(svg|html?|xhtml|js|mjs|exe|dll|bat|cmd|ps1|sh|php|zip|rar|7z|tar|gz)$/i.test(file.name)) {
      toast.error('This file type is not accepted. Upload a PDF, Office document, image or MP4 video instead.', 'Unsupported File');
      return;
    }

    const meta = {
      title: title.trim() || file.name,
      slug: slug.trim() || undefined,
      description: description.trim() || undefined,
      usagePrompt: usagePrompt.trim() || undefined,
      attachmentMode: effectiveAttachmentMode as 'LINK' | 'MIME_ATTACHMENT',
      isOneTime,
      campaignId: campaignId || null,
      gongId: gongId || null,
      broadcastId: broadcastId || null,
    };

    setSaving(true);
    setUploadingName(file.name);
    try {
      let uploaded = false;
      try {
        const directRes = await artifactAPI.createUploadUrl({
          filename: file.name,
          contentType: file.type || undefined,
          sizeBytes: file.size,
          ...meta,
        });
        const session = directRes.data;
        if (!session?.uploadUrl || !session?.uploadToken) {
          const err: any = new Error('Direct upload is unavailable');
          err.fallback = true;
          throw err;
        }
        const putRes = await fetch(session.uploadUrl, {
          method: session.method || 'PUT',
          headers: session.headers || {},
          body: file,
        });
        if (!putRes.ok) {
          const err: any = new Error(`Storage upload failed (${putRes.status}). Please try again.`);
          err.fallback = file.size <= MAX_INLINE_BYTES;
          throw err;
        }
        await artifactAPI.finalizeUpload({
          uploadToken: session.uploadToken,
          storagePath: session.storagePath,
          filename: file.name,
          contentType: file.type || undefined,
          sizeBytes: file.size,
          ...meta,
        });
        uploaded = true;
      } catch (directErr: any) {
        if (file.size <= MAX_INLINE_BYTES && isDirectUploadUnavailable(directErr)) {
          await artifactAPI.uploadFile(file, meta);
          uploaded = true;
        } else {
          throw directErr;
        }
      }

      if (uploaded) {
        toast.success(
          effectiveAttachmentMode === 'MIME_ATTACHMENT'
            ? `Attached "${file.name}" for direct email delivery (up to ${maxAttachmentSizeMb}MB)`
            : `Hosted "${file.name}" as a tracked smart link`,
          'Artifact Uploaded'
        );
        resetForm();
        await fetchAll();
      }
    } catch (err: any) {
      const raw = getErrorMessage(err, 'Upload failed');
      toast.error(
        raw.includes('4MB') && file.size > MAX_INLINE_BYTES
          ? `Direct upload failed and files over 4MB cannot use the inline fallback. ${raw}`
          : raw,
        'Upload Failed'
      );
    } finally {
      setSaving(false);
      setUploadingName(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if (saving) return;
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  };

  const copyToken = (targetSlug: string) => {
    const token = `{{artifact:${targetSlug}}}`;
    navigator.clipboard.writeText(token).catch(() => undefined);
    setCopiedSlug(targetSlug);
    toast.success(`Copied ${token}`, 'Token Ready');
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const copySmartLink = (id: string, link?: string) => {
    if (!link) return;
    navigator.clipboard.writeText(link).catch(() => undefined);
    setCopiedLinkId(id);
    toast.success('Copied tracked smart link', 'Link Ready');
    setTimeout(() => setCopiedLinkId(null), 2000);
  };

  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await artifactAPI.delete(deleteId);
      toast.info('Artifact deleted. Past emails will show a friendly unavailable page.', 'Deleted');
      setDeleteId(null);
      if (preview?.id === deleteId) setPreview(null);
      await fetchAll();
    } catch {
      toast.error('Could not delete artifact', 'Error');
    } finally {
      setDeleting(false);
    }
  };

  const isImagePreview = preview?.kind === 'FILE' && String(preview?.mimeType || '').startsWith('image/');
  const isPdfPreview = preview?.kind === 'FILE' && preview?.mimeType === 'application/pdf';

  return (
    <div className="p-6 card-midas rounded-2xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-royal-700/10">
        <div>
          <div className="flex items-center gap-2">
            <Icons.Link className="text-gold-600" />
            <h4 className="text-sm font-black text-royal-950 tracking-tight">Artifacts &amp; Smart Links</h4>
          </div>
          <p className="text-[11px] text-thistle-500 mt-0.5">
            Hosted assets with AI usage rules. MIDAS inserts <code className="font-mono">{'{{artifact:slug}}'}</code> and swaps it for a tracked <code className="font-mono">/r/&lt;token&gt;</code> link per recipient.
          </p>
        </div>
        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-thistle-100 text-royal-800 border border-royal-700/10 self-start">
          {usedCount}{limit !== null && !unlimited ? ` / ${limit}` : ''} used
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="p-3 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-royal-700">
              Usage {campaignId ? 'this campaign' : gongId || broadcastId ? 'this newsletter' : 'overall'}
            </span>
            <span className="text-[10px] font-bold text-royal-800">
              {usage?.displayName || 'Current plan'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-black text-royal-950">
              {unlimited ? 'Unlimited artifacts' : `${usedCount} of ${limit ?? '—'} used`}
            </span>
            <span className="text-[10px] text-thistle-500">
              {unlimited ? 'Admin bypass' : `Up to ${maxFileSizeMb}MB per file`}
            </span>
          </div>
          <div className="h-2 rounded-full bg-thistle-200/70 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={limit ?? 100} aria-valuenow={usedCount} aria-label="Artifact usage">
            <div
              className={`h-full rounded-full transition-all ${atCapacity ? 'bg-rose-500' : 'bg-royal-700'}`}
              style={{ width: `${unlimited ? 100 : meterPercent}%` }}
            />
          </div>
          <p className="text-[10px] text-thistle-500">
            {unlimited
              ? 'Your account bypasses artifact limits.'
              : atCapacity
              ? 'Limit reached. Delete an asset or upgrade your plan to add more per entity.'
              : `${remaining} remaining on ${usage?.displayName || 'this plan'}${
                  campaignId
                    ? ' for this campaign'
                    : gongId || broadcastId
                    ? ' for this newsletter'
                    : ' across your workspace'
                }.`}
          </p>
        </div>

        <div className="p-3 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-royal-700 block">Delivery rules</span>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">Cold campaigns: tracked links only</span>
            <span className="px-2 py-0.5 rounded-full bg-white text-royal-800 border border-royal-700/10">Attachments: newsletters &amp; Gongs, ≤ {maxAttachmentSizeMb}MB</span>
            <span className="px-2 py-0.5 rounded-full bg-white text-royal-800 border border-royal-700/10">No video attachments</span>
            <span className="px-2 py-0.5 rounded-full bg-white text-royal-800 border border-royal-700/10">Magic-byte scan</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
            {PLAN_LADDER.map((tier) => (
              <div
                key={tier.tier}
                className={`px-2 py-1 rounded-lg border text-[9px] leading-tight ${
                  (usage?.plan || '').toUpperCase() === tier.tier.toUpperCase()
                    ? 'border-royal-600 bg-white text-royal-950 font-black'
                    : 'border-royal-700/10 bg-white/60 text-thistle-500'
                }`}
              >
                <span className="block uppercase tracking-wider">{tier.tier}</span>
                <span className="block font-bold">{tier.count} / entity · {tier.sizeMb}MB</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="p-3.5 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex p-1 bg-thistle-200/60 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => { setMode('LINK'); setAttachmentMode('LINK'); }}
                className={`px-3 py-1 font-bold rounded-lg ${mode === 'LINK' ? 'bg-royal-700 text-white' : 'text-royal-800'}`}
              >
                Smart Link
              </button>
              <button
                type="button"
                onClick={() => setMode('UPLOAD')}
                className={`px-3 py-1 font-bold rounded-lg ${mode === 'UPLOAD' ? 'bg-royal-700 text-white' : 'text-royal-800'}`}
              >
                Upload File
              </button>
              <button
                type="button"
                onClick={() => { setMode('ADAPTIVE'); setAttachmentMode('LINK'); }}
                className={`px-3 py-1 font-bold rounded-lg ${mode === 'ADAPTIVE' ? 'bg-royal-700 text-white' : 'text-royal-800'}`}
              >
                Adaptive Page
              </button>
            </div>

            {mode === 'UPLOAD' && (
              <div className="flex flex-wrap items-center gap-3">
                {supportsAttachments ? (
                  <select
                    value={attachmentMode}
                    onChange={(e) => setAttachmentMode(e.target.value as 'LINK' | 'MIME_ATTACHMENT')}
                    aria-label="Delivery mode"
                    className="px-2.5 py-1 bg-white border border-royal-700/10 rounded-lg text-[11px] font-bold text-royal-800"
                  >
                    <option value="LINK">Tracked Link (Cold-Safe)</option>
                    <option value="MIME_ATTACHMENT">Direct Email Attachment (≤ {maxAttachmentSizeMb}MB)</option>
                  </select>
                ) : (
                  <span className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-[10px] font-bold">
                    {campaignId
                      ? 'Cold campaign: link-only (attachments hidden)'
                      : 'Workspace artifacts send as tracked smart links. To attach a file to an email, open this panel from a newsletter channel.'}
                  </span>
                )}
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-royal-950 cursor-pointer">
                  <input type="checkbox" checked={isOneTime} onChange={(e) => setIsOneTime(e.target.checked)} className="rounded text-royal-700" />
                  <span>One-Time Delivery</span>
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title * (e.g. Case Study PDF)"
              aria-label="Artifact title"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg"
            />
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))}
              placeholder="Slug (e.g. case-study)"
              aria-label="Artifact slug"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short description of this asset"
              aria-label="Artifact description"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg"
            />
            <input
              type="text"
              value={usagePrompt}
              onChange={(e) => setUsagePrompt(e.target.value)}
              placeholder="AI Usage Prompt (e.g. Attach when prospect asks for pricing)"
              aria-label="AI usage prompt"
              className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg"
            />
          </div>

          {mode === 'LINK' ? (
            <div className="flex gap-2">
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://cal.com/team/demo"
                aria-label="Artifact URL"
                className="flex-1 px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono"
              />
              <button
                type="button"
                onClick={handleAddLink}
                disabled={saving || atCapacity || !title.trim() || !linkUrl.trim()}
                className="px-4 py-1.5 btn-royal rounded-lg font-bold disabled:opacity-50"
              >
                {saving ? '...' : 'Save Link'}
              </button>
            </div>
          ) : mode === 'ADAPTIVE' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={adaptiveFormat}
                  onChange={(e) => setAdaptiveFormat(e.target.value as 'MARKDOWN' | 'HTML')}
                  aria-label="Adaptive template format"
                  className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-bold"
                >
                  <option value="MARKDOWN">Markdown (recommended)</option>
                  <option value="HTML">HTML body</option>
                </select>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="Optional CTA URL (https://...)"
                  aria-label="Optional adaptive resource URL"
                  className="sm:col-span-2 px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono"
                />
              </div>
              <textarea
                value={templateBody}
                onChange={(e) => setTemplateBody(e.target.value)}
                rows={7}
                placeholder={adaptiveFormat === 'MARKDOWN'
                  ? '# Hello {{name | "there"}}\n\n{{#if niche == "Dental"}}A note for dental teams.{{else}}A note for your team.{{/if}}'
                  : '<h2>Hello {{name | "there"}}</h2>\n<p>Written for {{company | "your company"}}.</p>'}
                aria-label="Adaptive template content"
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-lg font-mono text-[11px] leading-relaxed"
              />
              <textarea
                value={adaptiveDefaults}
                onChange={(e) => setAdaptiveDefaults(e.target.value)}
                rows={2}
                placeholder='Fallback defaults JSON (optional): {"niche": "your industry", "company": "your company"}'
                aria-label="Adaptive template defaults"
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-lg font-mono text-[11px]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] text-thistle-500 max-w-md">
                  Values are HTML-escaped per recipient. Use {'{{name | "there"}}'}, {'{{company}}'}, {'{{niche}}'} and {'{{#if niche == "Dental"}}'}...{'{{else}}'}...{'{{/if}}'}. Script tags and event handlers are rejected.
                </p>
                <button
                  type="button"
                  onClick={handleAddAdaptive}
                  disabled={saving || atCapacity || !title.trim() || !templateBody.trim()}
                  className="px-4 py-1.5 btn-royal rounded-lg font-bold disabled:opacity-50"
                >
                  {saving ? '...' : 'Save Adaptive Page'}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.xlsx,.pptx,.epub,.png,.jpg,.jpeg,.webp,.gif,.mp4"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileUpload(file);
                }}
                className="hidden"
              />
              <div
                role="button"
                tabIndex={0}
                onClick={() => !saving && fileRef.current?.click()}
                onKeyDown={(e) => {
                  if (!saving && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    fileRef.current?.click();
                  }
                }}
                onDragEnter={(e) => {
                  e.preventDefault();
                  dragDepth.current += 1;
                  setDragOver(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  dragDepth.current = Math.max(0, dragDepth.current - 1);
                  if (dragDepth.current === 0) setDragOver(false);
                }}
                onDrop={onDrop}
                aria-disabled={saving || atCapacity}
                className={`w-full px-3 py-5 rounded-xl border-2 border-dashed transition-colors flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer ${
                  atCapacity
                    ? 'border-rose-200 bg-rose-50/50 text-rose-700 cursor-not-allowed'
                    : dragOver
                    ? 'border-royal-600 bg-white text-royal-950'
                    : 'border-royal-700/20 bg-white/70 hover:border-royal-600/50 text-royal-800'
                }`}
              >
                <Icons.Upload className="text-gold-600" />
                <span className="font-bold text-[12px]">
                  {saving
                    ? `Uploading ${uploadingName || 'file'}...`
                    : atCapacity
                    ? 'Artifact limit reached — delete an asset or upgrade'
                    : 'Drop a file here or click to browse'}
                </span>
                <span className="text-[10px] text-thistle-500">
                  PDF, DOCX, XLSX, PPTX, EPUB, PNG, JPG, WebP, GIF, MP4 · SVG/HTML/ZIP rejected · {usage?.displayName || 'Current plan'} max {maxFileSizeMb}MB
                </span>
                <span className="text-[10px] text-thistle-500">
                  Files over 4MB upload directly to storage; type, filename and image metadata are checked before saving.
                </span>
              </div>
              <p className="text-[10px] text-thistle-500 mt-1.5">
                {supportsAttachments
                  ? `MIME attachments are limited to ${maxAttachmentSizeMb}MB and blocked for video. Campaigns always send tracked smart links.`
                  : 'Campaigns always send tracked smart links. Attachments are only offered on newsletters and broadcast channels.'}
              </p>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p className="py-4 text-center text-xs text-thistle-500">Loading artifacts...</p>
      ) : artifacts.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-thistle-500 italic">No artifacts configured yet.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {artifacts.map((a) => {
            const scanOk = a.scanStatus === 'CLEAN';
            return (
              <div key={a.id} className="p-3 bg-white border border-royal-700/10 rounded-xl flex items-start gap-2.5 text-xs">
                <span className={`w-9 h-9 rounded-xl grid place-items-center text-[9px] font-black shrink-0 ${artifactTypeClass(a)}`}>
                  {artifactLabel(a)}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-royal-950 truncate">{a.title}</span>
                    <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                      a.mode === 'ADAPTIVE'
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        : a.attachmentMode === 'MIME_ATTACHMENT'
                        ? 'bg-royal-700 text-gold-300 border-royal-700/12'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }`}>
                      {a.mode === 'ADAPTIVE' ? 'ADAPTIVE' : a.attachmentMode === 'MIME_ATTACHMENT' ? 'MIME FILE' : 'SMART LINK'}
                    </span>
                    {a.kind === 'FILE' && (
                      <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                        scanOk
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}>
                        {scanOk ? 'Scan clean' : a.scanStatus === 'ERROR' ? 'Scan failed – not sendable' : 'Scan pending – not sendable'}
                      </span>
                    )}
                    {a.isOneTime && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-royal-700/12">
                        1-TIME
                      </span>
                    )}
                  </div>
                  {a.kind === 'FILE' && (
                    <p className="text-[10px] text-thistle-500">
                      Hosted file · {formatBytes(a.sizeBytes)} · {a.mimeType || 'file'}
                    </p>
                  )}
                  {(a.mode === 'ADAPTIVE' || a.kind === 'TEMPLATE') && (
                    <p className="text-[10px] text-thistle-500">
                      Adaptive page · {a.format || 'MARKDOWN'} · v{a.version || 1}
                    </p>
                  )}
                  <code className="text-[10px] font-mono text-royal-700 block truncate">{`{{artifact:${a.slug}}}`}</code>
                  {a.usagePrompt && <p className="text-[10px] text-thistle-500 line-clamp-1">AI rule: {a.usagePrompt}</p>}
                  {a.description && <p className="text-[10px] text-thistle-500 line-clamp-1">{a.description}</p>}
                  {a.smartLink && (
                    <code className="text-[10px] font-mono text-thistle-500 block truncate">{a.smartLink}</code>
                  )}

                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    <button
                      type="button"
                      onClick={() => openPreview(a)}
                      className="px-2 py-1 bg-white hover:bg-thistle-100 border border-royal-700/10 text-royal-800 rounded-lg text-[10px] font-bold flex items-center gap-1"
                    >
                      <Icons.Eye className="text-gold-600" />
                      <span>Preview</span>
                    </button>
                    {a.smartLink && (
                      <button
                        type="button"
                        onClick={() => copySmartLink(a.id, a.smartLink)}
                        className="px-2 py-1 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 text-royal-800 rounded-lg text-[10px] font-bold flex items-center gap-1"
                      >
                        {copiedLinkId === a.id ? <Icons.CheckCircle className="text-emerald-600" /> : <Icons.Copy className="text-gold-600" />}
                        <span>Copy link</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => copyToken(a.slug)}
                      className="px-2 py-1 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 text-royal-800 rounded-lg text-[10px] font-bold flex items-center gap-1"
                    >
                      {copiedSlug === a.slug ? <Icons.CheckCircle className="text-emerald-600" /> : <Icons.Copy className="text-gold-600" />}
                      <span>Copy token</span>
                    </button>
                    {canEdit && (
                      <button type="button" onClick={() => setDeleteId(a.id)} aria-label={`Delete ${a.title}`} className="p-1 text-thistle-500 hover:text-rose-600">
                        <Icons.Trash />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(preview)} onClose={closePreview} title={preview?.title || 'Artifact preview'} wide>
        {preview && (
          <div className="space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <span className={`w-10 h-10 rounded-xl grid place-items-center text-[10px] font-black shrink-0 ${artifactTypeClass(preview)}`}>
                {artifactLabel(preview)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-black text-royal-950">{preview.title}</span>
                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                    preview.attachmentMode === 'MIME_ATTACHMENT'
                      ? 'bg-royal-700 text-gold-300 border-royal-700/12'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}>
                    {preview.attachmentMode === 'MIME_ATTACHMENT' ? 'MIME FILE' : 'SMART LINK'}
                  </span>
                </div>
                {preview.description && <p className="text-thistle-500 mt-0.5">{preview.description}</p>}
                <p className="text-[10px] text-thistle-500 mt-1">
                  {preview.kind === 'FILE'
                    ? `${preview.mimeType || 'file'} · ${formatBytes(preview.sizeBytes)} · scan ${preview.scanStatus || 'CLEAN'}`
                    : preview.mode === 'ADAPTIVE'
                    ? `Adaptive reader page · ${preview.format || 'MARKDOWN'} · v${preview.version || 1}`
                    : `Destination: ${preview.url}`}
                </p>
              </div>
            </div>

            {isImagePreview && (
              <div className="rounded-xl border border-royal-700/10 bg-thistle-50 p-2 flex justify-center">
                <img src={preview.url} alt={preview.title} className="max-h-64 rounded-lg object-contain" />
              </div>
            )}
            {isPdfPreview && (
              <div className="rounded-xl border border-royal-700/10 overflow-hidden bg-thistle-50">
                <iframe src={preview.url} title={preview.title} className="w-full h-72" />
              </div>
            )}
            {(preview.mode === 'ADAPTIVE' || preview.kind === 'TEMPLATE') && (
              <div className="rounded-xl border border-royal-700/10 bg-white p-4 text-xs leading-relaxed [&_h2]:text-base [&_h2]:font-black [&_h2]:text-royal-950 [&_h3]:text-sm [&_h3]:font-bold [&_h3]:text-royal-950 [&_h4]:text-xs [&_h4]:font-bold [&_p]:mb-2 [&_p]:text-royal-900 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1 [&_pre]:bg-thistle-50 [&_pre]:p-2 [&_pre]:rounded [&_blockquote]:border-l-2 [&_blockquote]:border-royal-700/20 [&_blockquote]:pl-3 [&_blockquote]:text-thistle-600">
                {adaptivePreview?.loading ? (
                  <p className="text-thistle-500">Rendering sample preview...</p>
                ) : adaptivePreview?.error ? (
                  <p className="text-rose-600 font-semibold">{adaptivePreview.error}</p>
                ) : (
                  <div dangerouslySetInnerHTML={{ __html: adaptivePreview?.html || '' }} />
                )}
              </div>
            )}
            {(preview.mode === 'ADAPTIVE' || preview.kind === 'TEMPLATE') && adaptivePreview?.values && Object.keys(adaptivePreview.values).length > 0 && (
              <div className="p-2.5 rounded-xl bg-thistle-50 border border-royal-700/10">
                <span className="text-[9px] font-black uppercase tracking-wider text-thistle-500 block">Sample values used</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {Object.entries(adaptivePreview.values).map(([k, v]) => (
                    <code key={k} className="text-[10px] font-mono text-royal-800 bg-white border border-royal-700/10 rounded px-1.5 py-0.5">{k}: {v || '(blank)'}</code>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2">
              <div className="p-2.5 rounded-xl bg-thistle-50 border border-royal-700/10">
                <span className="text-[9px] font-black uppercase tracking-wider text-thistle-500 block">Insert token</span>
                <code className="text-[11px] font-mono text-royal-800 break-all">{`{{artifact:${preview.slug}}}`}</code>
              </div>
              {preview.smartLink && (
                <div className="p-2.5 rounded-xl bg-thistle-50 border border-royal-700/10">
                  <span className="text-[9px] font-black uppercase tracking-wider text-thistle-500 block">Tracked smart link</span>
                  <code className="text-[10px] font-mono text-royal-800 break-all">{preview.smartLink}</code>
                </div>
              )}
              {preview.usagePrompt && (
                <div className="p-2.5 rounded-xl bg-thistle-50 border border-royal-700/10">
                  <span className="text-[9px] font-black uppercase tracking-wider text-thistle-500 block">AI usage rule</span>
                  <p className="text-royal-950">{preview.usagePrompt}</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-royal-700/10">
              <button type="button" onClick={() => copyToken(preview.slug)} className="px-3 py-1.5 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 rounded-lg font-bold text-royal-800">
                Copy token
              </button>
              {preview.smartLink && (
                <button type="button" onClick={() => copySmartLink(preview.id, preview.smartLink)} className="px-3 py-1.5 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 rounded-lg font-bold text-royal-800">
                  Copy smart link
                </button>
              )}
              {(preview.smartLink || preview.url) && (
                <a
                  href={preview.mode === 'ADAPTIVE' || preview.kind === 'TEMPLATE' ? preview.smartLink : preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 btn-royal rounded-lg font-bold"
                >
                  {preview.mode === 'ADAPTIVE' || preview.kind === 'TEMPLATE' ? 'Open reader page' : 'Open asset'}
                </a>
              )}
            </div>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Artifact"
        description="This removes the hosted file and disables its smart link. Past emails already sent will show a friendly 'no longer available' page."
        confirmLabel="Delete"
        loading={deleting}
      />
    </div>
  );
};
