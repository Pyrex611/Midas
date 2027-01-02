import { friendlyError } from '../lib/friendlyError';
import type { IntegrationPlanFile, IntegrationPreset } from '../lib/integrationTypes';
import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 300000,
});

api.interceptors.request.use((config) => {
  const operatorToken = sessionStorage.getItem('midas_operator_token');
  if (operatorToken) {
    config.headers['x-operator-token'] = operatorToken;
  }

  return config;
});

const rawErrorMessage = (err: any, fallback: string): string => {
  if (!err) return fallback;
  if (typeof err === 'string') return err;

  const data = err.response?.data;
  if (data) {
    if (typeof data.error === 'string') return data.error;
    if (typeof data.message === 'string') return data.message;
    if (typeof data === 'string') return data;
    if (data.error && typeof data.error === 'object') {
      if (typeof data.error.message === 'string') return data.error.message;
      return JSON.stringify(data.error);
    }
  }

  if (err.message && typeof err.message === 'string') return err.message;
  return fallback;
};

export const getErrorMessage = (err: any, fallback: string = 'An unexpected error occurred'): string =>
  friendlyError(rawErrorMessage(err, fallback), err?.response?.status);

export const userAPI = {
  getDashboardSummary: () => api.get('/user/dashboard-summary'),
  getProfile: () => api.get('/user/profile'),
  updateProfile: (data: { name: string }) => api.put('/user/profile', data),
};

export const githubAPI = {
  getStatus: (verify = false) => api.get('/github/status', { params: verify ? { verify: 1 } : undefined }),
  connectPat: (token: string, selectedRepo?: string) => api.post('/github/connect-pat', { token, selectedRepo }),
  connectInstallation: (installationId: string) => api.post('/github/connect-installation', { installationId }),
  disconnect: () => api.delete('/github/disconnect'),
  listRepos: () => api.get('/github/repos'),
  repoTree: (repo: string) => api.get('/github/repo-tree', { params: { repo } }),
  prStatus: (repo: string, number: number | string) => api.get('/github/pr-status', { params: { repo, number } }),
  listJobs: (limit?: number) => api.get('/github/jobs', { params: limit ? { limit } : undefined }),
  planPr: (
    data: { repoFullName: string; preset?: IntegrationPreset; goal?: string; gongSlug?: string },
    opts?: { onProgress?: (job: any) => void; onStarted?: (jobId: string) => void }
  ) => runBackgroundJob('/github/plan-pr', data, opts),
  openPr: (
    data: {
      repoFullName: string;
      baseBranch?: string;
      branchName?: string;
      preset?: IntegrationPreset;
      planToken?: string;
      prTitle: string;
      prBody: string;
      files: IntegrationPlanFile[];
    },
    opts?: { onProgress?: (job: any) => void; onStarted?: (jobId: string) => void }
  ) => runBackgroundJob('/github/open-pr', data, opts),
};

