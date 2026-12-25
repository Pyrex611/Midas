import React, { useState } from 'react';
import { townCrierAPI } from '../../../services/api';
import { Pagination } from '../../Pagination';
import { useToast } from '../../../context/ToastContext';
import { Icons } from '../../../lib/icons';

interface TownCrierAudienceTabProps {
  recipients: any[];
  gongs?: any[];
  captureSessions?: any[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  loading: boolean;
  statusFilter: string;
  gongFilter: string;
  tagFilter: string;
  onFilterChange: (filters: { status?: string; gongId?: string; tag?: string }) => void;
  onPageChange: (page: number) => void;
  onOpenAddRecipient: () => void;
  onRefresh: () => void;
}

export const TownCrierAudienceTab: React.FC<TownCrierAudienceTabProps> = ({
  recipients,
  gongs = [],
  captureSessions = [],
  pagination,
  loading,
  statusFilter,
  gongFilter,
  tagFilter,
  onFilterChange,
  onPageChange,
  onOpenAddRecipient,
  onRefresh,
}) => {
  const { toast } = useToast();
  const [view, setView] = useState<'subscribers' | 'recovery'>('subscribers');
  const [localTag, setLocalTag] = useState(tagFilter);

  const handleDeleteRecipient = async (id: string) => {
    try {
      await townCrierAPI.deleteRecipient(id);
      toast.info('Subscriber removed', 'Removed');
      onRefresh();
    } catch {
      toast.error('Could not remove subscriber', 'Error');
    }
  };

  const applyTagSearch = (e: React.FormEvent) => {
    e.preventDefault();
    onFilterChange({ tag: localTag.trim() });
  };

  return (
    <div className="space-y-4">
      <div className="p-3.5 bg-white rounded-2xl border border-royal-700/10 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 text-xs">
        <div className="flex bg-thistle-100 p-1 rounded-xl border border-royal-700/10 self-start">
          <button
            type="button"
            onClick={() => setView('subscribers')}
            className={`px-3.5 py-1.5 rounded-lg font-bold transition-all ${
              view === 'subscribers' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'
            }`}
          >
            Subscribers ({pagination.total || recipients.length})
          </button>
          <button
            type="button"
            onClick={() => setView('recovery')}
            className={`px-3.5 py-1.5 rounded-lg font-bold transition-all ${
              view === 'recovery' ? 'bg-royal-700 text-white shadow-xs' : 'text-royal-800 hover:bg-white/60'
            }`}
          >
            Cart Recovery ({captureSessions.length})
          </button>
        </div>

        {view === 'subscribers' && (
          <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
            <select
              value={gongFilter}
              onChange={(e) => onFilterChange({ gongId: e.target.value })}
              className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold text-royal-950 focus:outline-none focus:border-gold-500"
            >
              <option value="all">All newsletter channels</option>
              {gongs.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} (/{g.slug})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => onFilterChange({ status: e.target.value })}
              className="px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl font-semibold text-royal-950 focus:outline-none focus:border-gold-500"
            >
              <option value="all">Status: All</option>
              <option value="SUBSCRIBED">SUBSCRIBED</option>
              <option value="UNSUBSCRIBED">UNSUBSCRIBED</option>
              <option value="BOUNCED">BOUNCED</option>
            </select>

            <form onSubmit={applyTagSearch} className="flex items-center gap-1.5">
              <input
                type="text"
                value={localTag}
                onChange={(e) => setLocalTag(e.target.value)}
                placeholder="Filter by tag..."
                className="w-36 px-3 py-1.5 bg-thistle-50 border border-royal-700/10 rounded-xl font-mono text-xs text-royal-950 focus:outline-none focus:border-gold-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-thistle-100 hover:bg-thistle-200 border border-royal-700/10 rounded-xl font-bold text-royal-800"
              >
                Filter
              </button>
            </form>
          </div>
        )}
      </div>

      {view === 'recovery' ? (
        <div className="bg-white rounded-2xl border border-royal-700/10 overflow-hidden shadow-xs">
          {captureSessions.length === 0 ? (
            <div className="py-16 text-center text-xs text-thistle-500">
              No partial capture sessions recorded yet. Enable Cart Recovery inside any newsletter channel to track drop-offs.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
                <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10 text-[10px]">
                  <tr>
                    <th className="py-3 px-4">Prospect Email</th>
                    <th className="py-3 px-4">Newsletter channel</th>
                    <th className="py-3 px-4">Recovery State</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4">Recovery Sent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
                  {captureSessions.map((cs) => (
                    <tr key={cs.id} className="hover:bg-thistle-50/80">
                      <td className="py-3 px-4 font-mono font-bold text-royal-950">{cs.email}</td>
                      <td className="py-3 px-4 text-royal-800">{cs.gong?.name || '—'}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          cs.status === 'RECOVERED' || cs.status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : cs.status === 'RECOVERY_SENT'
                            ? 'bg-royal-700 text-gold-300 border-royal-700/12'
                            : cs.status === 'SUPPRESSED'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-800 border-royal-700/12'
                        }`}>
                          {cs.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-thistle-500">{new Date(cs.lastTouchedAt).toLocaleString()}</td>
                      <td className="py-3 px-4 text-thistle-500">
                        {cs.recoverySentAt ? new Date(cs.recoverySentAt).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="py-24 text-center text-xs text-thistle-500">Loading subscribers...</div>
      ) : recipients.length === 0 ? (
        <div className="py-20 text-center text-xs text-thistle-500 space-y-2 card-midas rounded-2xl">
          <p>No newsletter subscribers match these filters.</p>
          <button
            onClick={onOpenAddRecipient}
            className="text-royal-700 font-bold hover:underline"
          >
            Add your first subscriber or import a CSV
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-royal-700/10 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
              <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10">
                <tr>
                  <th className="py-3 px-4">Subscriber</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Tags</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Joined Date</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
                {recipients.map((r) => (
                  <tr key={r.id} className="hover:bg-thistle-50/80">
                    <td className="py-3 px-4">
                      <p className="font-bold text-royal-950">{r.name || 'Anonymous'}</p>
                      <p className="text-[11px] text-thistle-500 font-mono">{r.email}</p>
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        r.status === 'SUBSCRIBED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : r.status === 'BOUNCED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-thistle-100 text-thistle-500 border-royal-700/10'
                      }`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {(r.tags || []).length === 0 ? (
                          <span className="text-thistle-500">—</span>
                        ) : (
                          r.tags.map((t: string) => (
                            <span key={t} className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-thistle-100 text-royal-800 border border-royal-700/10">
                              {t}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-[10px] font-mono text-royal-800 uppercase bg-thistle-50 border border-royal-700/10 px-1.5 py-0.5 rounded">
                        {r.source}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-thistle-500">{new Date(r.createdAt).toLocaleDateString()}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleDeleteRecipient(r.id)}
                        className="text-thistle-500 hover:text-rose-600 text-xs p-1"
                        title="Remove subscriber"
                      >
                        <Icons.Trash />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-4 border-t border-royal-700/10">
            <Pagination
              currentPage={pagination.page}
              totalPages={pagination.totalPages}
              onPageChange={onPageChange}
            />
          </div>
        </div>
      )}
    </div>
  );
};