import React from 'react';

const TIMEZONES = [
  'UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Europe/London', 'Europe/Berlin', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore', 'Australia/Sydney',
];

interface CampaignAutomationTabProps {
  canEdit: boolean;
  autoReplyEnabled: boolean;
  savingAutoReply: boolean;
  onToggleAutoReply: (checked: boolean) => void;
  sendHourUTC: number;
  savingSendHour: boolean;
  onSendHourChange: (hour: number) => void;
  onSaveSendHour: () => void;
  activeStartHour: number | '';
  activeEndHour: number | '';
  timezone: string;
  useRecipientTimezone: boolean;
  pauseOnNewsletterSignup: boolean;
  savingActiveHours: boolean;
  onStartHourChange: (val: number | '') => void;
  onEndHourChange: (val: number | '') => void;
  onTimezoneChange: (val: string) => void;
  onUseRecipientTimezoneChange: (checked: boolean) => void;
  onPauseOnNewsletterChange: (checked: boolean) => void;
  onSaveActiveHours: () => void;
}

export const CampaignAutomationTab: React.FC<CampaignAutomationTabProps> = ({
  canEdit,
  autoReplyEnabled,
  savingAutoReply,
  onToggleAutoReply,
  sendHourUTC,
  savingSendHour,
  onSendHourChange,
  onSaveSendHour,
  activeStartHour,
  activeEndHour,
  timezone,
  useRecipientTimezone,
  pauseOnNewsletterSignup,
  savingActiveHours,
  onStartHourChange,
  onEndHourChange,
  onTimezoneChange,
  onUseRecipientTimezoneChange,
  onPauseOnNewsletterChange,
  onSaveActiveHours,
}) => {
  return (
    <div className="space-y-6">
      {!canEdit && (
        <div className="p-3 bg-thistle-100 border border-royal-700/10 rounded-xl text-xs text-royal-800 font-medium">
          You have view-only access — automation configurations are displayed in read-only mode.
        </div>
      )}

      {/* Autonomous AI Auto-Reply Toggle */}
      <div className="p-5 card-midas rounded-2xl flex items-center justify-between">
        <div className="max-w-xl">
          <h3 className="text-sm font-bold text-royal-950">Autonomous AI Auto-Reply</h3>
          <p className="text-xs text-thistle-500 mt-1">
            When enabled, incoming replies from leads are analyzed and answered by AI immediately upon receipt.
          </p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            className="sr-only peer"
            checked={autoReplyEnabled}
            disabled={!canEdit || savingAutoReply}
            onChange={(e) => onToggleAutoReply(e.target.checked)}
          />
          <div className="w-11 h-6 bg-thistle-200 rounded-full peer peer-checked:bg-royal-700 peer-disabled:opacity-50 transition-colors" />
          <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-5" />
        </label>
      </div>

      {/* Preferred Send Hour UTC */}
      <div className="p-5 card-midas rounded-2xl space-y-3">
        <div className="pb-2 border-b border-royal-700/10">
          <h3 className="text-sm font-bold text-royal-950">Preferred Send Hour (UTC)</h3>
          <p className="text-xs text-thistle-500 mt-0.5">The queue worker prefers to schedule new mailbox capacity windows around this hour.</p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={sendHourUTC}
            disabled={!canEdit}
            onChange={(e) => onSendHourChange(Number(e.target.value))}
            className="px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950 disabled:opacity-50 focus:outline-none focus:border-gold-500"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00 UTC</option>
            ))}
          </select>
          {canEdit && (
            <button
              onClick={onSaveSendHour}
              disabled={savingSendHour}
              className="px-4 py-2 btn-royal rounded-xl text-xs font-bold"
            >
              {savingSendHour ? 'Saving...' : 'Save Send Hour'}
            </button>
          )}
        </div>
      </div>

      {/* Active Business Hours, Recipient Local Timezone & Cross-Engine Guard */}
      <div className="p-5 card-midas rounded-2xl space-y-4">
        <div className="pb-2 border-b border-royal-700/10">
          <h3 className="text-sm font-bold text-royal-950">Active Business Hours &amp; Deliverability Guardrails</h3>
          <p className="text-xs text-thistle-500 mt-0.5">
            Emails dispatch strictly during this window. Enable Recipient Local Timezone to infer each buyer&apos;s local morning from their domain/enrichment.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Start Hour (0-23)</label>
            <input
              type="number"
              min={0}
              max={23}
              value={activeStartHour}
              disabled={!canEdit}
              onChange={(e) => onStartHourChange(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950 disabled:opacity-50 focus:outline-none focus:border-gold-500"
              placeholder="e.g. 7"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">End Hour (0-23)</label>
            <input
              type="number"
              min={0}
              max={23}
              value={activeEndHour}
              disabled={!canEdit}
              onChange={(e) => onEndHourChange(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950 disabled:opacity-50 focus:outline-none focus:border-gold-500"
              placeholder="e.g. 18"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Fallback Timezone</label>
            <select
              value={timezone}
              disabled={!canEdit}
              onChange={(e) => onTimezoneChange(e.target.value)}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950 disabled:opacity-50 focus:outline-none focus:border-gold-500"
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </div>
          {canEdit && (
            <button
              onClick={onSaveActiveHours}
              disabled={savingActiveHours}
              className="px-4 py-2 btn-royal rounded-xl text-xs font-bold"
            >
              {savingActiveHours ? 'Saving...' : 'Save Rules'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-royal-700/10 text-xs">
          <label className="flex items-start gap-2.5 p-3 bg-thistle-50 border border-royal-700/10 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={useRecipientTimezone}
              disabled={!canEdit}
              onChange={(e) => onUseRecipientTimezoneChange(e.target.checked)}
              className="mt-0.5 rounded text-royal-700"
            />
            <div>
              <span className="font-bold text-royal-950 block">Infer Recipient Local Timezone</span>
              <span className="text-[11px] text-thistle-500">Schedules each lead inside their local morning window (default 7am–6pm) using TLD/enrichment.</span>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 bg-thistle-50 border border-royal-700/10 rounded-xl cursor-pointer">
            <input
              type="checkbox"
              checked={pauseOnNewsletterSignup}
              disabled={!canEdit}
              onChange={(e) => onPauseOnNewsletterChange(e.target.checked)}
              className="mt-0.5 rounded text-royal-700"
            />
            <div>
              <span className="font-bold text-royal-950 block">Cross-Engine Collision Protection</span>
              <span className="text-[11px] text-thistle-500">Auto-pause cold outreach for a lead if they voluntarily subscribe to a Town Crier newsletter channel.</span>
            </div>
          </label>
        </div>
      </div>
    </div>
  );
};