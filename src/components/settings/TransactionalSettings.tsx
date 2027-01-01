import React, { useEffect, useMemo, useState } from 'react';
import { transactionalAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { copyText } from '../../lib/clipboard';

interface TxTemplate {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  category: string;
  subject: string;
  htmlBody: string;
  textBody?: string | null;
  layout: string;
  fromName?: string | null;
  replyTo?: string | null;
  variables: Array<{ key: string; type?: string; required?: boolean; sample?: any; description?: string }>;
  version: number;
  isActive: boolean;
}

interface TxLog {
  id: string;
  status: string;
  category: string;
  templateSlug: string | null;
  to: string[];
  subject: string;
  provider: string | null;
  providerMessageId: string | null;
  attempts: number;
  lastError: string | null;
  lastErrorCode: string | null;
  correlationId: string | null;
  createdAt: string;
  sentAt: string | null;
  deliveredAt: string | null;
}

const EMPTY_TEMPLATE = {
  slug: '',
  name: '',
  description: '',
  category: 'operational',
  subject: '',
  htmlBody: '',
  textBody: '',
  layout: 'card',
  fromName: '',
  replyTo: '',
  variablesJson: '[]',
  isActive: true,
};

const STATUS_FILTERS = ['', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed', 'simulated', 'dry_run'];

export const TransactionalSettings: React.FC = () => {
  const { toast } = useToast();
  const [brevo, setBrevo] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [brevoForm, setBrevoForm] = useState({ domainName: '', senderEmail: '', apiKey: '', webhookToken: '', smtpLogin: '', smtpKey: '' });
  const [projects, setProjects] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [memberForm, setMemberForm] = useState({ email: '', role: 'DEVELOPER' });
  const [connecting, setConnecting] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const [templates, setTemplates] = useState<TxTemplate[]>([]);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [tplForm, setTplForm] = useState<Record<string, any>>({ ...EMPTY_TEMPLATE });
  const [isNewTemplate, setIsNewTemplate] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [previewVars, setPreviewVars] = useState('{}');
  const [preview, setPreview] = useState<any>(null);
  const [previewing, setPreviewing] = useState(false);

  const [logs, setLogs] = useState<TxLog[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [logFilters, setLogFilters] = useState({ status: '', to: '', template: '' });
  const [logsLoading, setLogsLoading] = useState(false);
  const [selectedLog, setSelectedLog] = useState<any>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const [groups, setGroups] = useState<any[]>([]);
  const [groupForm, setGroupForm] = useState({ slug: '', name: '', emails: '' });

  const selectedTemplate = useMemo(() => templates.find((t) => t.slug === selectedSlug) || null, [templates, selectedSlug]);

  const loadBrevo = async () => {
    try {
      const res = await transactionalAPI.brevoStatus();
      setBrevo(res.data);
      if (res.data?.domainName) {
        setBrevoForm((prev) => ({ ...prev, domainName: prev.domainName || res.data.domainName, senderEmail: prev.senderEmail || res.data.senderEmail || '' }));
      }
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not load Brevo connection'), 'Error');
    }
  };

  const loadTemplates = async () => {
    try {
      const res = await transactionalAPI.listTemplates();
      const list: TxTemplate[] = res.data?.templates || [];
      setTemplates(list);
      if (list.length > 0 && !selectedSlug && !isNewTemplate) {
        chooseTemplate(list[0]);
      }
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not load templates'), 'Error');
    }
  };

  const loadLogs = async (filters = logFilters) => {
    setLogsLoading(true);
    try {
      const params: Record<string, any> = { limit: 25 };
      if (filters.status) params.status = filters.status;
      if (filters.to.trim()) params.to = filters.to.trim();
      if (filters.template.trim()) params.template = filters.template.trim();
      const res = await transactionalAPI.listLogs(params);
      setLogs(res.data?.messages || []);
      setSummary(res.data?.summary || {});
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not load delivery logs'), 'Error');
    } finally {
      setLogsLoading(false);
    }
  };

  const loadGroups = async () => {
    try {
      const res = await transactionalAPI.listGroups();
      setGroups(res.data?.groups || []);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not load recipient groups'), 'Error');
    }
  };

  const loadProjects = async () => {
    try {
      const res = await transactionalAPI.listProjects();
      setProjects(res.data?.projects || []);
    } catch {}
  };

  const loadMembers = async () => {
    try {
      const res = await transactionalAPI.listMembers();
      setMembers(res.data?.members || []);
    } catch {}
  };

  const loadAudit = async () => {
    try {
      const res = await transactionalAPI.listAuditLogs({ limit: 20 });
      setAuditLogs(res.data?.logs || []);
    } catch {}
  };

  useEffect(() => {
    transactionalAPI.usage().then((res) => setUsage(res.data)).catch(() => {});
    loadBrevo();
    loadTemplates();
    loadLogs();
    loadGroups();
    loadProjects();
    loadMembers();
    loadAudit();
  }, []);

  const chooseTemplate = (tpl: TxTemplate) => {
    setSelectedSlug(tpl.slug);
    setIsNewTemplate(false);
    setPreview(null);
    setTplForm({
      slug: tpl.slug,
      name: tpl.name,
      description: tpl.description || '',
      category: tpl.category,
      subject: tpl.subject,
      htmlBody: tpl.htmlBody,
      textBody: tpl.textBody || '',
      layout: tpl.layout,
      fromName: tpl.fromName || '',
      replyTo: tpl.replyTo || '',
      variablesJson: JSON.stringify(tpl.variables || [], null, 2),
      isActive: tpl.isActive,
    });
    const samples: Record<string, any> = {};
    for (const def of tpl.variables || []) {
      if (def.sample !== undefined) samples[def.key] = def.sample;
    }
    setPreviewVars(JSON.stringify(samples, null, 2));
  };

  const startNewTemplate = () => {
    setIsNewTemplate(true);
    setSelectedSlug(null);
    setPreview(null);
    setTplForm({ ...EMPTY_TEMPLATE });
    setPreviewVars('{}');
  };

  const parseJson = (raw: string, label: string) => {
    try {
      const parsed = JSON.parse(raw || 'null');
      return parsed;
    } catch {
      throw new Error(`${label} must be valid JSON`);
    }
  };

  const handleConnectBrevo = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnecting(true);
    try {
      const payload: any = {
        domainName: brevoForm.domainName.trim(),
        senderEmail: brevoForm.senderEmail.trim() || undefined,
        webhookToken: brevoForm.webhookToken.trim() || undefined,
      };
      if (brevoForm.apiKey.trim()) payload.apiKey = brevoForm.apiKey.trim();
      if (brevoForm.smtpLogin.trim() || brevoForm.smtpKey.trim()) {
        payload.smtpLogin = brevoForm.smtpLogin.trim();
        payload.smtpKey = brevoForm.smtpKey.trim();
      }
      const res = await transactionalAPI.connectBrevo(payload);
      setBrevo(res.data);
      setBrevoForm((prev) => ({ ...prev, apiKey: '', webhookToken: '', smtpKey: '' }));
      toast.success('Brevo connected. Verify the sender to enable live sending.', 'Connected');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not connect Brevo'), 'Error');
    } finally {
      setConnecting(false);
    }
  };

  const handleVerifyBrevo = async () => {
    setVerifying(true);
    try {
      const res = await transactionalAPI.verifyBrevo({
        domainName: brevoForm.domainName.trim() || brevo?.domainName || undefined,
        senderEmail: brevoForm.senderEmail.trim() || brevo?.senderEmail || undefined,
      });
      setBrevo((prev: any) => ({ ...prev, ...res.data }));
      if (res.data?.verified) toast.success('Brevo sender verified', 'Verified');
      else toast.warning(res.data?.message || 'Sender is not verified in Brevo yet', 'Verification pending');
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not verify Brevo sender'), 'Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTemplate(true);
    try {
      const variables = parseJson(tplForm.variablesJson, 'Variables');
      if (!Array.isArray(variables)) throw new Error('Variables must be a JSON array');
      const payload = {
        slug: tplForm.slug.trim().toLowerCase(),
        name: tplForm.name.trim() || tplForm.slug.trim(),
        description: tplForm.description.trim() || undefined,
        category: tplForm.category,
        subject: tplForm.subject,
        htmlBody: tplForm.htmlBody,
        textBody: tplForm.textBody.trim() || undefined,
        layout: tplForm.layout,
        fromName: tplForm.fromName.trim() || undefined,
        replyTo: tplForm.replyTo.trim() || undefined,
        variables,
        isActive: Boolean(tplForm.isActive),
      };
      if (isNewTemplate) {
        await transactionalAPI.createTemplate(payload);
        toast.success('Template created', 'Saved');
      } else if (selectedSlug) {
        await transactionalAPI.updateTemplate(selectedSlug, payload);
        toast.success('Template updated (new version recorded)', 'Saved');
      }
      await loadTemplates();
      const savedSlug = payload.slug;
      const res = await transactionalAPI.listTemplates();
      const match = (res.data?.templates || []).find((t: TxTemplate) => t.slug === savedSlug);
      if (match) chooseTemplate(match);
      setIsNewTemplate(false);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not save template'), 'Error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!selectedSlug) return;
    setSavingTemplate(true);
    try {
      await transactionalAPI.deleteTemplate(selectedSlug);
      toast.success('Template deleted', 'Deleted');
      setSelectedSlug(null);
      setTplForm({ ...EMPTY_TEMPLATE });
      setIsNewTemplate(false);
      await loadTemplates();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not delete template'), 'Error');
    } finally {
      setSavingTemplate(false);
    }
  };

  const currentSlug = isNewTemplate ? String(tplForm.slug || '').trim().toLowerCase() : selectedSlug;

  const handlePreview = async () => {
    if (!currentSlug) return;
    setPreviewing(true);
    try {
      const variables = parseJson(previewVars, 'Preview variables');
      const res = await transactionalAPI.preview(currentSlug, variables && typeof variables === 'object' ? variables : {});
      setPreview(res.data);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not render preview'), 'Preview failed');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSendTest = async () => {
    if (!currentSlug) return;
    try {
      const variables = parseJson(previewVars, 'Preview variables');
      const res = await transactionalAPI.sendTemplateTest(currentSlug, variables && typeof variables === 'object' ? variables : {});
      toast.success(`Test send status: ${res.data?.status || 'submitted'}`, 'Test sent');
      loadLogs();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not send test email'), 'Test failed');
    }
  };

  const handleRetry = async (id: string) => {
    setRetryingId(id);
    try {
      const res = await transactionalAPI.retryLog(id);
      toast.success(`Retry status: ${res.data?.status || 'submitted'}`, 'Retried');
      await loadLogs();
      if (selectedLog?.id) {
        const detail = await transactionalAPI.getLog(selectedLog.id);
        setSelectedLog(detail.data);
      }
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not retry this message'), 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const emails = groupForm.emails.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
      await transactionalAPI.createGroup({ slug: groupForm.slug.trim().toLowerCase(), name: groupForm.name.trim() || groupForm.slug.trim(), emails });
      toast.success('Recipient group saved', 'Saved');
      setGroupForm({ slug: '', name: '', emails: '' });
      await loadGroups();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not save recipient group'), 'Error');
    }
  };

  const handleDeleteGroup = async (slug: string) => {
    try {
      await transactionalAPI.deleteGroup(slug);
      toast.success('Recipient group removed', 'Removed');
      await loadGroups();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not remove recipient group'), 'Error');
    }
  };

  const handleToggleAttachments = async (project: any) => {
    try {
      await transactionalAPI.updateProject(project.slug, { attachmentsEnabled: !project.attachmentsEnabled });
      toast.success(`Attachments ${!project.attachmentsEnabled ? 'enabled' : 'disabled'} for ${project.slug}`, 'Saved');
      await loadProjects();
      await loadAudit();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update project'), 'Error');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberForm.email.trim()) return;
    try {
      await transactionalAPI.addMember({ email: memberForm.email.trim(), role: memberForm.role });
      toast.success('Workspace member added', 'Saved');
      setMemberForm({ email: '', role: 'DEVELOPER' });
      await loadMembers();
      await loadAudit();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not add workspace member'), 'Error');
    }
  };

  const handleMemberRole = async (id: string, role: string) => {
    try {
      await transactionalAPI.updateMember(id, { role });
      toast.success('Member role updated', 'Saved');
      await loadMembers();
      await loadAudit();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update member role'), 'Error');
    }
  };

  const handleRemoveMember = async (id: string) => {
    try {
      await transactionalAPI.removeMember(id);
      toast.success('Workspace member removed', 'Removed');
      await loadMembers();
      await loadAudit();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not remove workspace member'), 'Error');
    }
  };

  const statusBadge = (status: string) => {
    const colors: Record<string, string> = {
      sent: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      failed: 'bg-rose-50 text-rose-700 border-rose-200',
      bounced: 'bg-rose-50 text-rose-700 border-rose-200',
      complained: 'bg-rose-50 text-rose-700 border-rose-200',
      suppressed: 'bg-amber-50 text-amber-800 border-amber-200',
      simulated: 'bg-thistle-100 text-royal-800 border-royal-700/10',
      dry_run: 'bg-thistle-100 text-royal-800 border-royal-700/10',
    };
    return <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border ${colors[status] || 'bg-thistle-100 text-royal-800 border-royal-700/10'}`}>{status}</span>;
  };

  return (
    <div className="space-y-6">
      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-royal-700/10">
          <div>
            <h3 className="text-base font-black text-royal-950 tracking-tight">Transactional & Operational Email</h3>
            <p className="text-xs text-thistle-500 mt-0.5">Send alerts, receipts and account notices through Brevo or the MIDAS managed sender, with templates, delivery logs and retries. Tracking is off by default.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {usage && (
              <span className="text-[10px] font-bold px-2 py-1 rounded-md border bg-thistle-50 text-royal-800 border-royal-700/10">
                {usage.emailsSentThisMonth}/{usage.monthlyEmailLimit} emails this month · transactional {usage.byCategory?.transactional ?? 0} · operational {usage.byCategory?.operational ?? 0}
              </span>
            )}
            <span className={`text-[10px] uppercase font-bold px-2 py-1 rounded-md border ${brevo?.connected || brevo?.managedSender?.configured ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-thistle-100 text-royal-800 border-royal-700/10'}`}>
              {brevo?.connected
                ? (brevo.verified ? 'Brevo verified' : 'Brevo connected')
                : brevo?.managedSender?.configured
                ? 'MIDAS delivery ready'
                : 'No delivery configured'}
            </span>
          </div>
        </div>

        {brevo?.managedSender?.configured && (
          <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl text-[11px] text-emerald-900">
            Sending works out of the box through the MIDAS managed sender ({brevo.managedSender.fromEmail}). Connect Brevo below only if you want email sent from your own sender/domain; otherwise just call <code className="font-mono">POST /api/transactional/send</code>.
          </div>
        )}

        <form onSubmit={handleConnectBrevo} className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Sending domain *</label>
            <input value={brevoForm.domainName} onChange={(e) => setBrevoForm({ ...brevoForm, domainName: e.target.value })} placeholder="mail.jaysbistro.com" required className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Verified sender email</label>
            <input type="email" value={brevoForm.senderEmail} onChange={(e) => setBrevoForm({ ...brevoForm, senderEmail: e.target.value })} placeholder="alerts@mail.jaysbistro.com" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Brevo API key {brevo?.connected ? '(saved — enter to replace)' : '(or use SMTP relay below)'}</label>
            <input type="password" value={brevoForm.apiKey} onChange={(e) => setBrevoForm({ ...brevoForm, apiKey: e.target.value })} placeholder="xkeysib-..." autoComplete="off" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Webhook token (optional — generated if blank)</label>
            <input value={brevoForm.webhookToken} onChange={(e) => setBrevoForm({ ...brevoForm, webhookToken: e.target.value })} placeholder="A unique token for Brevo webhook calls" autoComplete="off" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Brevo SMTP login (optional)</label>
            <input value={brevoForm.smtpLogin} onChange={(e) => setBrevoForm({ ...brevoForm, smtpLogin: e.target.value })} placeholder="your-brevo-login@smtp-brevo.com" autoComplete="off" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Brevo SMTP key (optional — relay smtp-relay.brevo.com:587)</label>
            <input type="password" value={brevoForm.smtpKey} onChange={(e) => setBrevoForm({ ...brevoForm, smtpKey: e.target.value })} placeholder="xsmtpsib-..." autoComplete="off" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div className="md:col-span-2 flex flex-wrap gap-2 items-center">
            <button type="submit" disabled={connecting} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{connecting ? 'Connecting...' : brevo?.connected ? 'Update Brevo connection' : 'Connect Brevo'}</button>
            {brevo?.connected && (
              <button type="button" onClick={handleVerifyBrevo} disabled={verifying} className="px-4 py-2 border border-royal-700/15 rounded-xl text-xs font-bold text-royal-900 hover:bg-thistle-50 disabled:opacity-50">{verifying ? 'Verifying...' : 'Verify sender with Brevo'}</button>
            )}
          </div>
        </form>

        {brevo?.connected && (
          <div className="p-3 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px] text-royal-900 space-y-1">
            <div><strong>Domain:</strong> {brevo.domainName} · <strong>Sender:</strong> {brevo.senderEmail || 'not set'} · <strong>Status:</strong> {brevo.verified ? 'Verified' : 'Not verified yet'} · <strong>Transport:</strong> {brevo.transport === 'smtp' ? 'SMTP relay (STARTTLS 587)' : brevo.transport === 'api' ? 'HTTP API' : 'not configured'}</div>
            {brevo.webhookUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">Brevo webhook URL:</span>
                <code className="font-mono text-[10px] bg-white px-2 py-1 rounded border border-royal-700/10 break-all">{brevo.webhookUrl}</code>
                <button type="button" onClick={async () => { const ok = await copyText(brevo.webhookUrl); if (ok) toast.success('Webhook URL copied', 'Copied'); }} className="px-2 py-1 border border-royal-700/15 rounded-lg font-bold hover:bg-white">Copy</button>
              </div>
            )}
            <p className="text-thistle-500">Add this URL in Brevo (Transactional → Settings → Webhooks) for delivered, hard bounce, complaint and blocked events.</p>
          </div>
        )}
      </div>

      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2 pb-3 border-b border-royal-700/10">
          <div>
            <h3 className="text-base font-black text-royal-950 tracking-tight">Templates</h3>
            <p className="text-xs text-thistle-500 mt-0.5">Reusable branded templates with safe variables. Editing records a new version.</p>
          </div>
          <button type="button" onClick={startNewTemplate} className="px-3 py-1.5 btn-royal rounded-xl text-xs font-bold">New template</button>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="space-y-1 max-h-96 overflow-y-auto pr-1">
            {templates.map((tpl) => (
              <button
                key={tpl.slug}
                type="button"
                onClick={() => chooseTemplate(tpl)}
                className={`w-full text-left px-3 py-2 rounded-xl border text-xs ${selectedSlug === tpl.slug && !isNewTemplate ? 'border-gold-500 bg-thistle-50 font-bold' : 'border-royal-700/10 hover:bg-thistle-50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px]">{tpl.slug}</span>
                  <span className="text-[10px] text-thistle-500">v{tpl.version}</span>
                </div>
                <div className="text-thistle-500 truncate">{tpl.name} · {tpl.category}</div>
              </button>
            ))}
            {templates.length === 0 && <p className="text-xs text-thistle-500 p-2">No templates yet. Create one to get started.</p>}
          </div>

          <form onSubmit={handleSaveTemplate} className="lg:col-span-2 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Slug *</label>
                <input value={tplForm.slug} onChange={(e) => setTplForm({ ...tplForm, slug: e.target.value })} disabled={!isNewTemplate && Boolean(selectedSlug)} placeholder="shopping-request" required className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono disabled:opacity-60" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Name</label>
                <input value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} placeholder="Shopping request" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Category</label>
                <select value={tplForm.category} onChange={(e) => setTplForm({ ...tplForm, category: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl">
                  <option value="operational">operational</option>
                  <option value="transactional">transactional</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Layout</label>
                <select value={tplForm.layout} onChange={(e) => setTplForm({ ...tplForm, layout: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl">
                  {['inherit', 'card', 'editorial', 'minimal', 'plain'].map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Subject *</label>
                <input value={tplForm.subject} onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })} placeholder="Order alert: {{orderCode}}" required className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">From name (optional)</label>
                <input value={tplForm.fromName} onChange={(e) => setTplForm({ ...tplForm, fromName: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Reply-to (optional)</label>
                <input type="email" value={tplForm.replyTo} onChange={(e) => setTplForm({ ...tplForm, replyTo: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">HTML body *</label>
                <textarea value={tplForm.htmlBody} onChange={(e) => setTplForm({ ...tplForm, htmlBody: e.target.value })} rows={7} required placeholder="<h2>{{title}}</h2><p>{{message}}</p>" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Plain text body (optional)</label>
                <textarea value={tplForm.textBody} onChange={(e) => setTplForm({ ...tplForm, textBody: e.target.value })} rows={3} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Variables schema (JSON array)</label>
                <textarea value={tplForm.variablesJson} onChange={(e) => setTplForm({ ...tplForm, variablesJson: e.target.value })} rows={4} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <button type="submit" disabled={savingTemplate} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">{savingTemplate ? 'Saving...' : isNewTemplate ? 'Create template' : 'Save template'}</button>
              <button type="button" onClick={handlePreview} disabled={previewing || !currentSlug} className="px-4 py-2 border border-royal-700/15 rounded-xl text-xs font-bold text-royal-900 hover:bg-thistle-50 disabled:opacity-50">{previewing ? 'Rendering...' : 'Preview'}</button>
              <button type="button" onClick={handleSendTest} disabled={!currentSlug} className="px-4 py-2 border border-royal-700/15 rounded-xl text-xs font-bold text-royal-900 hover:bg-thistle-50 disabled:opacity-50">Send test to me</button>
              {!isNewTemplate && selectedSlug && (
                <button type="button" onClick={handleDeleteTemplate} disabled={savingTemplate} className="px-4 py-2 text-rose-600 hover:text-rose-800 rounded-xl text-xs font-bold ml-auto">Delete template</button>
              )}
            </div>
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Preview / test variables (JSON)</label>
              <textarea value={previewVars} onChange={(e) => setPreviewVars(e.target.value)} rows={3} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-[11px]" />
            </div>
            {preview && (
              <div className="p-3 bg-thistle-50 border border-royal-700/10 rounded-xl space-y-2">
                <div className="text-xs"><strong>Subject:</strong> {preview.subject}</div>
                {preview.warnings?.length > 0 && <div className="text-[11px] text-amber-800">Warnings: {preview.warnings.join('; ')}</div>}
                <iframe title="Template preview" sandbox="" srcDoc={preview.html} className="w-full h-72 bg-white border border-royal-700/10 rounded-lg" />
              </div>
            )}
          </form>
        </div>
      </div>

      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2 pb-3 border-b border-royal-700/10">
          <div>
            <h3 className="text-base font-black text-royal-950 tracking-tight">Delivery Logs</h3>
            <p className="text-xs text-thistle-500 mt-0.5">Queued, sent, delivered, bounced, complained, failed and suppressed messages for this project.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-end text-xs">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Status</label>
            <select value={logFilters.status} onChange={(e) => setLogFilters({ ...logFilters, status: e.target.value })} className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl">
              {STATUS_FILTERS.map((s) => <option key={s} value={s}>{s || 'all statuses'}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Recipient</label>
            <input value={logFilters.to} onChange={(e) => setLogFilters({ ...logFilters, to: e.target.value })} placeholder="alex@example.com" className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Template</label>
            <input value={logFilters.template} onChange={(e) => setLogFilters({ ...logFilters, template: e.target.value })} placeholder="order-alert" className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <button type="button" onClick={() => loadLogs()} className="px-3 py-1.5 btn-royal rounded-xl font-bold">{logsLoading ? 'Loading...' : 'Apply filters'}</button>
        </div>
        <div className="flex flex-wrap gap-2 text-[10px]">
          {Object.entries(summary).filter(([, n]) => n > 0).map(([status, n]) => (
            <span key={status} className="px-2 py-1 rounded-lg bg-thistle-50 border border-royal-700/10 font-bold text-royal-900">{status}: {n}</span>
          ))}
        </div>
        <div className="border border-royal-700/10 rounded-xl overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Created</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Recipient</th>
                <th className="py-2.5 px-3">Template</th>
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-thistle-50 cursor-pointer" onClick={async () => { try { const detail = await transactionalAPI.getLog(log.id); setSelectedLog(detail.data); } catch {} }}>
                  <td className="py-2.5 px-3 text-thistle-500 whitespace-nowrap">{new Date(log.createdAt).toLocaleString()}</td>
                  <td className="py-2.5 px-3">{statusBadge(log.status)}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{log.to.join(', ')}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{log.templateSlug || '—'}</td>
                  <td className="py-2.5 px-3 max-w-[220px] truncate">{log.subject}</td>
                  <td className="py-2.5 px-3 text-right">
                    {['failed', 'bounced'].includes(log.status) && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); handleRetry(log.id); }} disabled={retryingId === log.id} className="text-royal-700 hover:underline font-bold disabled:opacity-50">{retryingId === log.id ? 'Retrying...' : 'Retry'}</button>
                    )}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-thistle-500 text-xs">{logsLoading ? 'Loading logs...' : 'No delivery logs match these filters.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {selectedLog && (
          <div className="p-3 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px] space-y-1">
            <div className="flex justify-between items-center">
              <strong>Message {selectedLog.id}</strong>
              <button type="button" onClick={() => setSelectedLog(null)} className="text-thistle-500 hover:text-royal-950 font-bold">Close</button>
            </div>
            <div>Status: {selectedLog.status} · Provider: {selectedLog.provider || '—'} · Provider message id: <span className="font-mono">{selectedLog.providerMessageId || '—'}</span></div>
            <div>Attempts: {selectedLog.attempts} · Last error: {selectedLog.lastError || '—'} {selectedLog.lastErrorCode ? `(${selectedLog.lastErrorCode})` : ''}</div>
            {selectedLog.correlationId && <div>Correlation id: <span className="font-mono">{selectedLog.correlationId}</span></div>}
            {selectedLog.metadata && <pre className="bg-white p-2 rounded border border-royal-700/10 overflow-x-auto">{JSON.stringify(selectedLog.metadata, null, 2)}</pre>}
          </div>
        )}
      </div>

      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <h3 className="text-base font-black text-royal-950 tracking-tight">Recipient Groups</h3>
          <p className="text-xs text-thistle-500 mt-0.5">Reusable recipient lists you can address as <code className="font-mono">@managers</code> in a send.</p>
        </div>
        <form onSubmit={handleCreateGroup} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs items-end">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Slug</label>
            <input value={groupForm.slug} onChange={(e) => setGroupForm({ ...groupForm, slug: e.target.value })} placeholder="managers" required className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Name</label>
            <input value={groupForm.name} onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })} placeholder="Managers" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Emails (comma separated)</label>
            <div className="flex gap-2">
              <input value={groupForm.emails} onChange={(e) => setGroupForm({ ...groupForm, emails: e.target.value })} placeholder="ops@example.com, jay@example.com" className="flex-1 px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
              <button type="submit" className="px-3 py-2 btn-royal rounded-xl font-bold">Save group</button>
            </div>
          </div>
        </form>
        <div className="border border-royal-700/10 rounded-xl overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Group</th>
                <th className="py-2.5 px-3">Members</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10">
              {groups.map((g) => (
                <tr key={g.slug}>
                  <td className="py-2.5 px-3 font-mono">@{g.slug} <span className="text-thistle-500 font-sans">· {g.name}</span></td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{g.emails.join(', ') || '—'}</td>
                  <td className="py-2.5 px-3 text-right">
                    <button type="button" onClick={() => handleDeleteGroup(g.slug)} className="text-rose-600 hover:text-rose-800 font-bold">Remove</button>
                  </td>
                </tr>
              ))}
              {groups.length === 0 && (
                <tr><td colSpan={3} className="py-6 text-center text-thistle-500 text-xs">No recipient groups yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <h3 className="text-base font-black text-royal-950 tracking-tight">Projects &amp; Attachments</h3>
          <p className="text-xs text-thistle-500 mt-0.5">Each project isolates templates, groups and logs. Attachments are off by default and can be enabled per project.</p>
        </div>
        <div className="border border-royal-700/10 rounded-xl overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Project</th>
                <th className="py-2.5 px-3">Default sender</th>
                <th className="py-2.5 px-3 text-right">Attachments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10">
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 px-3 font-mono">{p.slug} <span className="text-thistle-500 font-sans">· {p.name}</span></td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">{p.defaultFromEmail || '—'}</td>
                  <td className="py-2.5 px-3 text-right">
                    <button type="button" onClick={() => handleToggleAttachments(p)} className="text-royal-700 hover:underline font-bold">
                      {p.attachmentsEnabled ? 'Enabled — disable' : 'Disabled — enable'}
                    </button>
                  </td>
                </tr>
              ))}
              {projects.length === 0 && (
                <tr><td colSpan={3} className="py-6 text-center text-thistle-500 text-xs">No projects yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="p-6 card-midas rounded-2xl space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <h3 className="text-base font-black text-royal-950 tracking-tight">Team &amp; Audit</h3>
          <p className="text-xs text-thistle-500 mt-0.5">Owners and admins manage templates, domains, keys and members. Developers can send and read; viewers are read-only.</p>
        </div>
        <form onSubmit={handleAddMember} className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs items-end">
          <div className="md:col-span-2">
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Member email</label>
            <input type="email" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} placeholder="teammate@example.com" required className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Role</label>
            <select value={memberForm.role} onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl">
              <option value="DEVELOPER">Developer</option>
              <option value="ADMIN">Admin</option>
              <option value="VIEWER">Viewer</option>
            </select>
          </div>
          <button type="submit" className="px-3 py-2 btn-royal rounded-xl font-bold">Add member</button>
        </form>
        <div className="border border-royal-700/10 rounded-xl overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Member</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="py-2.5 px-3">{m.email || m.userId}</td>
                  <td className="py-2.5 px-3">
                    {m.isOwner || m.role === 'OWNER' ? (
                      <span className="font-bold">OWNER</span>
                    ) : (
                      <select value={m.role} onChange={(e) => handleMemberRole(m.id, e.target.value)} className="px-2 py-1 bg-thistle-50 border border-royal-700/10 rounded-lg text-xs">
                        {['ADMIN', 'DEVELOPER', 'VIEWER'].map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {!m.isOwner && m.role !== 'OWNER' && (
                      <button type="button" onClick={() => handleRemoveMember(m.id)} className="text-rose-600 hover:text-rose-800 font-bold">Remove</button>
                    )}
                  </td>
                </tr>
              ))}
              {members.length === 0 && (
                <tr><td colSpan={3} className="py-6 text-center text-thistle-500 text-xs">No workspace members yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div>
          <h4 className="text-[10px] font-bold text-thistle-500 uppercase mb-2">Recent admin activity</h4>
          <div className="border border-royal-700/10 rounded-xl overflow-x-auto max-h-60 overflow-y-auto">
            <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
              <tbody className="divide-y divide-royal-700/10">
                {auditLogs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 px-3 text-thistle-500 whitespace-nowrap">{new Date(entry.createdAt).toLocaleString()}</td>
                    <td className="py-2 px-3 font-mono text-[11px]">{entry.action}</td>
                    <td className="py-2 px-3">{entry.targetType}{entry.targetId ? ` · ${entry.targetId}` : ''}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 && (
                  <tr><td className="py-5 text-center text-thistle-500 text-xs">No admin activity recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