export const migratorAPI = {
  importCsv: (file: File, opts: { source: 'mailchimp' | 'beehiiv' | 'kit' | 'instantly'; targetMode: 'TOWN_CRIER' | 'CAMPAIGN_LEADS'; gongId?: string; campaignId?: string }) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('source', opts.source);
    fd.append('targetMode', opts.targetMode);
    if (opts.gongId) fd.append('gongId', opts.gongId);
    if (opts.campaignId) fd.append('campaignId', opts.campaignId);
    return api.post('/migrator/csv', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  importBeehiivApi: (data: { apiKey: string; publicationId: string; gongId?: string }) =>
    api.post('/migrator/beehiiv-api', data),
};

export const referralAPI = {
  getMe: () => api.get('/referrals/me'),
  updateSettings: (data: { code?: string; payoutMethod?: string; payoutDetails?: string }) =>
    api.patch('/referrals/settings', data),
  attribute: (code: string) => api.post('/referrals/attribute', { code }),
};

export const oauthAPI = {
  getClientInfo: (params: Record<string, string>) => api.get('/oauth/client-info', { params }),
  approve: (data: {
    decision: 'allow' | 'deny';
    consentId: string;
    scopes: string[];
  }) => api.post('/oauth/approve', data),
  listGrants: () => api.get('/oauth/grants'),
  revokeGrant: (id: string) => api.delete(`/oauth/grants/${id}`),
};

export const userSettingsAPI = {
  get: () => api.get('/user/settings'),
  update: (data: any) => api.put('/user/settings', data),
};

export const configAPI = {
  get: () => api.get('/config'),
};

export const billingAPI = {
  getStatus: () => api.get('/billing/status'),
  checkout: (plan: 'CHIEF' | 'SYNDICATE', billingCycle: 'monthly' | 'annual' = 'monthly') =>
    api.post('/billing/checkout', { plan, billingCycle }),
  cancel: () => api.post('/billing/cancel'),
};

export const sandboxAPI = {
  getStatus: () => api.get('/sandbox/status'),
  sendTest: (data?: { subject?: string; body?: string }) => api.post('/sandbox/test-send', data || {}),
};

export const eventAPI = {
  track: (data: { email: string; eventName: string; properties?: Record<string, any>; idempotencyKey?: string }) =>
    api.post('/events/track', data),
  listLogs: () => api.get('/events/logs'),
  listRules: () => api.get('/events/rules'),
  createRule: (data: any) => api.post('/events/rules', data),
  toggleRule: (id: string, isActive: boolean) => api.patch(`/events/rules/${id}`, { isActive }),
  deleteRule: (id: string) => api.delete(`/events/rules/${id}`),
};

export const knowledgeAPI = {
  listBases: () => api.get('/knowledge'),
  createBase: (data: { name: string; description?: string; isDefault?: boolean }) =>
    api.post('/knowledge/bases', data),
  updateBase: (id: string, data: { name?: string; description?: string; isDefault?: boolean }) =>
    api.put(`/knowledge/bases/${id}`, data),
  deleteBase: (id: string) => api.delete(`/knowledge/bases/${id}`),
  addTextResource: (baseId: string, data: { title: string; content: string }) =>
    api.post(`/knowledge/bases/${baseId}/resources/text`, data),
  crawlSite: (baseId: string, data: { url: string; maxPages?: number }) =>
    api.post(`/knowledge/bases/${baseId}/resources/crawl`, data),
  scrapeUrlResource: (baseId: string, data: { url: string; title?: string }) =>
    api.post(`/knowledge/bases/${baseId}/resources/url`, data),
  uploadFileResource: (baseId: string, file: File, title?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (title) formData.append('title', title);
    return api.post(`/knowledge/bases/${baseId}/resources/file`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  updateResource: (resourceId: string, data: { title?: string; content?: string; isActive?: boolean }) =>
    api.put(`/knowledge/resources/${resourceId}`, data),
  deleteResource: (resourceId: string) => api.delete(`/knowledge/resources/${resourceId}`),
  attachToEntity: (targetType: 'campaign' | 'gong' | 'broadcast', targetId: string, knowledgeBaseId: string | null) =>
    api.post('/knowledge/attach', { targetType, targetId, knowledgeBaseId }),
};

export const artifactAPI = {
  list: (filters?: { campaignId?: string; gongId?: string; broadcastId?: string }) =>
    api.get('/artifacts', { params: filters }),
  getUsage: (filters?: { campaignId?: string; gongId?: string; broadcastId?: string }) =>
    api.get('/artifacts/usage', { params: filters }),
  createUploadUrl: (data: {
    filename: string;
    contentType?: string;
    sizeBytes?: number;
    title?: string;
    slug?: string;
    description?: string;
    usagePrompt?: string;
    attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
    isOneTime?: boolean;
    campaignId?: string | null;
    gongId?: string | null;
    broadcastId?: string | null;
  }) => api.post('/artifacts/upload-url', data),
  finalizeUpload: (data: {
    uploadToken?: string;
    storagePath?: string;
    filename?: string;
    contentType?: string;
    sizeBytes?: number;
    title?: string;
    slug?: string;
    description?: string;
    usagePrompt?: string;
    attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
    isOneTime?: boolean;
    campaignId?: string | null;
    gongId?: string | null;
    broadcastId?: string | null;
  }) => api.post('/artifacts/finalize', data),
  listEvents: (id: string, limit = 50) => api.get(`/artifacts/${id}/events`, { params: { limit } }),
  createAdaptive: (data: {
    title: string;
    slug?: string;
    description?: string;
    usagePrompt?: string;
    templateBody: string;
    format?: 'MARKDOWN' | 'HTML';
    defaults?: Record<string, string> | null;
    url?: string | null;
    isOneTime?: boolean;
    campaignId?: string | null;
    gongId?: string | null;
    broadcastId?: string | null;
  }) => api.post('/artifacts/adaptive', data),
  updateAdaptive: (
    id: string,
    data: {
      title?: string;
      slug?: string;
      description?: string | null;
      usagePrompt?: string | null;
      templateBody?: string;
      format?: 'MARKDOWN' | 'HTML';
      defaults?: Record<string, string> | null;
      url?: string | null;
      isOneTime?: boolean;
    }
  ) => api.put(`/artifacts/adaptive/${id}`, data),
  previewAdaptive: (id: string, sample?: Record<string, unknown>) =>
    api.post(`/artifacts/adaptive/${id}/preview`, sample ? { sample } : {}),
  createLink: (data: {
    title: string;
    slug?: string;
    excerpt?: string;
    seoDescription?: string;
    coverImageUrl?: string;
    deliveryMode?: string;
    scheduledFor?: string;
    description?: string;
    usagePrompt?: string;
    url: string;
    type?: 'LINK' | 'DOCUMENT' | 'IMAGE';
    attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
    isOneTime?: boolean;
    campaignId?: string | null;
    gongId?: string | null;
    broadcastId?: string | null;
  }) => api.post('/artifacts/link', data),
  uploadFile: (
    file: File,
    meta?: {
      title?: string;
      slug?: string;
      excerpt?: string;
      seoDescription?: string;
      coverImageUrl?: string;
      deliveryMode?: string;
      scheduledFor?: string;
      description?: string;
      usagePrompt?: string;
      attachmentMode?: 'LINK' | 'MIME_ATTACHMENT';
      isOneTime?: boolean;
      campaignId?: string | null;
      gongId?: string | null;
      broadcastId?: string | null;
    }
  ) => {
    const formData = new FormData();
    formData.append('file', file);
    if (meta?.title) formData.append('title', meta.title);
    if (meta?.slug) formData.append('slug', meta.slug);
    if (meta?.description) formData.append('description', meta.description);
    if (meta?.usagePrompt) formData.append('usagePrompt', meta.usagePrompt);
    if (meta?.attachmentMode) formData.append('attachmentMode', meta.attachmentMode);
    if (meta?.isOneTime !== undefined) formData.append('isOneTime', String(meta.isOneTime));
    if (meta?.campaignId) formData.append('campaignId', meta.campaignId);
    if (meta?.gongId) formData.append('gongId', meta.gongId);
    if (meta?.broadcastId) formData.append('broadcastId', meta.broadcastId);
    return api.post('/artifacts/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  delete: (id: string) => api.delete(`/artifacts/${id}`),
};

export const notificationAPI = {
  get: (limit = 20) => api.get('/notifications', { params: { limit } }),
  markRead: (id: string) => api.patch(`/notifications/${id}/read`),
  markAllRead: () => api.post('/notifications/read-all'),
};

export const supportAPI = {
  chat: (message: string, history: Array<{ role: 'user' | 'bot'; text: string }>) => api.post('/support/chat', { message, history }),
  ticket: (message: string, page: string) => api.post('/support/ticket', { message, page }),
};

export const apiKeyAPI = {
  list: () => api.get('/api-keys'),
  create: (label: string, scopes?: string[], project?: { projectId?: string; projectSlug?: string }) =>
    api.post('/api-keys', { label, scopes, ...(project || {}) }),
  reveal: (id: string) => api.get(`/api-keys/${id}/reveal`),
  revoke: (id: string) => api.delete(`/api-keys/${id}`),
};

export const transactionalAPI = {
  send: (data: any) => api.post('/transactional/send', data),
  sendTest: (data: any) => api.post('/transactional/send-test', data),
  usage: () => api.get('/transactional/usage'),
  listProjects: () => api.get('/transactional/projects'),
  updateProject: (slug: string, data: { attachmentsEnabled?: boolean }) => api.patch(`/transactional/projects/${encodeURIComponent(slug)}`, data),
  listMembers: () => api.get('/transactional/members'),
  addMember: (data: { email: string; role: string }) => api.post('/transactional/members', data),
  updateMember: (id: string, data: { role: string }) => api.patch(`/transactional/members/${encodeURIComponent(id)}`, data),
  removeMember: (id: string) => api.delete(`/transactional/members/${encodeURIComponent(id)}`),
  listAuditLogs: (params?: { limit?: number }) => api.get('/transactional/audit-logs', { params }),
  listTemplates: () => api.get('/transactional/templates'),
  getTemplate: (slug: string) => api.get(`/transactional/templates/${encodeURIComponent(slug)}`),
  createTemplate: (data: any) => api.post('/transactional/templates', data),
  updateTemplate: (slug: string, data: any) => api.patch(`/transactional/templates/${encodeURIComponent(slug)}`, data),
  deleteTemplate: (slug: string) => api.delete(`/transactional/templates/${encodeURIComponent(slug)}`),
  preview: (slug: string, variables: Record<string, any>) =>
    api.post(`/transactional/templates/${encodeURIComponent(slug)}/preview`, { variables }),
  sendTemplateTest: (slug: string, variables: Record<string, any>) =>
    api.post(`/transactional/templates/${encodeURIComponent(slug)}/send-test`, { variables }),
  listLogs: (params?: Record<string, any>) => api.get('/transactional/logs', { params }),
  getLog: (id: string) => api.get(`/transactional/logs/${encodeURIComponent(id)}`),
  retryLog: (id: string) => api.post(`/transactional/logs/${encodeURIComponent(id)}/retry`),
  listGroups: () => api.get('/transactional/groups'),
  createGroup: (data: { slug: string; name: string; emails: string[]; active?: boolean }) => api.post('/transactional/groups', data),
  deleteGroup: (slug: string) => api.delete(`/transactional/groups/${encodeURIComponent(slug)}`),
  brevoStatus: (domain?: string) => api.get('/transactional/esp/brevo', { params: domain ? { domain } : undefined }),
  connectBrevo: (data: { domainName: string; apiKey?: string; senderEmail?: string; webhookToken?: string; smtpLogin?: string; smtpKey?: string }) =>
    api.post('/transactional/esp/brevo/connect', data),
  verifyBrevo: (data: { domainName?: string; senderEmail?: string }) => api.post('/transactional/esp/brevo/verify', data),
};

export const registrarAPI = {
  search: (domains: string[]) => api.post('/registrar/search', { domains }),
  contactSchema: (domain: string) => api.get('/registrar/contact-schema', { params: { domain } }),
  orders: () => api.get('/registrar/orders'),
  order: (id: string) => api.get(`/registrar/orders/${encodeURIComponent(id)}`),
  buy: (domain: string, data: any) => api.post(`/registrar/domains/${encodeURIComponent(domain)}/buy`, data),
  renew: (domain: string, data: any) => api.post(`/registrar/domains/${encodeURIComponent(domain)}/renew`, data),
  listRecords: (domain: string) => api.get(`/registrar/domains/${encodeURIComponent(domain)}/records`),
  createRecord: (domain: string, data: any) => api.post(`/registrar/domains/${encodeURIComponent(domain)}/records`, data),
  updateRecord: (domain: string, recordId: string, data: any) => api.patch(`/registrar/domains/${encodeURIComponent(domain)}/records/${encodeURIComponent(recordId)}`, data),
  deleteRecord: (domain: string, recordId: string) => api.delete(`/registrar/domains/${encodeURIComponent(domain)}/records/${encodeURIComponent(recordId)}`),
};

export const catalogAPI = {
  listSources: () => api.get('/catalog/sources'),
  createSource: (data: { name: string; type?: string; url?: string; currency?: string; fieldMapping?: Record<string, string> }) => api.post('/catalog/sources', data),
  syncSource: (id: string) => api.post(`/catalog/sources/${encodeURIComponent(id)}/sync`),
  listItems: (params?: { sourceId?: string; q?: string; category?: string; available?: boolean }) => api.get('/catalog/items', { params }),
  listMedia: () => api.get('/catalog/media'),
};

export const webhookAPI = {
  list: () => api.get('/user/webhooks'),
  create: (data: { targetUrl: string; events: string[] }) => api.post('/user/webhooks', data),
  delete: (id: string) => api.delete(`/user/webhooks/${id}`),
  test: (id: string) => api.post(`/user/webhooks/${id}/test`),
  getDeliveries: (id: string) => api.get(`/user/webhooks/${id}/deliveries`),
  replayDelivery: (deliveryId: string) => api.post(`/user/webhooks/deliveries/${deliveryId}/replay`),
};

export const leadAPI = {
  upload: (file: File, verifyEmails: boolean = false, columnMapping?: string, campaignId?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('verifyEmails', String(verifyEmails));
    if (columnMapping) formData.append('columnMapping', columnMapping);
    if (campaignId) formData.append('campaignId', campaignId);
    return api.post('/leads/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  getJobs: () => api.get('/leads/jobs'),
  previewIntake: (data: FormData | Record<string, any>) =>
    data instanceof FormData
      ? api.post('/leads/intake/preview', data, { headers: { 'Content-Type': 'multipart/form-data' } })
      : api.post('/leads/intake/preview', data),
  importIntake: (data: FormData | Record<string, any>) =>
    data instanceof FormData
      ? api.post('/leads/intake/import', data, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 })
      : api.post('/leads/intake/import', data, { timeout: 120000 }),
  getBlocklist: () => api.get('/leads/blocklist'),
  addBlocklist: (pattern: string, scope: 'all' | 'cold_outreach' | 'newsletter' = 'all', reason?: string) =>
    api.post('/leads/blocklist', { pattern, scope, reason: reason?.trim() || undefined }),
  deleteBlocklist: (id: string) => api.delete(`/leads/blocklist/${id}`),
  getAll: (page = 1, pageSize = 20, status?: string, campaignId?: string, q?: string) =>
    api.get('/leads', { params: { page, pageSize, status, campaignId, q: q || undefined } }),
  get: (id: string) => api.get(`/leads/${id}`),
  getActivity: (id: string, limit = 100) => api.get(`/leads/${id}/activity`, { params: { limit } }),
  enrich: (id: string) => api.post(`/leads/${id}/enrich`),
  update: (id: string, data: any) => api.put(`/leads/${id}`, data),
  delete: (id: string) => api.delete(`/leads/${id}`),
};

export const campaignAPI = {
  create: (data: {
    name: string;
    description?: string;
    context?: string;
    reference?: string;
    senderName?: string;
    leadIds?: string[];
    autoReplyEnabled?: boolean;
    sendHourUTC?: number;
    objective?: string;
    targetTool?: string;
    extendedObjective?: string;
  }) => api.post('/campaigns', data),

  getAll: () => api.get('/campaigns'),
  get: (id: string) => api.get(`/campaigns/${id}`),
  getHealth: (id: string) => api.get(`/campaigns/${id}/health`),
  pause: (id: string) => api.post(`/campaigns/${id}/pause`),
  resume: (id: string) => api.post(`/campaigns/${id}/resume`),
  reconcileQueue: (id: string) => api.post(`/campaigns/${id}/reconcile-queue`),
  repersonalizeQueue: (id: string) => api.post(`/campaigns/${id}/repersonalize-queue`),
  dispatchNow: (id: string) => api.post(`/campaigns/${id}/dispatch-now`),

  addLeads: (campaignId: string, leadIds: string[]) =>
    api.post(`/campaigns/${campaignId}/leads`, { leadIds }),

  updateAutoReply: (id: string, data: { autoReplyEnabled: boolean }) =>
    api.put(`/campaigns/${id}/auto-reply`, data),

  getFollowUpSteps: (id: string) => api.get(`/campaigns/${id}/followup-steps`),
  setFollowUpSteps: (id: string, steps: any[]) => api.post(`/campaigns/${id}/followup-steps`, { steps }),
  deleteFollowUpStep: (id: string, stepId: string) => api.delete(`/campaigns/${id}/followup-steps/${stepId}`),
  updateSendHour: (id: string, sendHourUTC: number) => api.put(`/campaigns/${id}/send-hour`, { sendHourUTC }),

  getLeadThread: (campaignId: string, leadId: string) =>
    api.get(`/campaigns/${campaignId}/leads/${leadId}/thread`),

  updateScheduledEmail: (campaignId: string, pendingId: string, data: { subject: string; body: string }) =>
    api.put(`/campaigns/${campaignId}/scheduled/${pendingId}`, data),

  sendScheduledEmailNow: (campaignId: string, pendingId: string) =>
    api.post(`/campaigns/${campaignId}/scheduled/${pendingId}/send-now`),

  previewLeadWithDraft: (campaignId: string, leadId: string, draftId: string) =>
    api.get(`/campaigns/${campaignId}/leads/${leadId}/preview/${draftId}`),

  sendLeadEmail: (campaignId: string, leadId: string) =>
    api.post(`/campaigns/${campaignId}/leads/${leadId}/send`),

  getReplyDraft: (campaignId: string, leadId: string) =>
    api.get(`/campaigns/${campaignId}/leads/${leadId}/reply-draft`),

  generateReplyDraft: (campaignId: string, leadId: string) =>
    api.post(`/campaigns/${campaignId}/leads/${leadId}/generate-reply-draft`),

  sendReplyDraft: (campaignId: string, leadId: string, data: { subject: string; body: string }) =>
    api.post(`/campaigns/${campaignId}/leads/${leadId}/send-reply-draft`, data),

  getDrafts: (campaignId: string) => api.get(`/campaigns/${campaignId}/drafts`),
  updateDraft: (campaignId: string, draftId: string, data: { subject?: string; body?: string; tone?: string }) =>
    api.put(`/campaigns/${campaignId}/drafts/${draftId}`, data),
  deleteDraft: (campaignId: string, draftId: string) => api.delete(`/campaigns/${campaignId}/drafts/${draftId}`),
  createCustomDraft: (campaignId: string, data: { subject: string; body: string }) =>
    api.post(`/campaigns/${campaignId}/drafts/custom`, data),
  generateDraft: (campaignId: string) =>
    api.post(`/campaigns/${campaignId}/drafts/generate`),
  generateAdaptivePortfolio: (campaignId: string, tone?: string) =>
    api.post(`/campaigns/${campaignId}/drafts/adaptive-portfolio`, { tone }),
  updateActiveHours: (
    id: string,
    data: {
      activeStartHour?: number | null;
      activeEndHour?: number | null;
      timezone?: string;
      useRecipientTimezone?: boolean;
      pauseOnNewsletterSignup?: boolean;
    }
  ) => api.put(`/campaigns/${id}/active-hours`, data),
  generateStepDraft: (campaignId: string, stepNumber: number) =>
    api.post(`/campaigns/${campaignId}/steps/${stepNumber}/generate-draft`),

  gradeDraft: (campaignId: string, data: { subject: string; body: string }) =>
    api.post(`/campaigns/${campaignId}/drafts/grade`, data),

  sendDraftPreview: (campaignId: string, data: { subject: string; body: string }) =>
    api.post(`/campaigns/${campaignId}/drafts/test-preview`, data),

  getCampaignSenders: (campaignId: string) => api.get(`/campaigns/${campaignId}/senders`),
  addSenderToCampaign: (campaignId: string, senderId: string) => api.post(`/campaigns/${campaignId}/senders`, { senderId }),
  removeSenderFromCampaign: (campaignId: string, senderId: string) => api.delete(`/campaigns/${campaignId}/senders/${senderId}`),

  getMyInvites: () => api.get('/campaigns/invites/my'),
  acceptInvite: (token: string) => api.post(`/campaigns/invites/${token}/accept`),
  createInvite: (campaignId: string, data: { email: string; role: string }) =>
    api.post(`/campaigns/${campaignId}/invites`, data),

  updateStrategy: (
    campaignId: string,
    data: {
      objective?: string;
      targetTool?: string;
      extendedObjective?: string;
      context?: string;
      reference?: string;
      senderName?: string;
    }
  ) => api.put(`/campaigns/${campaignId}/strategy`, data),

  update: (id: string, data: any) => api.put(`/campaigns/${id}`, data),
  delete: (id: string) => api.delete(`/campaigns/${id}`),
};

export const domainAPI = {
  getAll: () => api.get('/domains'),
  connect: (
    domainName: string,
    mailgunApiKey: string,
    region?: 'us' | 'eu',
    testRecipientEmail?: string,
    mailgunWebhookKey?: string
  ) => api.post('/domains', { domainName, mailgunApiKey, region, testRecipientEmail, mailgunWebhookKey }),
  connectEsp: (data: {
    domainName: string;
    espProvider: 'resend' | 'smtp';
    apiKey?: string;
    smtpConfig?: { host: string; port: number; secure: boolean; user: string; pass: string };
  }) => api.post('/domains/esp', data),
  connectMailbox: (data: {
    email: string;
    mode: 'gmail' | 'custom';
    appPassword?: string;
    smtp?: { host: string; port: number; secure: boolean; user: string; pass: string };
    imap?: { host: string; port: number; secure: boolean; user: string; pass: string };
    testRecipientEmail?: string;
    displayName?: string;
  }) => api.post('/domains/mailbox', data, { timeout: 120000 }),
  retrySendTest: (id: string, testRecipientEmail?: string) => api.post(`/domains/${id}/send-test`, { testRecipientEmail }),
  resetReceivingTest: (id: string) => api.post(`/domains/${id}/receiving-test/reset`),
  checkReceivingTest: (id: string) => api.get(`/domains/${id}/receiving-test`),
  inspectDns: (id: string, dkimSelector?: string) =>
    api.get(`/domains/${id}/dns-inspect`, { params: dkimSelector ? { dkimSelector } : undefined }),
  setTrackingDomain: (id: string, trackingDomain: string) =>
    api.post(`/domains/${id}/tracking-domain`, { trackingDomain }),
  getSnapshots: (id: string, days = 14) =>
    api.get(`/domains/${id}/snapshots`, { params: { days } }),
  updateResendWebhook: (id: string, resendWebhookSecret?: string | null) =>
    api.patch(`/domains/${id}/resend-webhook`, { resendWebhookSecret }),
  updateWebhookKey: (id: string, mailgunWebhookKey?: string | null) =>
    api.patch(`/domains/${id}/webhook-key`, { mailgunWebhookKey }),
  updateImapConfig: (id: string, data: { host?: string; port?: number; secure?: boolean; user?: string; pass?: string }) =>
    api.patch(`/domains/${id}/imap-config`, data),
  delete: (id: string) => api.delete(`/domains/${id}`),
  checkDmarcBimi: (id: string) => api.get(`/domains/${id}/dmarc-bimi`),
  updateBimi: (id: string, data: { bimiEnabled: boolean; bimiSvgUrl?: string; bimiVmcUrl?: string }) =>
    api.post(`/domains/${id}/bimi`, data),
};

export const senderAPI = {
  listAll: () => api.get('/domains/senders/all'),
  listForDomain: (domainId: string) => api.get(`/domains/${domainId}/senders`),
  create: (domainId: string, localPart: string, displayName?: string, dailyLimit?: number) =>
    api.post(`/domains/${domainId}/senders`, { localPart, displayName, dailyLimit }),
  update: (senderId: string, data: { displayName?: string; dailyLimit?: number; status?: 'active' | 'paused' }) =>
    api.patch(`/domains/senders/${senderId}`, data),
  delete: (senderId: string) => api.delete(`/domains/senders/${senderId}`),
};

export const townCrierAPI = {
  getAnalytics: () => api.get('/town-crier/analytics'),
  getGongs: () => api.get('/town-crier/gongs'),
  createGong: (data: any) => api.post('/town-crier/gongs', data),
  updateGong: (id: string, data: any) => api.put(`/town-crier/gongs/${id}`, data),
  deleteGong: (id: string) => api.delete(`/town-crier/gongs/${id}`),
  rotateGongKey: (id: string) => api.post(`/town-crier/gongs/${id}/rotate-key`),

  getSequenceSteps: (gongId: string) => api.get(`/town-crier/gongs/${gongId}/sequences`),
  createSequenceStep: (
    gongId: string,
    data: {
      subject: string;
      body: string;
      delayHours: number;
      templateStyle?: string | null;
      artifactId?: string | null;
      enabled?: boolean;
    }
  ) => api.post(`/town-crier/gongs/${gongId}/sequences`, data),
  updateSequenceStep: (
    stepId: string,
    data: {
      subject?: string;
      body?: string;
      delayHours?: number;
      templateStyle?: string | null;
      artifactId?: string | null;
      enabled?: boolean;
    }
  ) => api.put(`/town-crier/sequences/${stepId}`, data),
  deleteSequenceStep: (stepId: string) => api.delete(`/town-crier/sequences/${stepId}`),
  reorderSequenceSteps: (gongId: string, stepIds: string[]) =>
    api.post(`/town-crier/gongs/${gongId}/sequences/reorder`, { stepIds }),
  sendSequenceTest: (data: {
    gongId?: string;
    stepId?: string;
    subject?: string;
    body?: string;
    delayHours?: number;
    templateStyle?: string | null;
    artifactId?: string | null;
  }) => api.post('/town-crier/sequences/test', data),
  triggerSequenceSweep: () => api.post('/town-crier/sequences/sweep'),

  getBroadcasts: () => api.get('/town-crier/broadcasts'),
  createBroadcast: (data: {
    subject: string;
    body: string;
    tagFilter?: string;
    gongId?: string;
    templateStyle?: string;
    knowledgeBaseId?: string;
    isPublicArchive?: boolean;
    slug?: string;
    excerpt?: string;
    seoDescription?: string;
    coverImageUrl?: string;
    deliveryMode?: string;
    scheduledFor?: string;
  }) => api.post('/town-crier/broadcasts', data),
  queueBroadcast: (id: string) => api.post(`/town-crier/broadcasts/${id}/queue`),
  publishBroadcast: (id: string) => api.post(`/town-crier/broadcasts/${id}/publish`),
  generateBroadcastVariants: (data: {
    gongId?: string;
    topic: string;
    goal?: string;
    contentType?: 'personal_newsletter' | 'editorial_essay' | 'product_update';
    sampleDraft?: string;
    count?: number;
  }) => api.post('/town-crier/broadcasts/generate-variants', data),
  toggleFavoriteBroadcast: (id: string) => api.patch(`/town-crier/broadcasts/${id}/favorite`),
  deleteBroadcast: (id: string) => api.delete(`/town-crier/broadcasts/${id}`),
  triggerSweep: () => api.post('/town-crier/sweep'),
  sendTestPreview: (data: {
    subject: string;
    body: string;
    templateStyle?: string;
    gongId?: string;
    gongName?: string;
  }) => api.post('/town-crier/test-preview', data),

  getCaptureSessions: () => api.get('/town-crier/capture-sessions'),
  getConsentRecords: (params?: { email?: string; gongId?: string; limit?: number; offset?: number }) =>
    api.get('/town-crier/consent-records', { params }),
  getRecipients: (page = 1, pageSize = 20, status?: string, tag?: string, gongId?: string) =>
    api.get('/town-crier/recipients', { params: { page, pageSize, status, tag, gongId } }),
  addRecipient: (email: string, name?: string, tags?: string[], gongId?: string) =>
    api.post('/town-crier/recipients', { email, name, tags, gongId }),
  importRecipients: (file: File, tag?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (tag) formData.append('tag', tag);
    return api.post('/town-crier/recipients/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  deleteRecipient: (id: string) => api.delete(`/town-crier/recipients/${id}`),
  exportRecipients: (format: 'json' | 'csv' = 'json', status?: string) =>
    api.get('/town-crier/recipients/export', { params: { format, status }, responseType: format === 'csv' ? 'blob' : 'json' }),
};

export const contentAPI = {
  portfolio: (
    data: {
      gongId?: string | null;
      topic: string;
      audience?: string;
      tone?: string;
      keywords?: string[];
      targetWords?: number;
      notes?: string;
    },
    opts?: { onProgress?: (job: any) => void; onStarted?: (jobId: string) => void }
  ) => runBackgroundJob('/content/portfolio', data, opts),
  refine: (data: {
    gongId?: string | null;
    subject: string;
    body: string;
    instruction: string;
  }) => api.post('/content/refine', data),
  consolidate: (
    data: {
      gongId?: string | null;
      note?: string;
      drafts: Array<{ subject: string; body: string }>;
    },
    opts?: { onProgress?: (job: any) => void; onStarted?: (jobId: string) => void }
  ) => runBackgroundJob('/content/consolidate', data, opts),
  cancelJob: (jobId: string) => api.post(`/content/jobs/${jobId}/cancel`),
};

export const adminAPI = {
  getAccessStatus: () => api.get('/admin/access-status'),
  unlock: (passphrase: string) => api.post('/admin/unlock', { passphrase }),
  getStats: () => api.get('/admin/stats'),
  getFunnel: (days = 30) => api.get('/admin/funnel', { params: { days } }),
  getServicesHealth: () => api.get('/admin/services-health'),
  getLogs: (params?: { level?: string; source?: string; requestId?: string; q?: string; limit?: number }) =>
    api.get('/admin/logs', { params }),
  clearLock: (lockName: string) => api.post(`/admin/locks/${lockName}/clear`),
  listUsers: () => api.get('/admin/users'),
  toggleUserAdmin: (userId: string, isAdmin: boolean) =>
    api.post(`/admin/users/${userId}/admin`, { isAdmin }),
  listDomains: () => api.get('/admin/domains'),
  getMigrationTables: () => api.get('/admin/migration/tables'),
  migrateFromNeon: (sourceDatabaseUrl: string, tables?: string[]) =>
    api.post('/admin/migration/neon-to-supabase', { sourceDatabaseUrl, tables }),
  pauseDomain: (id: string, actionPassphrase?: string) =>
    api.post(`/admin/domains/${id}/pause`, { actionPassphrase }, {
      headers: actionPassphrase ? { 'x-action-passphrase': actionPassphrase } : undefined,
    }),
  unpauseDomain: (id: string, actionPassphrase?: string) =>
    api.post(`/admin/domains/${id}/unpause`, { actionPassphrase }, {
      headers: actionPassphrase ? { 'x-action-passphrase': actionPassphrase } : undefined,
    }),
};

/**
 * Runs a durable background job and polls every few seconds until it finishes (up to 30 minutes).
 * The server resumes checkpointed jobs across serverless invocations, so polling continues while work is in progress.
 * Resolves with an axios-shaped `{ data }` so callers are unchanged.
 */
async function runBackgroundJob(
  path: string,
  data: object,
  opts?: { onProgress?: (job: any) => void; onStarted?: (jobId: string) => void }
): Promise<{ data: any }> {
  const { data: started } = await api.post(path, data);
  opts?.onStarted?.(started.jobId);
  const deadline = Date.now() + 30 * 60 * 1000;
  let delay = 1500;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay + 500, 4000);
    const { data: job } = await api.get(`/ai/agent-jobs/${started.jobId}`);
    opts?.onProgress?.(job);
    if (job.status === 'DONE') return { data: job.result };
    if (job.status === 'CANCELLED') {
      const error: any = new Error('Generation cancelled.');
      error.cancelled = true;
      throw error;
    }
    if (job.status === 'FAILED') {
      const error: any = new Error(job.error || 'The command failed');
      error.response = { status: job.result?.errorStatus || 500, data: { error: job.error } };
      throw error;
    }
  }
  throw new Error('This is taking longer than expected. Check the app in a minute to see whether it finished.');
}

async function runAgentJob(data: object): Promise<{ data: any }> {
  return runBackgroundJob('/ai/agent-jobs', data);
}

export const aiAPI = {
  optimizeContext: (context: string) => api.post('/ai/optimize-context', { context }),
  transcribeAudio: (audioBase64: string, mimeType: string) =>
    api.post('/ai/transcribe', { audioBase64, mimeType }),
  runAgentCommand: (data: {
    message?: string;
    confirmToolCall?: { name: string; arguments: Record<string, any> };
    frameworkHint?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) => runAgentJob(data),
  extractVoicePersona: (samples: string[]) => api.post('/ai/extract-voice-persona', { samples }),
  diagnostics: (passive = false) =>
    api.get('/ai/diagnostics', { params: passive ? { passive: 'true' } : undefined }),
  testConfig: (data: { provider: string; model?: string; apiKey?: string; gatewayUrl?: string }) =>
    api.post('/ai/test', data),
  getIntegrations: () => api.get('/ai/integrations'),
  confirmProvider: (data: { provider: string; model: string; apiKey?: string; gatewayUrl?: string; setAsActive?: boolean }) =>
    api.post('/ai/confirm', data),
  addModel: (providerId: string, model: string) =>
    api.post('/ai/add-model', { providerId, model }),
  switchActive: (provider: string, model: string) =>
    api.post('/ai/switch-active', { provider, model }),
  deleteIntegration: (providerId: string) =>
    api.delete(`/ai/integrations/${providerId}`),
  deleteModel: (providerId: string, model: string) =>
    api.delete(`/ai/integrations/${providerId}/models`, { params: { model } }),
};

export const onboardingAPI = {
  getChecklist: () => api.get('/onboarding/checklist'),
  dismissChecklist: () => api.post('/onboarding/checklist/dismiss'),
};

export const diagnosticsAPI = {
  health: () => api.get('/diagnostics/health/db'),
};

export const inboxAPI = {
  getThreads: (params?: { domainId?: string; senderId?: string }) => api.get('/inbox', { params }),
  startConversation: (data: {
    leadId?: string;
    name?: string;
    email?: string;
    company?: string;
    position?: string;
    saveAsLead?: boolean;
    senderId: string;
    subject: string;
    body: string;
    confirmOneToOne: boolean;
  }) => api.post('/inbox/start', data),
  sendReply: (leadId: string, body: string) => api.post(`/inbox/${leadId}/reply`, { body }),
};

export { api };
export default api;