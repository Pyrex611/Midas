// apply-sprint1b.mjs — Transactional Sprint 1B Patcher (with resilient regex & idempotency support)
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const fileBuffers = new Map();

function readNormalized(relPath) {
  const full = path.join(root, relPath);
  if (!fileBuffers.has(relPath)) {
    if (!fs.existsSync(full)) {
      throw new Error(`[FILE NOT FOUND] Target file does not exist: ${relPath}`);
    }
    const raw = fs.readFileSync(full, 'utf8');
    fileBuffers.set(relPath, {
      hadCrlf: raw.includes('\r\n'),
      content: raw.replace(/\r\n/g, '\n'),
      dirty: false,
    });
  }
  return fileBuffers.get(relPath);
}

function assertReplace(relPath, oldSnippet, newSnippet, label) {
  const rec = readNormalized(relPath);
  const oldNorm = oldSnippet.replace(/\r\n/g, '\n');
  const newNorm = newSnippet.replace(/\r\n/g, '\n');

  if (rec.content.includes(newNorm)) {
    console.log(`• [ALREADY APPLIED] "${label}" in ${relPath}`);
    return;
  }

  const idx = rec.content.indexOf(oldNorm);
  if (idx === -1) {
    throw new Error(`[PATCH FAILED] Could not find target snippet "${label}" in ${relPath}`);
  }
  const secondIdx = rec.content.indexOf(oldNorm, idx + oldNorm.length);
  if (secondIdx !== -1) {
    throw new Error(`[PATCH FAILED] Ambiguous multiple matches for "${label}" in ${relPath}`);
  }
  rec.content = rec.content.slice(0, idx) + newNorm + rec.content.slice(idx + oldNorm.length);
  rec.dirty = true;
}

function assertRegexReplace(relPath, regex, replacement, label, alreadyAppliedCheck) {
  const rec = readNormalized(relPath);

  if (alreadyAppliedCheck) {
    const isApplied =
      typeof alreadyAppliedCheck === 'function'
        ? alreadyAppliedCheck(rec.content)
        : rec.content.includes(alreadyAppliedCheck);
    if (isApplied) {
      console.log(`• [ALREADY APPLIED] "${label}" in ${relPath}`);
      return;
    }
  }

  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const globalRx = new RegExp(regex.source, flags);
  const matches = rec.content.match(globalRx);

  if (!matches || matches.length === 0) {
    throw new Error(`[PATCH FAILED] Regex "${label}" matched 0 times in ${relPath}`);
  }
  if (matches.length > 1) {
    throw new Error(`[PATCH FAILED] Regex "${label}" matched ${matches.length} times in ${relPath}`);
  }
  rec.content = rec.content.replace(regex, replacement);
  rec.dirty = true;
}

console.log('=== Executing MIDAS Sprint 1B Transactional Patcher ===\n');

// 0. Bump Python SDK version cleanly for PyPI publish
assertReplace(
  'packages/python/pyproject.toml',
  `name = "midas-aem"
version = "0.1.1"`,
  `name = "midas-aem"
version = "0.1.2"`,
  'python pyproject bump to 0.1.2'
);

// 1. Backend capture-sessions endpoint
assertReplace(
  'server/controllers/townCrier.controller.ts',
  `export const listRecipients = async (req: AuthRequest, res: Response, next: NextFunction) => {`,
  `export const listCaptureSessions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const sessions = await prisma.captureSession.findMany({
      where: { userId: req.user!.id },
      include: { gong: { select: { id: true, name: true, slug: true } } },
      orderBy: { lastTouchedAt: 'desc' },
      take: 50,
    });
    res.json(sessions);
  } catch (error) { next(error); }
};

export const listRecipients = async (req: AuthRequest, res: Response, next: NextFunction) => {`,
  'townCrier.controller listCaptureSessions'
);

assertReplace(
  'server/routes/townCrier.routes.ts',
  `  exportRecipients,
  listRecipients,`,
  `  exportRecipients,
  listCaptureSessions,
  listRecipients,`,
  'townCrier.routes import listCaptureSessions'
);

assertReplace(
  'server/routes/townCrier.routes.ts',
  `// Recipients (Subscribers)
router.get('/recipients', listRecipients);`,
  `// Recipients (Subscribers) & Cart Recovery Sessions
router.get('/capture-sessions', listCaptureSessions);
router.get('/recipients', listRecipients);`,
  'townCrier.routes mount capture-sessions'
);

