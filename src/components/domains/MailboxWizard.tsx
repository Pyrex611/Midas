import React, { useState } from 'react';
import { Sheet } from '../common/Sheet';
import { domainAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';

interface MailboxWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface MailboxResult {
  message: string;
  senderWarning?: string | null;
  testRecipientEmail?: string;
}

const emptyCustom = {
  smtpHost: '',
  smtpPort: '587',
  smtpSecure: false,
  smtpUser: '',
  smtpPass: '',
  imapHost: '',
  imapPort: '993',
  imapSecure: true,
  imapUser: '',
  imapPass: '',
};

export const MailboxWizard: React.FC<MailboxWizardProps> = ({ isOpen, onClose, onSuccess }) => {
  const { toast } = useToast();
  const [mode, setMode] = useState<'gmail' | 'custom'>('gmail');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [testRecipientEmail, setTestRecipientEmail] = useState('');
  const [custom, setCustom] = useState(emptyCustom);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MailboxResult | null>(null);

  const resetAll = () => {
    setMode('gmail');
    setEmail('');
    setDisplayName('');
    setAppPassword('');
    setTestRecipientEmail('');
    setCustom(emptyCustom);
    setError(null);
    setResult(null);
    setConnecting(false);
  };

  const handleClose = () => {
    if (connecting) return;
    resetAll();
    onClose();
  };

  const updateCustom = (patch: Partial<typeof emptyCustom>) => setCustom((c) => ({ ...c, ...patch }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError('Enter the mailbox email address you want to send from.');
      return;
    }
    if (mode === 'gmail' && !appPassword.trim()) {
      setError('Enter the 16-character Google App Password. Your normal Google password will not work.');
      return;
    }
    if (mode === 'custom') {
      if (!custom.smtpHost.trim() || !custom.smtpUser.trim() || !custom.smtpPass) {
        setError('Fill in the outgoing mail server (SMTP) address, username and password.');
        return;
      }
      if (!custom.imapHost.trim() || !custom.imapUser.trim() || !custom.imapPass) {
        setError('Fill in the incoming mail server (IMAP) address, username and password.');
        return;
      }
    }

    setConnecting(true);
    try {
      const payload = mode === 'gmail'
        ? {
            email: trimmedEmail,
            mode: 'gmail' as const,
            appPassword: appPassword.replace(/\s+/g, ''),
            testRecipientEmail: testRecipientEmail.trim() || undefined,
            displayName: displayName.trim() || undefined,
          }
        : {
            email: trimmedEmail,
            mode: 'custom' as const,
            smtp: {
              host: custom.smtpHost.trim(),
              port: Number(custom.smtpPort) || 587,
              secure: custom.smtpSecure,
              user: custom.smtpUser.trim(),
              pass: custom.smtpPass,
            },
            imap: {
              host: custom.imapHost.trim(),
              port: Number(custom.imapPort) || 993,
              secure: custom.imapSecure,
              user: custom.imapUser.trim(),
              pass: custom.imapPass,
            },
            testRecipientEmail: testRecipientEmail.trim() || undefined,
            displayName: displayName.trim() || undefined,
          };
      const res = await domainAPI.connectMailbox(payload);
      const data = res.data || {};
      setResult({
        message: data.message || `Mailbox ${trimmedEmail} is connected.`,
        senderWarning: data.senderWarning || null,
        testRecipientEmail: data.testRecipientEmail,
      });
      setAppPassword('');
      setCustom(emptyCustom);
      toast.success('Mailbox connected and test email sent', 'Connected');
      onSuccess();
    } catch (err: any) {
      setError(getErrorMessage(err, 'Could not connect this mailbox. Check the details and try again.'));
    } finally {
      setConnecting(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={handleClose}
      title="Connect a mailbox"
      description="Send from your own Gmail or any email account. We check outgoing mail, incoming replies and send you a test email before saving."
      width="lg"
    >
      {result ? (
        <div className="space-y-4">
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-1.5">
            <h3 className="text-sm font-bold text-emerald-900">Your mailbox is connected</h3>
            <p className="text-xs text-emerald-800">{result.message}</p>
            {result.testRecipientEmail && (
              <p className="text-[11px] text-emerald-700">
                Test sent to <span className="font-mono font-bold">{result.testRecipientEmail}</span>. If you do not see it, check spam.
              </p>
            )}
            {result.senderWarning && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2">
                {result.senderWarning}
              </p>
            )}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2 btn-royal rounded-xl text-xs font-bold"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex p-1 bg-thistle-100 border border-royal-700/10 rounded-xl gap-1 text-xs">
            <button
              type="button"
              onClick={() => { setMode('gmail'); setError(null); }}
              className={`flex-1 py-1.5 font-bold rounded-lg transition-colors ${mode === 'gmail' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'}`}
            >
              Gmail or Google Workspace
            </button>
            <button
              type="button"
              onClick={() => { setMode('custom'); setError(null); }}
              className={`flex-1 py-1.5 font-bold rounded-lg transition-colors ${mode === 'custom' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'}`}
            >
              Other email account
            </button>
          </div>

          {mode === 'gmail' && (
            <div className="p-3.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-[11px] text-royal-900 space-y-1.5">
              <p className="font-bold">Before you start: Gmail needs an App Password</p>
              <ol className="list-decimal list-inside space-y-1 text-thistle-600">
                <li>Turn on 2-Step Verification in your Google Account (Security → 2-Step Verification).</li>
                <li>Open Google Account → Security → App passwords (search "App passwords" if you do not see it).</li>
                <li>Create a password named "MIDAS", then copy the 16-character code here. Spaces are fine.</li>
              </ol>
              <p className="text-thistle-500">Your normal Gmail password will be rejected. MIDAS stores the App Password encrypted and never shows it again.</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="mailbox-email" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Mailbox email address *</label>
              <input
                id="mailbox-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={mode === 'gmail' ? 'you@gmail.com' : 'hello@yourdomain.com'}
                required
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm font-mono text-royal-950 focus:outline-none focus:border-gold-500"
              />
            </div>
            <div>
              <label htmlFor="mailbox-name" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Display name (optional)</label>
              <input
                id="mailbox-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Alex from Acme"
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm text-royal-950 focus:outline-none focus:border-gold-500"
              />
            </div>
          </div>

          {mode === 'gmail' ? (
            <div>
              <label htmlFor="mailbox-app-password" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">16-character App Password *</label>
              <input
                id="mailbox-app-password"
                type="password"
                autoComplete="new-password"
                value={appPassword}
                onChange={(e) => setAppPassword(e.target.value)}
                placeholder="abcd efgh ijkl mnop"
                required
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm font-mono text-royal-950 focus:outline-none focus:border-gold-500"
              />
            </div>
          ) : (
            <div className="space-y-4">
              <fieldset className="p-3.5 border border-royal-700/10 rounded-xl space-y-2.5">
                <legend className="px-1 text-[10px] font-bold uppercase text-royal-700">Outgoing mail (SMTP)</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="smtp-host" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Server address *</label>
                    <input id="smtp-host" value={custom.smtpHost} onChange={(e) => updateCustom({ smtpHost: e.target.value })} placeholder="smtp.yourprovider.com" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                  <div>
                    <label htmlFor="smtp-port" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Port</label>
                    <input id="smtp-port" type="number" value={custom.smtpPort} onChange={(e) => updateCustom({ smtpPort: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11px] font-semibold text-royal-900">
                  <input type="checkbox" checked={custom.smtpSecure} onChange={(e) => updateCustom({ smtpSecure: e.target.checked })} className="h-4 w-4 rounded border-thistle-400 text-royal-700" />
                  Use a secure connection (TLS on port 465; leave off for port 587)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="smtp-user" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Username *</label>
                    <input id="smtp-user" autoComplete="username" value={custom.smtpUser} onChange={(e) => updateCustom({ smtpUser: e.target.value })} placeholder="Usually your email address" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                  <div>
                    <label htmlFor="smtp-pass" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Password *</label>
                    <input id="smtp-pass" type="password" autoComplete="new-password" value={custom.smtpPass} onChange={(e) => updateCustom({ smtpPass: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                </div>
              </fieldset>

              <fieldset className="p-3.5 border border-royal-700/10 rounded-xl space-y-2.5">
                <legend className="px-1 text-[10px] font-bold uppercase text-royal-700">Incoming mail (IMAP) for replies</legend>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="imap-host" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Server address *</label>
                    <input id="imap-host" value={custom.imapHost} onChange={(e) => updateCustom({ imapHost: e.target.value })} placeholder="imap.yourprovider.com" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                  <div>
                    <label htmlFor="imap-port" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Port</label>
                    <input id="imap-port" type="number" value={custom.imapPort} onChange={(e) => updateCustom({ imapPort: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[11px] font-semibold text-royal-900">
                  <input type="checkbox" checked={custom.imapSecure} onChange={(e) => updateCustom({ imapSecure: e.target.checked })} className="h-4 w-4 rounded border-thistle-400 text-royal-700" />
                  Use a secure connection (TLS on port 993)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="imap-user" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Username *</label>
                    <input id="imap-user" autoComplete="username" value={custom.imapUser} onChange={(e) => updateCustom({ imapUser: e.target.value })} placeholder="Usually your email address" className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                  <div>
                    <label htmlFor="imap-pass" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Password *</label>
                    <input id="imap-pass" type="password" autoComplete="new-password" value={custom.imapPass} onChange={(e) => updateCustom({ imapPass: e.target.value })} className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500" />
                  </div>
                </div>
              </fieldset>
            </div>
          )}

          <div>
            <label htmlFor="mailbox-test-recipient" className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Send the test email to (optional)</label>
            <input
              id="mailbox-test-recipient"
              type="email"
              value={testRecipientEmail}
              onChange={(e) => setTestRecipientEmail(e.target.value)}
              placeholder="Leave blank to send to the mailbox itself"
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm font-mono text-royal-950 focus:outline-none focus:border-gold-500"
            />
          </div>

          {error && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800">
              {error}
            </div>
          )}

          <div className="pt-3 border-t border-royal-700/10 flex items-center justify-end gap-2">
            <button type="button" onClick={handleClose} disabled={connecting} className="px-4 py-2 text-xs font-bold text-thistle-500 hover:text-royal-950">
              Cancel
            </button>
            <button type="submit" disabled={connecting} className="px-5 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-60">
              {connecting ? 'Checking mailbox & sending test...' : 'Connect & Send Test Email'}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
};
