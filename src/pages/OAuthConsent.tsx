import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AuthExperience } from '../components/auth/AuthExperience';
import { oauthAPI, getErrorMessage } from '../services/api';
import { Icons } from '../lib/icons';

const SCOPE_LABELS: Record<string, string> = {
  '*': 'Full Workspace Access (All Outbound, Town Crier, Domains, Events & Analytics)',
  'campaigns:read': 'Read Cold Campaigns & Health Telemetry',
  'campaigns:write': 'Manage Campaigns, Drafts & Sandbox Testing',
  'leads:read': 'View Leads & Suppression Rules',
  'leads:write': 'Manage & Enrich Leads',
  'town_crier:read': 'Read newsletter channels & embed snippets',
  'town_crier:write': 'Create newsletter channels & subscribe contacts',
  'town_crier:send': 'Queue & Publish Newsletter Broadcasts',
  'events:read': 'Read Behavioral Product Events',
  'events:write': 'Track Behavioral Events & Triggers',
  'domains:read': 'Inspect Sending Domains & Mailboxes',
  'analytics:read': 'Read Workspace Analytics',
  'integrations:read': 'Check GitHub Connection & Website Integration Plans',
  'integrations:write': 'Plan Website Integration Pull Requests (approval required to open)',
};

export const OAuthConsent: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();

  const [clientInfo, setClientInfo] = useState<any>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [loadingClient, setLoadingClient] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const consentId = clientInfo?.consentId || '';
  const clientId = searchParams.get('client_id') || '';
  const redirectUri = searchParams.get('redirect_uri') || '';
  const codeChallenge = searchParams.get('code_challenge') || '';
  const codeChallengeMethod = searchParams.get('code_challenge_method') || 'S256';
  const scopeParam = searchParams.get('scope') || '';
  const resource = searchParams.get('resource') || '';
  const state = searchParams.get('state') || '';

  useEffect(() => {
    if (authLoading || !user) return;
    setLoadingClient(true);
    setError(null);

    oauthAPI
      .getClientInfo({
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: codeChallengeMethod,
        scope: scopeParam,
        resource,
        state,
      })
      .then((res) => {
        setClientInfo(res.data);
        const scopes: string[] = res.data?.requestedScopes || [];
        setSelectedScopes(scopes);
      })
      .catch((err) => {
        setError(getErrorMessage(err, 'Invalid or expired OAuth authorization request'));
      })
      .finally(() => setLoadingClient(false));
  }, [authLoading, user, clientId, redirectUri, codeChallenge, codeChallengeMethod, scopeParam, resource, state]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-thistle-canvas flex items-center justify-center text-xs text-thistle-500">
        Checking MIDAS workspace session...
      </div>
    );
  }

  // If user is not logged in yet, show MIDAS's built-in login (Email/OTP/Password + GitHub) without leaving /oauth/consent!
  if (!user) {
    return <AuthExperience initialMode="signin" redirectOnAuth={false} />;
  }

  const handleDecision = async (decision: 'allow' | 'deny') => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await oauthAPI.approve({
        decision,
        consentId,
        scopes: selectedScopes,
      });
      if (res.data?.redirectTo) {
        window.location.href = res.data.redirectTo;
      }
    } catch (err: any) {
      setError(getErrorMessage(err, 'Could not process authorization decision'));
      setSubmitting(false);
    }
  };

  const toggleScope = (scope: string) => {
    if (scope === '*') {
      setSelectedScopes(selectedScopes.includes('*') ? [] : ['*']);
      return;
    }
    const next = selectedScopes.filter((s) => s !== '*');
    if (next.includes(scope)) next.splice(next.indexOf(scope), 1);
    else next.push(scope);
    setSelectedScopes(next);
  };

  return (
    <div className="min-h-screen bg-thistle-canvas flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-[28px] border border-royal-700/12 shadow-2xl p-8 space-y-6">
        <div className="flex items-center justify-between border-b border-royal-700/10 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="text-xl font-black bg-gradient-to-r from-royal-700 via-royal-600 to-gold-500 bg-clip-text text-transparent">
              MIDAS
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-thistle-100 text-royal-800 border border-royal-700/10">
              OAuth 2.1
            </span>
          </div>
          <span className="text-[11px] font-mono text-thistle-500 truncate max-w-[200px]">{user.email}</span>
        </div>

        {loadingClient ? (
          <div className="py-12 text-center text-xs text-thistle-500">Verifying connecting AI agent metadata...</div>
        ) : error ? (
          <div className="p-4 bg-rose-50 border border-rose-300 rounded-2xl text-xs text-rose-900 space-y-2">
            <p className="font-bold">Authorization Request Blocked</p>
            <p>{error}</p>
          </div>
        ) : clientInfo ? (
          <>
            <div className="space-y-1.5">
              <h1 className="text-xl font-black text-royal-950 tracking-tight">
                Authorize <span className="text-royal-700">{clientInfo.clientName}</span>
              </h1>
              <p className="text-xs text-thistle-500 leading-relaxed">
                This application wants permission to connect to your MIDAS workspace via MCP and redirect back to{' '}
                <code className="font-mono font-bold text-royal-800">{clientInfo.redirectHost}</code>.
              </p>
            </div>

            {clientInfo.cimdUrl && (
              <div className="p-3 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px] flex items-center gap-2">
                <Icons.CheckCircle className="text-emerald-600" />
                <span className="truncate font-mono text-royal-800">Verified app details: {clientInfo.cimdUrl}</span>
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Requested Workspace Scopes</p>
              <div className="space-y-2 max-h-60 overflow-y-auto p-3 bg-thistle-50/70 border border-royal-700/10 rounded-2xl text-xs">
                {Array.from(new Set<string>(clientInfo.requestedScopes || [])).map((sc) => (
                  <label key={sc} className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(sc)}
                      onChange={() => toggleScope(sc)}
                      className="mt-0.5 rounded border-thistle-400 text-royal-700"
                    />
                    <div>
                      <code className="font-mono font-bold text-royal-950">{sc}</code>
                      <p className="text-[11px] text-thistle-500">{SCOPE_LABELS[sc] || 'Workspace API permission'}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex gap-3 pt-2 border-t border-royal-700/10">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDecision('deny')}
                className="flex-1 py-2.5 bg-white hover:bg-thistle-50 border border-royal-700/10 text-royal-800 rounded-xl text-xs font-bold"
              >
                Deny Access
              </button>
              <button
                type="button"
                disabled={submitting || selectedScopes.length === 0}
                onClick={() => handleDecision('allow')}
                className="flex-1 py-2.5 btn-royal rounded-xl text-xs font-bold"
              >
                {submitting ? 'Authorizing...' : 'Approve & Connect'}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};