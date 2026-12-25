import React, { useEffect, useState } from 'react';
import { referralAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Icons } from '../../lib/icons';

export const ReferralSettings: React.FC = () => {
  const { toast } = useToast();
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [code, setCode] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('PAYPAL');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [saving, setSaving] = useState(false);

  const loadSummary = async () => {
    try {
      const res = await referralAPI.getMe();
      setSummary(res.data);
      setCode(res.data?.profile?.code || '');
      setPayoutMethod(res.data?.profile?.payoutMethod || 'PAYPAL');
      setPayoutDetails(res.data?.profile?.payoutDetails || '');
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await referralAPI.updateSettings({
        code: code.trim(),
        payoutMethod,
        payoutDetails: payoutDetails.trim(),
      });
      toast.success('Creator Partner settings updated', 'Saved');
      await loadSummary();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not save partner settings'), 'Error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-xs text-thistle-500">Loading Creator Partner dashboard...</div>;
  }

  const partnerLink = `https://midas.pyrexxai.com/dashboard/signup?ref=${encodeURIComponent(summary?.profile?.code || code)}`;
  const stats = summary?.stats || {};

  return (
    <div className="space-y-6 text-xs">
      <div className="card-midas rounded-2xl p-6 space-y-5">
        <div className="pb-3 border-b border-royal-700/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-black text-royal-950 tracking-tight">Creator Partner &amp; Affiliate Program</h3>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                {summary?.profile?.commissionRatePct ?? 30}% RECURRING COMMISSION
              </span>
            </div>
            <p className="text-xs text-thistle-500 mt-0.5">
              Earn 30% recurring revenue on every Chief ($35/mo) and Syndicate ($99/mo) referral + 500 bonus sends per activated signup.
            </p>
          </div>
        </div>

        <div className="p-4 bg-thistle-50 border border-royal-700/10 rounded-xl space-y-2">
          <span className="text-[10px] font-bold uppercase text-thistle-500">Your Unique Partner Referral Link</span>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={partnerLink}
              className="flex-1 px-3 py-2 bg-white border border-royal-700/10 rounded-lg font-mono font-bold text-royal-950 select-all"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(partnerLink);
                toast.success('Partner link copied!', 'Ready to Share');
              }}
              className="px-4 py-2 btn-royal rounded-lg font-bold flex items-center gap-1.5"
            >
              <Icons.Copy className="text-gold-300" />
              <span>Copy Link</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            ['Referred Signups', stats.totalSignups || 0],
            ['Paid Active', stats.paidActive || 0],
            ['Pending (14d Clear)', `$${stats.pendingUsd ?? 0}`],
            ['Available Payout', `$${stats.availableUsd ?? 0}`],
            ['Bonus Sends Earned', `+${stats.bonusSendsEarned || 0}`],
          ].map(([label, val]) => (
            <div key={label as string} className="p-3.5 bg-thistle-50/70 border border-royal-700/10 rounded-xl">
              <span className="text-[10px] font-bold uppercase text-thistle-500 block">{label}</span>
              <span className="text-lg font-black text-royal-950">{val}</span>
            </div>
          ))}
        </div>

        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-royal-700/10 items-end">
          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Custom Partner Code</label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, ''))}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono font-bold"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-thistle-500 mb-1">Payout Method</label>
            <select
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value)}
              className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl font-bold"
            >
              <option value="PAYPAL">PayPal</option>
              <option value="WISE">Wise</option>
              <option value="BANK">Bank / ACH Wire</option>
            </select>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={payoutDetails}
              onChange={(e) => setPayoutDetails(e.target.value)}
              placeholder="payout@email.com or Wise handle"
              className="flex-1 px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl"
            />
            <button type="submit" disabled={saving} className="px-4 py-2 btn-royal rounded-xl font-bold whitespace-nowrap">
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};