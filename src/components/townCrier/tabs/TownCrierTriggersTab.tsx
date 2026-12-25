import React, { useEffect, useState } from 'react';
import { eventAPI, getErrorMessage } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { ConfirmDialog } from '../../common/ConfirmDialog';
import { Icons } from '../../../lib/icons';

interface TownCrierTriggersTabProps {
  gongs?: any[];
}

export const TownCrierTriggersTab: React.FC<TownCrierTriggersTabProps> = ({ gongs = [] }) => {
  const { toast } = useToast();
  const [rules, setRules] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [eventName, setEventName] = useState('trial.expiring');
  const [actionType, setActionType] = useState<'SEND_TRANSACTIONAL' | 'SUBSCRIBE_GONG' | 'ENROLL_CAMPAIGN'>('SEND_TRANSACTIONAL');
  const [delayMinutes, setDelayMinutes] = useState(0);
  const [templateSubject, setTemplateSubject] = useState('Your trial ends in {{event.daysLeft|3}} days');
  const [templateBody, setTemplateBody] = useState('Hi {{firstName|there}},\n\nNeed help migrating your setup before your trial closes? Reply directly here.');
  const [targetGongId, setTargetGongId] = useState('');
  const [creating, setCreating] = useState(false);

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTriggers = async () => {
    try {
      const [rulesRes, logsRes] = await Promise.all([
        eventAPI.listRules(),
        eventAPI.listLogs(),
      ]);
      setRules(rulesRes.data || []);
      setLogs(logsRes.data || []);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load behavioral triggers'), 'Error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTriggers();
  }, []);

  const applyPreset = (preset: 'trial' | 'stalled' | 'clay') => {
    if (preset === 'trial') {
      setName('SaaS Trial Expiring Nudge');
      setEventName('trial.expiring');
      setActionType('SEND_TRANSACTIONAL');
      setDelayMinutes(0);
      setTemplateSubject('{{firstName|there}}, {{event.daysLeft|3}} days left on your workspace trial');
      setTemplateBody('Hi {{firstName|there}},\n\nSaw you tested your workspace—want a 2-minute walkthrough on locking in your setup?');
    } else if (preset === 'stalled') {
      setName('Onboarding Stalled Check-In (1h Delay)');
      setEventName('onboarding.stalled');
      setActionType('SEND_TRANSACTIONAL');
      setDelayMinutes(60);
      setTemplateSubject('Quick help finishing your setup?');
      setTemplateBody('Hi {{firstName|there}},\n\nNoticed you started setting things up earlier. Hit reply if you want us to configure it for you.');
    } else {
      setName('Clay Signal -> Newsletter Auto-Subscribe');
      setEventName('hiring_gtm');
      setActionType('SUBSCRIBE_GONG');
      setDelayMinutes(0);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !eventName.trim()) return;
    setCreating(true);
    try {
      await eventAPI.createRule({
        name: name.trim(),
        eventName: eventName.trim(),
        actionType,
        delayMinutes: Number(delayMinutes) || 0,
        templateSubject: actionType === 'SEND_TRANSACTIONAL' ? templateSubject.trim() : null,
        templateBody: actionType === 'SEND_TRANSACTIONAL' ? templateBody.trim() : null,
        targetGongId: actionType === 'SUBSCRIBE_GONG' ? targetGongId || gongs[0]?.id || null : null,
      });
      toast.success('Behavioral trigger rule created', 'Rule Active');
      setName('');
      await fetchTriggers();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to create trigger rule'), 'Error');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleRule = async (r: any) => {
    try {
      await eventAPI.toggleRule(r.id, !r.isActive);
      await fetchTriggers();
    } catch {
      toast.error('Could not toggle rule', 'Error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await eventAPI.deleteRule(deleteId);
      toast.info('Rule removed', 'Deleted');
      setDeleteId(null);
      await fetchTriggers();
    } catch {
      toast.error('Could not delete rule', 'Error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1-Click SaaS & Clay Presets + Rule Builder */}
      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-royal-700/10">
          <div>
            <h3 className="text-base font-black text-royal-950 tracking-tight">Behavioral Events &amp; 3rd-Party Signal Triggers</h3>
            <p className="text-xs text-thistle-500 mt-0.5">
              Fire automated transactional emails or audience actions via <code className="font-mono">POST /api/events/track</code> or <code className="font-mono">/api/signals/ingest</code>.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <button type="button" onClick={() => applyPreset('trial')} className="px-2.5 py-1 rounded-lg bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 font-bold text-royal-800">
              + Trial Expiring Preset
            </button>
            <button type="button" onClick={() => applyPreset('stalled')} className="px-2.5 py-1 rounded-lg bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 font-bold text-royal-800">
              + Stalled Onboarding
            </button>
            <button type="button" onClick={() => applyPreset('clay')} className="px-2.5 py-1 rounded-lg bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 font-bold text-royal-800">
              + Clay Signal Rule
            </button>
          </div>
        </div>

        <form onSubmit={handleCreateRule} className="space-y-3 text-xs bg-thistle-50/70 p-4 rounded-xl border border-royal-700/10">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule Name *"
              className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-semibold"
            />
            <input
              type="text"
              required
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="eventName (e.g. trial.expiring)"
              className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono font-bold"
            />
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as any)}
              className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-bold text-royal-950"
            >
              <option value="SEND_TRANSACTIONAL">Send Transactional Email</option>
              <option value="SUBSCRIBE_GONG">Subscribe to newsletter channel</option>
              <option value="ENROLL_CAMPAIGN">Enroll in Cold Campaign</option>
            </select>
            <input
              type="number"
              min={0}
              value={delayMinutes}
              onChange={(e) => setDelayMinutes(Number(e.target.value))}
              placeholder="Delay (mins)"
              className="px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-mono"
            />
          </div>

          {actionType === 'SEND_TRANSACTIONAL' && (
            <div className="space-y-2">
              <input
                type="text"
                value={templateSubject}
                onChange={(e) => setTemplateSubject(e.target.value)}
                placeholder="Email Subject"
                className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-semibold"
              />
              <textarea
                rows={3}
                value={templateBody}
                onChange={(e) => setTemplateBody(e.target.value)}
                placeholder="Email body (supports {{firstName|there}}, {{event.prop}}, {{signals.summary}})"
                className="w-full p-3 bg-white border border-royal-700/10 rounded-xl font-mono"
              />
            </div>
          )}

          {actionType === 'SUBSCRIBE_GONG' && (
            <select
              value={targetGongId}
              onChange={(e) => setTargetGongId(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-royal-700/10 rounded-xl font-bold"
            >
              <option value="">-- Select target newsletter channel --</option>
              {gongs.map((g) => (
                <option key={g.id} value={g.id}>{g.name} (/{g.slug})</option>
              ))}
            </select>
          )}

          <div className="flex justify-end">
            <button type="submit" disabled={creating} className="px-5 py-2 btn-royal rounded-xl font-bold flex items-center gap-1.5">
              <Icons.Bolt className="text-gold-300" />
              <span>{creating ? 'Saving...' : 'Create Trigger Rule'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Active Rules + Recent Event Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-midas rounded-2xl p-5 space-y-3 text-xs">
          <h4 className="font-black text-royal-950 uppercase tracking-wider text-[11px]">Active Rules ({rules.length})</h4>
          {loading ? (
            <p className="py-6 text-center text-thistle-500">Loading rules...</p>
          ) : rules.length === 0 ? (
            <p className="py-8 text-center text-thistle-500 italic">No trigger rules configured yet.</p>
          ) : (
            <div className="space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="p-3.5 bg-thistle-50/70 border border-royal-700/10 rounded-xl flex items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-royal-950">{r.name}</p>
                    <p className="font-mono text-[10px] text-royal-700 mt-0.5">
                      on <strong>{r.eventName}</strong> &rarr; {r.actionType} ({r.delayMinutes || 0}m delay)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(r)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        r.isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-thistle-100 text-thistle-500'
                      }`}
                    >
                      {r.isActive ? 'ACTIVE' : 'PAUSED'}
                    </button>
                    <button type="button" onClick={() => setDeleteId(r.id)} className="text-thistle-500 hover:text-rose-600 p-1">
                      <Icons.Trash />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-midas rounded-2xl p-5 space-y-3 text-xs">
          <h4 className="font-black text-royal-950 uppercase tracking-wider text-[11px]">Recent Tracked Events &amp; Signals ({logs.length})</h4>
          {loading ? (
            <p className="py-6 text-center text-thistle-500">Loading logs...</p>
          ) : logs.length === 0 ? (
            <p className="py-8 text-center text-thistle-500 italic">No events ingested yet.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {logs.map((ev) => (
                <div key={ev.id} className="p-3 bg-white border border-royal-700/10 rounded-xl flex items-center justify-between font-mono text-[11px]">
                  <div className="truncate">
                    <span className="font-bold text-royal-950">{ev.eventName}</span>
                    <span className="text-thistle-500 ml-2">{ev.email}</span>
                  </div>
                  <span className="text-[10px] text-thistle-500 shrink-0">{new Date(ev.createdAt).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        onConfirm={handleConfirmDelete}
        title="Delete Event Trigger Rule"
        description="Incoming events matching this name will stop executing this trigger."
        confirmLabel="Delete Rule"
        loading={deleting}
      />
    </div>
  );
};