// 2. src/services/api.ts
assertReplace(
  'src/services/api.ts',
  `  delete: (id: string) => api.delete(\`/domains/\${id}\`),
  checkDmarcBimi: (id: string) => api.get(\`/domains/\${id}/dmarc-bimi\`),`,
  `  updateWebhookKey: (id: string, mailgunWebhookKey?: string | null) =>
    api.patch(\`/domains/\${id}/webhook-key\`, { mailgunWebhookKey }),
  delete: (id: string) => api.delete(\`/domains/\${id}\`),
  checkDmarcBimi: (id: string) => api.get(\`/domains/\${id}/dmarc-bimi\`),`,
  'api.ts domainAPI.updateWebhookKey'
);

assertReplace(
  'src/services/api.ts',
  `  getRecipients: (page = 1, pageSize = 20, status?: string, tag?: string, gongId?: string) =>
    api.get('/town-crier/recipients', { params: { page, pageSize, status, tag, gongId } }),`,
  `  getCaptureSessions: () => api.get('/town-crier/capture-sessions'),
  getRecipients: (page = 1, pageSize = 20, status?: string, tag?: string, gongId?: string) =>
    api.get('/town-crier/recipients', { params: { page, pageSize, status, tag, gongId } }),`,
  'api.ts townCrierAPI.getCaptureSessions'
);

