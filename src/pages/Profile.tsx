import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { userAPI, domainAPI, senderAPI, userSettingsAPI, oauthAPI } from '../services/api';
import { UserSettings } from '../components/UserSettings';
import { WebhookSettings } from '../components/settings/WebhookSettings';
import { ApiKeySettings } from '../components/settings/ApiKeySettings';
import { TransactionalSettings } from '../components/settings/TransactionalSettings';
import { BillingSettings } from '../components/settings/BillingSettings';
import { ReferralSettings } from '../components/settings/ReferralSettings';
import { GitHubPrPanel } from '../components/integrations/GitHubPrPanel';
import { KnowledgeBasePanel } from '../components/knowledge/KnowledgeBasePanel';
import { ArtifactsPanel } from '../components/artifacts/ArtifactsPanel';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

interface CampaignStat {
  id: string;
  name: string;
  status: string;
  leads: number;
  drafts: number;
  sentEmails: number;
  replies: number;
  replyRate: number;
}

type ProfileTab = 'profile' | 'billing' | 'partner' | 'knowledge' | 'settings' | 'artifacts' | 'apiKeys' | 'webhooks' | 'transactional' | 'domains';

const PROFILE_TAB_GROUPS: Array<{
  id: string;
  label: string;
  description: string;
  tabs: Array<{ key: ProfileTab; label: string; description: string }>;
}> = [
  {
    id: 'account',
    label: 'Account',
    description: 'Your identity, billing plan, and partner earnings.',
    tabs: [
      { key: 'profile', label: 'Operator Profile', description: 'Display name and active sequence performance.' },
      { key: 'billing', label: 'Plan & Billing', description: 'Subscription tier, usage limits, and invoices.' },
      { key: 'partner', label: 'Partner Program (30%)', description: 'Referral link and commission ledger.' },
    ],
  },
  {
    id: 'workspace',
    label: 'Workspace',
    description: 'AI engines, sending preferences, reference knowledge, and hosted artifacts.',
    tabs: [
      { key: 'settings', label: 'Settings & AI Studio', description: 'AI providers, sender voice, branding, delivery limits, and compliance.' },
      { key: 'knowledge', label: 'Knowledge Base', description: 'Reference files and context grounding for your AI.' },
      { key: 'artifacts', label: 'Artifacts', description: 'Hosted pages, files, smart links, and attachments.' },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    description: 'Connect repositories, developer keys, and external CRMs.',
    tabs: [
      { key: 'apiKeys', label: 'API Keys & Integrations', description: 'GitHub PR integration, API keys, and connected AI agents.' },
      { key: 'webhooks', label: 'Webhooks (CRM Sync)', description: 'Outbound event destinations and delivery replays.' },
      { key: 'transactional', label: 'Transactional Email', description: 'Alerts, receipts and account notices with Brevo, templates, recipient groups and delivery logs.' },
    ],
  },
  {
    id: 'delivery',
    label: 'Sending',
    description: 'Mailbox identity and sending infrastructure.',
    tabs: [
      { key: 'domains', label: 'Sending Infrastructure', description: 'Dedicated newsletter sender and active sending domains.' },
    ],
  },
];

export const Profile: React.FC = () => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [campaigns, setCampaigns] = useState<CampaignStat[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [newName, setNewName] = useState(user?.name || '');
  const [saving, setSaving] = useState(false);

  const rawTab = searchParams.get('tab');
  const artifactCampaignId = searchParams.get('campaignId') || undefined;
  const artifactGongId = searchParams.get('gongId') || undefined;
  const artifactBroadcastId = searchParams.get('broadcastId') || undefined;
  const hasArtifactScope = Boolean(artifactCampaignId || artifactGongId || artifactBroadcastId);
  const activeTab: ProfileTab = PROFILE_TAB_GROUPS.some((group) => group.tabs.some((tab) => tab.key === rawTab))
    ? (rawTab as ProfileTab)
    : 'profile';
  const activeGroup = PROFILE_TAB_GROUPS.find((group) => group.tabs.some((tab) => tab.key === activeTab)) || PROFILE_TAB_GROUPS[0];
  const activeTabMeta = activeGroup.tabs.find((tab) => tab.key === activeTab) || activeGroup.tabs[0];
  const setActiveTab = (tab: ProfileTab) => setSearchParams({ tab });
  const selectGroup = (groupId: string) => {
    const group = PROFILE_TAB_GROUPS.find((item) => item.id === groupId);
    if (!group) return;
    if (!group.tabs.some((tab) => tab.key === activeTab)) {
      setActiveTab(group.tabs[0].key);
    }
  };

  const [domains, setDomains] = useState<any[]>([]);
  const [allSenders, setAllSenders] = useState<any[]>([]);
  const [dedicatedSenderId, setDedicatedSenderId] = useState<string>('');
  const [savingSender, setSavingSender] = useState(false);
  const [aiKeyDecryptionFailed, setAiKeyDecryptionFailed] = useState(false);
  const [connectedAgents, setConnectedAgents] = useState<any[]>([]);

  useEffect(() => {
    if (searchParams.get('checkout') === 'success') {
      toast.success('Subscription updated via Dodo Payments!', 'Billing Confirmed');
    }

    const fetchProfile = async () => {
      try {
        const [profileRes, domainsRes, sendersRes, settingsRes, grantsRes] = await Promise.all([
          userAPI.getProfile(),
          domainAPI.getAll().catch(() => ({ data: [] })),
          senderAPI.listAll().catch(() => ({ data: [] })),
          userSettingsAPI.get().catch(() => ({ data: {} })),
          oauthAPI.listGrants().catch(() => ({ data: [] })),
        ]);
        setCampaigns(profileRes.data?.campaigns || []);
        setDomains(domainsRes.data || []);
        setAllSenders(sendersRes.data || []);
        setConnectedAgents(grantsRes.data || []);
        setDedicatedSenderId(settingsRes.data?.dedicatedNewsletterSenderId || '');
        setAiKeyDecryptionFailed(Boolean(settingsRes.data?.aiKeyDecryptionFailed));
        if (profileRes.data?.user?.name) {
          setNewName(profileRes.data.user.name);
        }
      } catch {
        toast.error('Failed to load user profile details', 'Error');
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  const handleSaveName = async () => {
    const trimmed = newName.trim();
    if (trimmed.length < 2) {
      return toast.warning('Display name must be at least 2 characters', 'Validation');
    }

    setSaving(true);
    try {
      await userAPI.updateProfile({ name: trimmed });
      setEditingName(false);
      toast.success('Your display name was updated', 'Profile Updated');
    } catch {
      toast.error('Could not update display name', 'Save Error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDedicatedSender = async (senderId: string) => {
    setDedicatedSenderId(senderId);
    setSavingSender(true);
    try {
      await userSettingsAPI.update({
        dedicatedNewsletterSenderId: senderId || null,
      });
      toast.success('Dedicated newsletter sender isolated', 'Sender Bound');
    } catch {
      toast.error('Failed to update dedicated sender', 'Error');
    } finally {
      setSavingSender(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'ACTIVE':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">ACTIVE</span>;
      case 'COMPLETED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-royal-700 text-white">COMPLETED</span>;
      case 'PAUSED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-royal-700/12">PAUSED</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-thistle-100 text-royal-800">{status}</span>;
    }
  };

  if (loading) {
    return <div className="py-24 text-center text-xs text-thistle-500">Loading user profile...</div>;
  }

  const initialLetter = (user?.name || user?.email || 'M').charAt(0).toUpperCase();

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {aiKeyDecryptionFailed && (
        <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl text-xs text-rose-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Icons.Warning className="text-rose-600" />
            <span>
              <strong>Stored AI API Key Cannot Be Decrypted:</strong> Your backend <code className="font-mono">ENCRYPTION_KEY</code> may have rotated. Re-confirm your AI provider key in Settings.
            </span>
          </div>
          <button
            onClick={() => setActiveTab('settings')}
            className="px-3 py-1 bg-rose-600 text-white rounded-lg font-bold whitespace-nowrap"
          >
            Fix in AI Studio
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-royal-700/10">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-royal-950 tracking-tight">Account &amp; Workspace</h1>
          <p className="text-xs text-thistle-500 mt-1">Manage billing plan, Knowledge Bases, API keys, AI Studio, and outbound webhooks.</p>
        </div>

        <button
          onClick={handleLogout}
          className="px-4 py-2 border border-rose-300 bg-white text-rose-600 hover:bg-rose-50 text-xs font-bold rounded-xl transition-colors shadow-xs"
        >
          Sign Out of Midas
        </button>
      </div>

      <div className="space-y-3">
        <nav aria-label="Settings categories" className="flex gap-1 overflow-x-auto border-b border-royal-700/10">
          {PROFILE_TAB_GROUPS.map((group) => {
            const isActive = activeGroup.id === group.id;
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => selectGroup(group.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`py-3 px-4 -mb-px border-b-2 text-xs font-bold transition-colors whitespace-nowrap rounded-t-lg ${
                  isActive
                    ? 'border-royal-700 text-royal-900 bg-thistle-50/70'
                    : 'border-transparent text-thistle-500 hover:text-royal-800 hover:bg-thistle-50/40'
                }`}
              >
                {group.label}
              </button>
            );
          })}
        </nav>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div role="tablist" aria-label={`${activeGroup.label} sections`} className="flex gap-2 overflow-x-auto">
            {activeGroup.tabs.map((tab) => {
              const selected = activeTab === tab.key;
              const label = tab.key === 'domains' ? `Sending Infrastructure (${domains.length})` : tab.label;
              return (
                <button
                  key={tab.key}
                  id={`settings-tab-${tab.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="settings-tab-panel"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold whitespace-nowrap transition-colors ${
                    selected
                      ? 'bg-royal-700 text-white border-royal-700 shadow-xs'
                      : 'bg-white text-royal-800 border-royal-700/10 hover:bg-thistle-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-thistle-500 md:text-right md:max-w-md">{activeTabMeta.description}</p>
        </div>
      </div>

      <div id="settings-tab-panel" role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`}>
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <div className="card-midas rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-royal-800 via-royal-700 to-gold-500 text-white font-black text-xl flex items-center justify-center shadow-sm border border-royal-700/12">
                {initialLetter}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-royal-950">{user?.name || 'Midas Operator'}</h3>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-thistle-100 text-royal-800 border border-royal-700/10">
                    VERIFIED
                  </span>
                </div>
                <p className="text-xs text-thistle-500 font-mono mt-0.5">{user?.email}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {editingName ? (
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Your display name"
                    className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-semibold focus:outline-none focus:border-gold-500"
                  />
                  <button
                    onClick={handleSaveName}
                    disabled={saving}
                    className="px-3.5 py-1.5 btn-royal rounded-xl text-xs font-bold"
                  >
                    {saving ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    onClick={() => setEditingName(false)}
                    className="px-3.5 py-1.5 bg-thistle-100 text-royal-800 rounded-xl text-xs font-bold hover:bg-thistle-200"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setEditingName(true)}
                  className="px-4 py-2 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 text-royal-800 rounded-xl text-xs font-bold transition-colors"
                >
                  Edit Display Name
                </button>
              )}
            </div>
          </div>

          <div className="card-midas rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-royal-700/10">
              <div>
                <h3 className="text-base font-black text-royal-950 tracking-tight">Active Sequences Performance</h3>
                <p className="text-xs text-thistle-500 mt-0.5">High-level conversion and reply rates across your account campaigns.</p>
              </div>
              <Link to="/campaigns" className="text-xs font-bold text-royal-700 hover:underline flex items-center gap-1">
                <span>View All Sequences</span>
                <Icons.ChevronLeft className="rotate-180" />
              </Link>
            </div>

            {campaigns.length === 0 ? (
              <div className="py-12 text-center text-xs text-thistle-500 bg-thistle-50 rounded-xl border border-royal-700/10">
                No active campaigns created yet. Launch an outreach campaign to view conversion metrics.
              </div>
            ) : (
              <div className="divide-y divide-royal-700/10">
                {campaigns.map((c) => (
                  <div key={c.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <Link to={`/campaigns/${c.id}`} className="text-xs font-bold text-royal-950 hover:text-royal-700 transition-colors">
                        {c.name}
                      </Link>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-thistle-500">
                        <span>Leads: <strong className="text-royal-950 font-bold">{c.leads}</strong></span>
                        <span>Sent: <strong className="text-royal-950 font-bold">{c.sentEmails}</strong></span>
                        <span>Replies: <strong className="text-royal-950 font-bold">{c.replies}</strong></span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-mono">
                        {c.replyRate}% Reply Rate
                      </span>
                      <div>{getStatusBadge(c.status)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'billing' && <BillingSettings />}
      {activeTab === 'partner' && <ReferralSettings />}
      {activeTab === 'knowledge' && <KnowledgeBasePanel />}
      {activeTab === 'settings' && <UserSettings />}
      {activeTab === 'artifacts' && (
        <div className="space-y-4">
          {hasArtifactScope && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-royal-700/10 bg-thistle-50/70 px-4 py-2 text-xs text-thistle-600">
              <span>
                Showing artifacts for this {artifactCampaignId ? 'campaign' : artifactGongId ? 'newsletter channel' : 'newsletter'} only.
              </span>
              <button
                type="button"
                onClick={() => setSearchParams({ tab: 'artifacts' })}
                className="font-bold text-royal-700 hover:underline"
              >
                Show all artifacts
              </button>
            </div>
          )}
          <ArtifactsPanel
            campaignId={artifactCampaignId}
            gongId={artifactGongId}
            broadcastId={artifactBroadcastId}
            canEdit
          />
        </div>
      )}
      {activeTab === 'apiKeys' && (
        <div className="space-y-6">
          <GitHubPrPanel />
          <ApiKeySettings />
          <div className="p-6 card-midas rounded-2xl space-y-4">
            <div className="pb-3 border-b border-royal-700/10">
              <h3 className="text-base font-black text-royal-950 tracking-tight">Connected AI Agents (OAuth 2.1 MCP)</h3>
              <p className="text-xs text-thistle-500 mt-0.5">
                AI assistants authorized via OAuth 2.1 (<code className="font-mono">https://midas.pyrexxai.com/mcp</code>). Revoke access anytime.
              </p>
            </div>
            {connectedAgents.length === 0 ? (
              <p className="py-6 text-center text-xs text-thistle-500">
                No AI agents connected via OAuth yet. Connect Claude, ChatGPT, Gemini, or Cursor from the Homepage.
              </p>
            ) : (
              <div className="space-y-2.5">
                {connectedAgents.map((g) => (
                  <div key={g.id} className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl flex items-center justify-between text-xs gap-3">
                    <div>
                      <p className="font-bold text-royal-950">{g.clientName}</p>
                      <p className="text-[11px] font-mono text-thistle-500">
                        Scopes: {(g.scopes || []).join(', ')} · Last active: {g.lastUsedAt ? new Date(g.lastUsedAt).toLocaleString() : 'Never'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await oauthAPI.revokeGrant(g.id);
                        setConnectedAgents((prev) => prev.filter((x) => x.id !== g.id));
                        toast.info(`Disconnected ${g.clientName}`, 'Agent Revoked');
                      }}
                      className="px-3 py-1.5 border border-rose-300 text-rose-600 hover:bg-rose-50 rounded-lg font-bold"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {activeTab === 'webhooks' && <WebhookSettings />}
      {activeTab === 'transactional' && <TransactionalSettings />}

      {activeTab === 'domains' && (
        <div className="space-y-6">
          <div className="card-midas rounded-2xl p-6 space-y-4">
            <div className="pb-3 border-b border-royal-700/10">
              <h3 className="text-base font-black text-royal-950 tracking-tight">Dedicated Newsletter Sender (Domain Isolation)</h3>
              <p className="text-xs text-thistle-500 mt-0.5">
                Assign a dedicated mailbox identity to send all Town Crier broadcasts and welcome autoresponders.
              </p>
            </div>

            <div className="max-w-md">
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Select Dedicated Newsletter Sender</label>
              <select
                value={dedicatedSenderId}
                onChange={(e) => handleSaveDedicatedSender(e.target.value)}
                disabled={savingSender}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono font-bold text-royal-950 focus:outline-none focus:border-gold-500"
              >
                <option value="">-- None (Fair-Share 50% Rotation across all senders) --</option>
                {allSenders.filter((s: any) => s.status === 'active' && s.domain?.status === 'active').map((s: any) => (
                  <option key={s.id} value={s.id}>
                    {s.localPart}@{s.domain?.domainName} ({s.displayName || 'No Name'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="card-midas rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-royal-700/10">
              <div>
                <h3 className="text-base font-black text-royal-950 tracking-tight">Active Sending Domains</h3>
                <p className="text-xs text-thistle-500 mt-0.5">DNS identity and authenticated domains linked to this account.</p>
              </div>
              <Link
                to="/domains"
                className="px-4 py-2 btn-royal rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <span>Manage Domains Hub</span>
                <Icons.ChevronLeft className="rotate-180" />
              </Link>
            </div>

            {domains.length === 0 ? (
              <div className="py-12 text-center text-xs text-thistle-500 bg-thistle-50 rounded-xl border border-royal-700/10">
                No sending domains connected yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {domains.map((d) => (
                  <div key={d.id} className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-royal-950">{d.domainName}</span>
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] ${
                        d.status === 'active' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-royal-700/12'
                      }`}>
                        {d.status.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[11px] text-thistle-500">
                      Mailboxes: {d.senders?.length || 0} active · Bounce rate: {((d.bounceRate || 0) * 100).toFixed(1)}%
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
};