import React, { useState, useRef } from 'react';
import { Sheet } from '../common/Sheet';
import { migratorAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Icons } from '../../lib/icons';

interface RefugeeMigratorDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTargetMode?: 'TOWN_CRIER' | 'CAMPAIGN_LEADS';
  gongs?: any[];
  campaigns?: any[];
  onSuccess?: () => void;
}

export const RefugeeMigratorDrawer: React.FC<RefugeeMigratorDrawerProps> = ({
  isOpen,
  onClose,
  defaultTargetMode = 'TOWN_CRIER',
  gongs = [],
  campaigns = [],
  onSuccess,
}) => {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [source, setSource] = useState<'mailchimp' | 'beehiiv' | 'kit' | 'instantly'>('mailchimp');
  const [targetMode, setTargetMode] = useState<'TOWN_CRIER' | 'CAMPAIGN_LEADS'>(defaultTargetMode);
  const [gongId, setGongId] = useState('');
  const [campaignId, setCampaignId] = useState('');

  const [beehiivApiKey, setBeehiivApiKey] = useState('');
  const [beehiivPubId, setBeehiivPubId] = useState('');
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<any>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    setReport(null);
    try {
      const res = await migratorAPI.importCsv(file, {
        source,
        targetMode,
        gongId: gongId || undefined,
        campaignId: campaignId || undefined,
      });
      setReport(res.data);
      toast.success(`Migrated ${res.data.importedCount} record(s) from ${source}`, 'Migration Complete');
      onSuccess?.();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'CSV migration failed'), 'Import Error');
    } finally {
      setImporting(false);
    }
  };

  const handleBeehiivSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!beehiivApiKey.trim() || !beehiivPubId.trim()) return;
    setImporting(true);
    setReport(null);
    try {
      const res = await migratorAPI.importBeehiivApi({
        apiKey: beehiivApiKey.trim(),
        publicationId: beehiivPubId.trim(),
        gongId: gongId || undefined,
      });
      setReport(res.data);
      toast.success(`Synced ${res.data.importedCount} Beehiiv subscriber(s)`, 'Sync Complete');
      onSuccess?.();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Beehiiv API sync failed'), 'Sync Error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="1-Click Refugee Migrator"
      description="Switch cleanly from Mailchimp, Beehiiv, Kit, or Instantly. Unsubscribed and bounced statuses are strictly preserved for compliance."
      width="lg"
    >
      <div className="space-y-5 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            ['mailchimp', 'Mailchimp'],
            ['beehiiv', 'Beehiiv'],
            ['kit', 'Kit / ConvertKit'],
            ['instantly', 'Instantly'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSource(id as any);
                if (id === 'instantly') setTargetMode('CAMPAIGN_LEADS');
                else setTargetMode('TOWN_CRIER');
              }}
              className={`py-2 px-3 rounded-xl border font-bold text-center transition-all ${
                source === id ? 'bg-royal-700 text-white border-gold-400/60' : 'bg-thistle-50 text-royal-800 border-royal-700/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-950">
          <strong>CAN-SPAM &amp; GDPR Suppression Shield:</strong> Any contact marked <code className="font-mono">unsubscribed</code>, <code className="font-mono">cleaned</code>, or <code className="font-mono">bounced</code> in your export is locked from future sends automatically.
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Import Destination</label>
            <select
              value={targetMode}
              onChange={(e) => setTargetMode(e.target.value as any)}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold"
            >
              <option value="TOWN_CRIER">Town Crier Newsletter Audience</option>
              <option value="CAMPAIGN_LEADS">Cold Outbound Leads</option>
            </select>
          </div>

          {targetMode === 'TOWN_CRIER' ? (
            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Attach to newsletter channel</label>
              <select
                value={gongId}
                onChange={(e) => setGongId(e.target.value)}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold"
              >
                <option value="">-- Global Audience --</option>
                {gongs.map((g) => (
                  <option key={g.id} value={g.id}>{g.name} (/{g.slug})</option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Attach to Campaign (Optional)</label>
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold"
              >
                <option value="">-- Global Leads Pool --</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="p-5 border-2 border-dashed border-royal-700/12 rounded-2xl bg-thistle-50/70 text-center space-y-2.5">
          <input ref={fileRef} type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
          <p className="font-bold text-royal-950">Upload your {source.toUpperCase()} CSV export</p>
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="px-5 py-2 btn-royal rounded-xl font-bold inline-flex items-center gap-1.5"
          >
            <Icons.Upload className="text-gold-300" />
            <span>{importing ? 'Migrating Contacts...' : `Select ${source} CSV`}</span>
          </button>
        </div>

        {source === 'beehiiv' && (
          <form onSubmit={handleBeehiivSync} className="p-4 bg-thistle-50 border border-royal-700/10 rounded-2xl space-y-3">
            <p className="font-bold text-royal-950">Or Sync Directly via Read-Only Beehiiv v2 API</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                value={beehiivApiKey}
                onChange={(e) => setBeehiivApiKey(e.target.value)}
                placeholder="Beehiiv API Key"
                className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono"
              />
              <input
                type="text"
                value={beehiivPubId}
                onChange={(e) => setBeehiivPubId(e.target.value)}
                placeholder="pub_xxxxxxxx-xxxx-..."
                className="px-3 py-1.5 bg-white border border-royal-700/10 rounded-lg font-mono"
              />
            </div>
            <button type="submit" disabled={importing} className="px-4 py-1.5 btn-royal rounded-lg font-bold">
              Sync via Beehiiv API
            </button>
          </form>
        )}

        {report && (
          <div className="p-4 bg-white border border-royal-700/12 rounded-xl space-y-1.5 font-mono text-[11px]">
            <p className="font-bold text-emerald-700">✓ Migration Summary ({report.source})</p>
            <p>Total Rows: {report.totalRows} · Imported: {report.importedCount} · Active: {report.activeCount}</p>
            <p className="text-amber-800">Suppressed / Unsubscribed Preserved: {report.suppressedPreserved}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
};