assertRegexReplace(
  'src/services/api.ts',
  /(export const aiAPI\s*=\s*\{[\s\S]*?\n)([ \t]*diagnostics:\s*\([^)]*\)\s*=>\s*api\.get\(['"]\/ai\/diagnostics['"][^)]*\),?)/,
  `$1  diagnostics: (passive = false) =>\n    api.get('/ai/diagnostics', { params: passive ? { passive: 'true' } : undefined }),`,
  'api.ts aiAPI.diagnostics passive',
  'diagnostics: (passive = false)'
);

// 3. src/pages/Home.tsx (passive AI health check + PostgreSQL alert label)
assertReplace(
  'src/pages/Home.tsx',
  `          alerts.push({
            component: 'DATABASE',
            severity: 'error',
            title: 'PostgreSQL Database Connection Degraded',
            message: 'Neon database responded with non-healthy status. Writes may fail.',
            actionLabel: 'Check Neon Console',
            actionPath: '/admin',
          });`,
  `          alerts.push({
            component: 'DATABASE',
            severity: 'error',
            title: 'PostgreSQL Database Connection Degraded',
            message: 'Database health check returned a non-healthy status. Writes may fail.',
            actionLabel: 'Open Operator Admin',
            actionPath: '/admin',
          });`,
  'Home.tsx PostgreSQL label'
);

assertRegexReplace(
  'src/pages/Home.tsx',
  /const aiRes = await aiAPI\.diagnostics\(\);\s*\n\s*if \(aiRes\.data\?\.status === 'ERROR'\) \{\s*\n\s*alerts\.push\(\{\s*\n\s*component: 'AI',\s*\n\s*severity: 'warning',\s*\n\s*title: `AI Provider \(\$\{aiRes\.data\?\.configuredProvider\}\) (?:Rejected Test Call|Is Not Configured)`,/,
  `const aiRes = await aiAPI.diagnostics(true);\n        if (aiRes.data?.status === 'ERROR') {\n          alerts.push({\n            component: 'AI',\n            severity: 'warning',\n            title: \`AI Provider (\${aiRes.data?.configuredProvider}) Needs Configuration\`,`,
  'Home.tsx passive AI diagnostics',
  'aiAPI.diagnostics(true)'
);

// 4. src/components/UploadArea.tsx (render job.error on FAILED)
assertReplace(
  'src/components/UploadArea.tsx',
  `interface Job {
  id: string;
  filename: string;
  status: string;
  totalRows: number;`,
  `interface Job {
  id: string;
  filename: string;
  status: string;
  error?: string | null;
  totalRows: number;`,
  'UploadArea Job interface error'
);

assertReplace(
  'src/components/UploadArea.tsx',
  `                    Suppressed: <span className="font-bold text-royal-950">{job.blockedLeads}</span> ·
                    Duplicates: <span className="font-bold text-royal-950">{job.duplicates}</span>
                  </p>
                </div>`,
  `                    Suppressed: <span className="font-bold text-royal-950">{job.blockedLeads}</span> ·
                    Duplicates: <span className="font-bold text-royal-950">{job.duplicates}</span>
                  </p>
                  {job.status === 'FAILED' && job.error && (
                    <p className="text-[11px] text-rose-700 font-semibold mt-1">{job.error}</p>
                  )}
                </div>`,
  'UploadArea render job.error'
);

// 5. src/pages/TownCrier.tsx (Gong onRefresh + Audience filters + CaptureSessions)
assertReplace(
  'src/pages/TownCrier.tsx',
  `  const [recipients, setRecipients] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loadingAudience, setLoadingAudience] = useState(false);`,
  `  const [recipients, setRecipients] = useState<any[]>([]);
  const [captureSessions, setCaptureSessions] = useState<any[]>([]);
  const [audienceStatusFilter, setAudienceStatusFilter] = useState('all');
  const [audienceGongFilter, setAudienceGongFilter] = useState('all');
  const [audienceTagFilter, setAudienceTagFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loadingAudience, setLoadingAudience] = useState(false);`,
  'TownCrier audience filter state'
);

assertReplace(
  'src/pages/TownCrier.tsx',
  `  const fetchRecipients = async (page = pagination.page) => {
    setLoadingAudience(true);
    try {
      const res = await townCrierAPI.getRecipients(page, pagination.pageSize);
      setRecipients(res.data.data || []);
      setPagination(res.data.pagination);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load audience'), 'Network Error');
    } finally {
      setLoadingAudience(false);
    }
  };`,
  `  const fetchRecipients = async (
    page = pagination.page,
    overrides?: { status?: string; gongId?: string; tag?: string }
  ) => {
    const statusVal = overrides?.status ?? audienceStatusFilter;
    const gongVal = overrides?.gongId ?? audienceGongFilter;
    const tagVal = overrides?.tag ?? audienceTagFilter;

    setLoadingAudience(true);
    try {
      const [recRes, sessRes] = await Promise.all([
        townCrierAPI.getRecipients(
          page,
          pagination.pageSize,
          statusVal !== 'all' ? statusVal : undefined,
          tagVal || undefined,
          gongVal !== 'all' ? gongVal : undefined
        ),
        townCrierAPI.getCaptureSessions().catch(() => ({ data: [] })),
      ]);
      setRecipients(recRes.data.data || []);
      setPagination(recRes.data.pagination);
      setCaptureSessions(sessRes.data || []);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load audience'), 'Network Error');
    } finally {
      setLoadingAudience(false);
    }
  };`,
  'TownCrier fetchRecipients with filters & captureSessions'
);

assertReplace(
  'src/pages/TownCrier.tsx',
  `      {activeTab === 'gongs' && (
        <TownCrierGongsTab
          gongs={gongs}
          loading={loadingGongs}
          onOpenCreateGong={() => {
            setEditingGong(null);
            setIsGongDrawerOpen(true);
          }}
          onEditGong={(gong) => {
            setEditingGong(gong);
            setIsGongDrawerOpen(true);
          }}
          onOpenQuickstart={(gong) => setQuickstartGong(gong)}
        />
      )}

      {activeTab === 'audience' && (
        <TownCrierAudienceTab
          recipients={recipients}
          pagination={pagination}
          loading={loadingAudience}
          onPageChange={(p) => fetchRecipients(p)}
          onOpenAddRecipient={() => setIsAddRecipientOpen(true)}
          onRefresh={() => {
            fetchRecipients(pagination.page);
            fetchAnalytics();
          }}
        />
      )}`,
  `      {activeTab === 'gongs' && (
        <TownCrierGongsTab
          gongs={gongs}
          loading={loadingGongs}
          onOpenCreateGong={() => {
            setEditingGong(null);
            setIsGongDrawerOpen(true);
          }}
          onEditGong={(gong) => {
            setEditingGong(gong);
            setIsGongDrawerOpen(true);
          }}
          onOpenQuickstart={(gong) => setQuickstartGong(gong)}
          onRefresh={() => {
            fetchGongs();
            fetchAnalytics();
          }}
        />
      )}

      {activeTab === 'audience' && (
        <TownCrierAudienceTab
          recipients={recipients}
          gongs={gongs}
          captureSessions={captureSessions}
          pagination={pagination}
          loading={loadingAudience}
          statusFilter={audienceStatusFilter}
          gongFilter={audienceGongFilter}
          tagFilter={audienceTagFilter}
          onFilterChange={(next) => {
            if (next.status !== undefined) setAudienceStatusFilter(next.status);
            if (next.gongId !== undefined) setAudienceGongFilter(next.gongId);
            if (next.tag !== undefined) setAudienceTagFilter(next.tag);
            fetchRecipients(1, next);
          }}
          onPageChange={(p) => fetchRecipients(p)}
          onOpenAddRecipient={() => setIsAddRecipientOpen(true)}
          onRefresh={() => {
            fetchRecipients(pagination.page);
            fetchAnalytics();
          }}
        />
      )}`,
  'TownCrier Gongs onRefresh + Audience props'
);

// 6. src/pages/Inbox.tsx (OOO_FROZEN badge)
assertReplace(
  'src/pages/Inbox.tsx',
  `                    {latest?.isIncoming && getSentimentPill(latest.analysis)}
                  </div>`,
  `                    <div className="flex items-center gap-1.5">
                      {thread.outreachStatus === 'OOO_FROZEN' && (
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-800 border border-gold-400/50">
                          OOO FROZEN
                        </span>
                      )}
                      {latest?.isIncoming && getSentimentPill(latest.analysis)}
                    </div>
                  </div>`,
  'Inbox OOO_FROZEN badge'
);

// 7. src/pages/CampaignDetail.tsx (full drilldown IDs)
assertReplace(
  'src/pages/CampaignDetail.tsx',
  `      case 'OPENED': {
        const openedLeadIds = new Set(emails.filter((e: any) => e.openedAt && !e.isIncoming).map((e: any) => e.leadId));
        return list.filter((l: any) => openedLeadIds.has(l.id));
      }
      case 'CLICKED': {
        const clickedLeadIds = new Set(emails.filter((e: any) => e.clickedAt && !e.isIncoming).map((e: any) => e.leadId));
        return list.filter((l: any) => clickedLeadIds.has(l.id));
      }
      case 'REPLIED': {
        const repliedLeadIds = new Set(emails.filter((e: any) => e.isIncoming).map((e: any) => e.leadId));
        return list.filter((l: any) => l.status === 'REPLIED' || repliedLeadIds.has(l.id));
      }`,
  `      case 'OPENED': {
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
      }`,
  'CampaignDetail full drilldown lead IDs'
);

// 8. src/components/domains/DomainCard.tsx (webhook key rotation + pending_ssl warning)
assertReplace(
  'src/components/domains/DomainCard.tsx',
  `  dmarcPolicy: string | null;
  keyDecryptionFailed?: boolean;
  senders: any[];`,
  `  dmarcPolicy: string | null;
  hasMailgunWebhookKey?: boolean;
  keyDecryptionFailed?: boolean;
  senders: any[];`,
  'DomainCard interface hasMailgunWebhookKey'
);

assertReplace(
  'src/components/domains/DomainCard.tsx',
  `  const [trackingFormOpen, setTrackingFormOpen] = useState(false);
  const [trackingInput, setTrackingInput] = useState(domain.trackingDomain || \`track.\${domain.domainName}\`);
  const [savingTracking, setSavingTracking] = useState(false);`,
  `  const [trackingFormOpen, setTrackingFormOpen] = useState(false);
  const [trackingInput, setTrackingInput] = useState(domain.trackingDomain || \`track.\${domain.domainName}\`);
  const [savingTracking, setSavingTracking] = useState(false);

  const [webhookFormOpen, setWebhookFormOpen] = useState(false);
  const [webhookKeyInput, setWebhookKeyInput] = useState('');
  const [savingWebhookKey, setSavingWebhookKey] = useState(false);`,
  'DomainCard webhookKey state'
);

assertReplace(
  'src/components/domains/DomainCard.tsx',
  `      const res = await domainAPI.setTrackingDomain(domain.id, trackingInput.trim());
      toast.success(
        \`Tracking domain \${res.data.trackingDomain} saved. Point CNAME to \${res.data.expectedCnameTarget}\`,
        'Tracking CNAME'
      );`,
  `      const res = await domainAPI.setTrackingDomain(domain.id, trackingInput.trim());
      if (res.data.warning || res.data.status !== 'active') {
        toast.info(
          res.data.warning ||
            \`Saved \${res.data.trackingDomain} (status: \${res.data.status}). Point CNAME to \${res.data.expectedCnameTarget}.\`,
          'Tracking CNAME Pending TLS'
        );
      } else {
        toast.success(
          \`Custom tracking domain \${res.data.trackingDomain} verified and active!\`,
          'Tracking CNAME Active'
        );
      }`,
  'DomainCard tracking warning toast'
);

assertReplace(
  'src/components/domains/DomainCard.tsx',
  `  const handleRetrySendTest = async () => {`,
  `  const handleSaveWebhookKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWebhookKey(true);
    try {
      await domainAPI.updateWebhookKey(domain.id, webhookKeyInput.trim() || null);
      toast.success(
        webhookKeyInput.trim() ? 'Mailgun webhook signing key saved' : 'Reverted to platform Mailgun webhook key',
        'Webhook Security'
      );
      setWebhookKeyInput('');
      setWebhookFormOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to update webhook signing key'), 'Error');
    } finally {
      setSavingWebhookKey(false);
    }
  };

  const handleRetrySendTest = async () => {`,
  'DomainCard handleSaveWebhookKey'
);

assertReplace(
  'src/components/domains/DomainCard.tsx',
  `        <button
          type="button"
          onClick={() => setTrackingFormOpen((prev) => !prev)}
          className="text-xs font-bold text-royal-700 hover:underline whitespace-nowrap"
        >
          {domain.trackingDomain ? \`Tracking: \${domain.trackingDomain}\` : '+ Custom Tracking CNAME'}
        </button>`,
  `        <div className="flex items-center gap-3 flex-wrap">
          {(domain.espProvider || 'mailgun') === 'mailgun' && (
            <button
              type="button"
              onClick={() => setWebhookFormOpen((prev) => !prev)}
              className="text-xs font-bold text-royal-800 hover:underline whitespace-nowrap"
            >
              {domain.hasMailgunWebhookKey ? 'Webhook Key: Custom' : '+ Mailgun Webhook Key'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTrackingFormOpen((prev) => !prev)}
            className="text-xs font-bold text-royal-700 hover:underline whitespace-nowrap"
          >
            {domain.trackingDomain
              ? \`Tracking: \${domain.trackingDomain}\${domain.trackingHostnameStatus === 'pending_ssl' ? ' (Pending SSL)' : ''}\`
              : '+ Custom Tracking CNAME'}
          </button>
        </div>`,
  'DomainCard tracking & webhook key buttons'
);

assertReplace(
  'src/components/domains/DomainCard.tsx',
  `      {trackingFormOpen && (`,
  `      {webhookFormOpen && (
        <form onSubmit={handleSaveWebhookKey} className="p-3.5 bg-thistle-50 border border-gold-500/40 rounded-xl flex flex-wrap items-end gap-3 text-xs">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">
              BYO Mailgun HTTP Webhook Signing Key (Leave blank to clear)
            </label>
            <input
              type="password"
              value={webhookKeyInput}
              onChange={(e) => setWebhookKeyInput(e.target.value)}
              placeholder="Paste HTTP webhook signing key from Mailgun API Security"
              className="w-full px-3 py-1.5 bg-white border border-gold-500/40 rounded-lg font-mono text-xs focus:outline-none focus:border-gold-500"
            />
          </div>
          <button type="submit" disabled={savingWebhookKey} className="px-4 py-1.5 btn-royal rounded-lg text-xs font-bold">
            {savingWebhookKey ? 'Saving...' : 'Save Webhook Key'}
          </button>
        </form>
      )}

      {trackingFormOpen && (`,
  'DomainCard webhookFormOpen JSX'
);

// 9. src/components/domains/DomainSenderList.tsx (inline sender edit)
assertReplace(
  'src/components/domains/DomainSenderList.tsx',
  `  const [deletingSenderId, setDeletingSenderId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);`,
  `  const [editingSenderId, setEditingSenderId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDailyLimit, setEditDailyLimit] = useState<number>(20);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingSenderId, setDeletingSenderId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);`,
  'DomainSenderList edit state'
);

assertReplace(
  'src/components/domains/DomainSenderList.tsx',
  `  const handleConfirmDelete = async () => {`,
  `  const handleStartEdit = (sender: Sender) => {
    setEditingSenderId(sender.id);
    setEditDisplayName(sender.displayName || '');
    setEditDailyLimit(sender.dailyLimit || 20);
  };

  const handleSaveEdit = async (senderId: string) => {
    setSavingEdit(true);
    try {
      await senderAPI.update(senderId, {
        displayName: editDisplayName.trim(),
        dailyLimit: Math.max(1, Number(editDailyLimit) || 20),
      });
      toast.success('Mailbox sender settings updated', 'Saved');
      setEditingSenderId(null);
      onRefresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update sender'), 'Error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {`,
  'DomainSenderList handleSaveEdit'
);

assertReplace(
  'src/components/domains/DomainSenderList.tsx',
  `          {senders.map((sender) => (
            <div key={sender.id} className="flex items-center justify-between p-3 bg-thistle-50/70 border border-gold-500/35 rounded-xl text-xs">
              <div>
                <span className="font-mono font-bold text-royal-950">{sender.localPart}@{domainName}</span>
                {sender.displayName && <span className="text-royal-800/75 ml-2 font-medium">"{sender.displayName}"</span>}
                <span className="text-thistle-500 ml-3 text-[11px]">
                  {sender.sentCountToday}/{sender.dailyLimit} sent today · warmup day {sender.warmupDay}
                </span>
              </div>
              <button
                onClick={() => setDeletingSenderId(sender.id)}
                className="text-thistle-500 hover:text-rose-600 text-xs font-medium transition-colors flex items-center gap-1"
              >
                <Icons.Trash />
                <span>Remove</span>
              </button>
            </div>
          ))}`,
  `          {senders.map((sender) => {
            const isEditing = editingSenderId === sender.id;
            return (
              <div key={sender.id} className="p-3 bg-thistle-50/70 border border-gold-500/35 rounded-xl text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="font-mono font-bold text-royal-950">{sender.localPart}@{domainName}</span>
                    {sender.displayName && <span className="text-royal-800/75 ml-2 font-medium">"{sender.displayName}"</span>}
                    <span className="text-thistle-500 ml-3 text-[11px]">
                      {sender.sentCountToday}/{sender.dailyLimit} sent today · warmup day {sender.warmupDay}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingSenderId(null) : handleStartEdit(sender))}
                      className="text-royal-700 hover:text-royal-950 font-bold text-xs"
                    >
                      {isEditing ? 'Cancel' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSenderId(sender.id)}
                      className="text-thistle-500 hover:text-rose-600 text-xs font-medium transition-colors flex items-center gap-1"
                    >
                      <Icons.Trash />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-gold-500/30 flex flex-wrap items-end gap-2">
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Display Name</label>
                      <input
                        type="text"
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        placeholder="Alex Mercer"
                        className="px-2.5 py-1 bg-white border border-gold-500/35 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Daily Limit</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={editDailyLimit}
                        onChange={(e) => setEditDailyLimit(Number(e.target.value))}
                        className="w-20 px-2.5 py-1 bg-white border border-gold-500/35 rounded-lg text-xs font-mono font-bold"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(sender.id)}
                      disabled={savingEdit}
                      className="px-3.5 py-1 btn-royal rounded-lg text-xs font-bold"
                    >
                      {savingEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}`,
  'DomainSenderList inline edit row'
);

// 10. AuthExperience cross-zone links + canonical URLs across frontend components & DeveloperDocs
assertReplace(
  'src/components/auth/AuthExperience.tsx',
  `        <nav className="hidden sm:flex items-center gap-6 text-xs font-bold text-royal-800">
          <a href="/deliverability" className="hover:text-royal-600 transition-colors">Deliverability</a>
          <a href="/pricing" className="hover:text-royal-600 transition-colors">Pricing</a>
          <a
            href="/docs"
            className="px-3.5 py-1.5 rounded-xl bg-white border border-gold-500/40 hover:bg-thistle-100 transition-colors glow-gold-hover"
          >
            Developer Docs &rarr;
          </a>
        </nav>`,
  `        <nav className="hidden sm:flex items-center gap-6 text-xs font-bold text-royal-800">
          <a href="https://midas.pyrexxai.com/deliverability" className="hover:text-royal-600 transition-colors">Deliverability</a>
          <a href="https://midas.pyrexxai.com/pricing" className="hover:text-royal-600 transition-colors">Pricing</a>
          <a
            href="https://midas.pyrexxai.com/docs"
            className="px-3.5 py-1.5 rounded-xl bg-white border border-gold-500/40 hover:bg-thistle-100 transition-colors glow-gold-hover"
          >
            Developer Docs &rarr;
          </a>
        </nav>`,
  'AuthExperience nav cross-zone links'
);

assertReplace(
  'src/components/auth/AuthExperience.tsx',
  `        <div className="flex gap-5 font-bold">
          <a href="/docs" className="hover:text-royal-800">API Docs</a>
        </div>`,
  `        <div className="flex gap-5 font-bold">
          <a href="https://midas.pyrexxai.com/docs" className="hover:text-royal-800">API Docs</a>
        </div>`,
  'AuthExperience footer cross-zone link'
);

assertReplace(
  'src/components/common/TokenTextarea.tsx',
  `      .replace(/\\{\\{complete_url\\}\\}/gi, 'https://midas-aem.vercel.app/api/public/town-crier/recover/demo?complete=1')
      .replace(/\\{\\{resume_url\\}\\}/gi, 'https://midas-aem.vercel.app/api/public/town-crier/recover/demo')
      .replace(/\\{\\{artifact:([a-z0-9_-]+)\\}\\}/gi, 'https://midas-aem.vercel.app/assets/$1')`,
  `      .replace(/\\{\\{complete_url\\}\\}/gi, 'https://midas.pyrexxai.com/api/public/town-crier/recover/demo?complete=1')
      .replace(/\\{\\{resume_url\\}\\}/gi, 'https://midas.pyrexxai.com/api/public/town-crier/recover/demo')
      .replace(/\\{\\{artifact:([a-z0-9_-]+)\\}\\}/gi, 'https://midas.pyrexxai.com/assets/$1')`,
  'TokenTextarea canonical preview URLs'
);

assertReplace(
  'src/components/townCrier/GongQuickstartModal.tsx',
  `  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://midas-aem.vercel.app';`,
  `  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';`,
  'GongQuickstartModal canonical origin'
);

assertReplace(
  'src/components/townCrier/drawers/TownCrierEmbedDrawer.tsx',
  `  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://midas-aem.vercel.app';`,
  `  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';`,
  'TownCrierEmbedDrawer canonical origin'
);

assertReplace(
  'src/pages/DeveloperDocs.tsx',
  `  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://midas-aem.vercel.app';`,
  `  const origin =
    typeof window !== 'undefined' && !window.location.hostname.endsWith('.vercel.app')
      ? window.location.origin
      : 'https://midas.pyrexxai.com';`,
  'DeveloperDocs canonical origin'
);

assertReplace(
  'src/pages/DeveloperDocs.tsx',
  `                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_BASE_URL</td><td className="py-2.5 px-4">Server / Client</td><td className="py-2.5 px-4">Target MIDAS host URL (defaults to <code className="font-mono">https://midas-aem.vercel.app</code>).</td></tr>`,
  `                  <tr><td className="py-2.5 px-4 font-mono font-bold text-royal-700">MIDAS_BASE_URL</td><td className="py-2.5 px-4">Server / Client</td><td className="py-2.5 px-4">Target MIDAS host URL (defaults to <code className="font-mono">https://midas.pyrexxai.com</code>).</td></tr>`,
  'DeveloperDocs env matrix default base URL'
);

assertReplace(
  'src/pages/DeveloperDocs.tsx',
  `// 1. app/api/midas/subscribe/route.ts (reads server-only process.env.MIDAS_API_KEY)
export { POST } from '@midas-aem/client/next';`,
  `// 1. app/api/midas/subscribe/route.ts (reads server-only process.env.MIDAS_API_KEY)
export { GET, POST } from '@midas-aem/client/next';`,
  'DeveloperDocs Next proxy GET, POST export'
);

assertReplace(
  'src/pages/DeveloperDocs.tsx',
  `# 3. Direct operational CLI (repository root)
node cli/midas.js login --key midas_live_YOUR_KEY --url \${origin}
node cli/midas.js stats
node cli/midas.js gongs list
node cli/midas.js subscribers add --email "lead@acme.com" --name "Alex" --gong weekly-alpha\``,
  `# 3. Programmatic TypeScript / Python Quick One-Liners
npx tsx -e "import { MidasClient } from '@midas-aem/client'; const m = new MidasClient(); console.log(await m.getStats());"
python -c "from midas_aem import MidasClient; print(MidasClient().get_stats())"\``,
  'DeveloperDocs replace retired cli/midas.js reference'
);

// 11. Update Vitest PlanGuard mock for atomic upsert (Resilient check: skip if already applied)
const testBuffer = readNormalized('tests/queuesAndPersonalisation.test.ts');
if (!testBuffer.content.includes('upsert: vi.fn()')) {
  assertReplace(
    'tests/queuesAndPersonalisation.test.ts',
    `    subscription: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },`,
    `    subscription: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },`,
    'queuesAndPersonalisation test subscription upsert mock'
  );
} else {
  console.log('• [ALREADY APPLIED] "queuesAndPersonalisation test subscription upsert mock" in tests/queuesAndPersonalisation.test.ts');
}

if (!testBuffer.content.includes('mocks.prismaMock.subscription.upsert.mockResolvedValue({')) {
  assertReplace(
    'tests/queuesAndPersonalisation.test.ts',
    `    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.findUnique.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });`,
    `    mocks.prismaMock.user.findUnique.mockResolvedValue({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValue({
      plan: 'SCOUT',
      status: 'ACTIVE',
      emailsSentThisMonth: 0,
      aiCreditsUsed: 0,
      periodResetAt: new Date(),
    });`,
    'queuesAndPersonalisation test emailQueue subscription upsert stub'
  );
} else {
  console.log('• [ALREADY APPLIED] "queuesAndPersonalisation test emailQueue subscription upsert stub" in tests/queuesAndPersonalisation.test.ts');
}

if (!testBuffer.content.includes('mocks.prismaMock.subscription.upsert.mockResolvedValueOnce({')) {
  assertReplace(
    'tests/queuesAndPersonalisation.test.ts',
    `    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: false });
    mocks.prismaMock.subscription.findUnique.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 25,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.$queryRaw.mockResolvedValueOnce([]);

    await expect(guard.consumeAiCredits('00000000-0000-0000-0000-000000000002', 1, false)).rejects.toThrow(
      /Monthly AI credit allowance/
    );

    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: true });
    mocks.prismaMock.subscription.findUnique.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 999,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });`,
    `    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: false });
    mocks.prismaMock.subscription.upsert.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 25,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });
    mocks.prismaMock.$queryRaw.mockResolvedValueOnce([]);

    await expect(guard.consumeAiCredits('00000000-0000-0000-0000-000000000002', 1, false)).rejects.toThrow(
      /Monthly AI credit allowance/
    );

    mocks.prismaMock.user.findUnique.mockResolvedValueOnce({ isAdmin: true });
    mocks.prismaMock.subscription.upsert.mockResolvedValueOnce({
      plan: 'SCOUT',
      status: 'ACTIVE',
      aiCreditsUsed: 999,
      emailsSentThisMonth: 0,
      periodResetAt: new Date(),
    });`,
    'queuesAndPersonalisation test PlanGuard subscription upsert stubs'
  );
} else {
  console.log('• [ALREADY APPLIED] "queuesAndPersonalisation test PlanGuard subscription upsert stubs" in tests/queuesAndPersonalisation.test.ts');
}

// 12. AGENTS.md Sprint 1 Contribution Log
assertReplace(
  'AGENTS.md',
  `| 2026-11-27 | Staff Principal | Sprint Phase 1 & Stage 3C | Fixed GH Actions \`npm ci\`, added consolidated schema migration, \`midas_pk_\` Gong Publishable Keys, \`CaptureSession\` Cart Recovery, \`match-host\` + 4-color Palette System, Typo Catcher, Geo/Device/UTM, Cross-Engine Collision Guard, Powered-by-MIDAS badge, Embeddable Reader Counter, 1-Click Send Preview, Inline \`{{\` Autocomplete, Stack Recipes, and \`@midas-aem/client\` v1.3.0 (\`./next\` Zero-CLI Proxy). |`,
  `| 2026-11-27 | Staff Principal | Sprint Phase 1 & Stage 3C | Fixed GH Actions \`npm ci\`, added consolidated schema migration, \`midas_pk_\` Gong Publishable Keys, \`CaptureSession\` Cart Recovery, \`match-host\` + 4-color Palette System, Typo Catcher, Geo/Device/UTM, Cross-Engine Collision Guard, Powered-by-MIDAS badge, Embeddable Reader Counter, 1-Click Send Preview, Inline \`{{\` Autocomplete, Stack Recipes, and \`@midas-aem/client\` v1.3.0 (\`./next\` Zero-CLI Proxy). |
| 2026-12-08 | Staff Principal | Sprint 1A & 1B | Standardized \`Pyrexx-AI\` 3-repo pipeline, consolidated \`seoExtensions\` into \`seoRenderer.service.ts\`, fixed \`tc_*\` bounce/complaint handling, collaborator \`ownerId\` attribution, Next.js \`GET/POST\` proxy, MIME SSRF guard, atomic \`Subscription\` upsert, UTC quotas + retries, Python SDK parity, UI fixes (\`Home\`, \`TownCrier\`, \`UploadArea\`, \`Inbox\`, \`Domains\`, \`CampaignDetail\`, \`AuthExperience\`), and \`sprint1Hardening.test.ts\`. |`,
  'AGENTS contribution log Sprint 1'
);

// Commit phase: write only after ALL replacements matched or are satisfied cleanly!
let changedCount = 0;
for (const [relPath, rec] of fileBuffers.entries()) {
  if (!rec.dirty) continue;
  const out = rec.hadCrlf ? rec.content.replace(/\n/g, '\r\n') : rec.content;
  fs.writeFileSync(path.join(root, relPath), out, 'utf8');
  console.log(`✓ Patched ${relPath}`);
  changedCount++;
}

console.log(`\nSprint 1B patcher completed cleanly (${changedCount} file(s) updated).`);