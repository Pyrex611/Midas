import React, { useEffect, useState } from 'react';
import { townCrierAPI, getErrorMessage } from '../services/api';
import { useToast } from '../context/ToastContext';
import { TownCrierHeader } from '../components/townCrier/TownCrierHeader';
import { TownCrierAnalytics } from '../components/townCrier/TownCrierAnalytics';
import { TownCrierBroadcastsTab } from '../components/townCrier/tabs/TownCrierBroadcastsTab';
import { TownCrierGongsTab } from '../components/townCrier/tabs/TownCrierGongsTab';
import { TownCrierAudienceTab } from '../components/townCrier/tabs/TownCrierAudienceTab';
import { TownCrierTriggersTab } from '../components/townCrier/tabs/TownCrierTriggersTab';
import { TownCrierComposerDrawer } from '../components/townCrier/drawers/TownCrierComposerDrawer';
import { TownCrierGongDrawer } from '../components/townCrier/drawers/TownCrierGongDrawer';
import { TownCrierAddRecipientDrawer } from '../components/townCrier/drawers/TownCrierAddRecipientDrawer';
import { TownCrierEmbedDrawer } from '../components/townCrier/drawers/TownCrierEmbedDrawer';
import { GongQuickstartModal } from '../components/townCrier/GongQuickstartModal';
import { RefugeeMigratorDrawer } from '../components/migrator/RefugeeMigratorDrawer';

type Tab = 'broadcasts' | 'gongs' | 'triggers' | 'audience';

export const TownCrier: React.FC = () => {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<Tab>('broadcasts');

  const [analytics, setAnalytics] = useState<any>({
    totalSubscribers: 0,
    netGrowth30d: 0,
    churnRate: 0,
    broadcastsCount: 0,
    totalSent: 0,
  });

  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [loadingBroadcasts, setLoadingBroadcasts] = useState(true);

  const [gongs, setGongs] = useState<any[]>([]);
  const [loadingGongs, setLoadingGongs] = useState(false);
  const [editingGong, setEditingGong] = useState<any | null>(null);

  const [quickstartGong, setQuickstartGong] = useState<any | null>(null);

  const [recipients, setRecipients] = useState<any[]>([]);
  const [captureSessions, setCaptureSessions] = useState<any[]>([]);
  const [audienceStatusFilter, setAudienceStatusFilter] = useState('all');
  const [audienceGongFilter, setAudienceGongFilter] = useState('all');
  const [audienceTagFilter, setAudienceTagFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loadingAudience, setLoadingAudience] = useState(false);

  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [isGongDrawerOpen, setIsGongDrawerOpen] = useState(false);
  const [isAddRecipientOpen, setIsAddRecipientOpen] = useState(false);
  const [isEmbedDrawerOpen, setIsEmbedDrawerOpen] = useState(false);
  const [isMigratorOpen, setIsMigratorOpen] = useState(false);

  const fetchAnalytics = async () => {
    try {
      const res = await townCrierAPI.getAnalytics();
      setAnalytics(res.data);
    } catch {}
  };

  const fetchBroadcasts = async () => {
    try {
      const res = await townCrierAPI.getBroadcasts();
      setBroadcasts(res.data || []);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load broadcasts'), 'Network Error');
    } finally {
      setLoadingBroadcasts(false);
    }
  };

  const fetchGongs = async () => {
    setLoadingGongs(true);
    try {
      const res = await townCrierAPI.getGongs();
      setGongs(res.data?.gongs || []);
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Failed to load Gong channels'), 'Error');
    } finally {
      setLoadingGongs(false);
    }
  };

  const fetchRecipients = async (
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
  };

  useEffect(() => {
    fetchAnalytics();
    fetchGongs();
  }, []);

  useEffect(() => {
    if (activeTab === 'broadcasts') fetchBroadcasts();
    if (activeTab === 'gongs') fetchGongs();
    if (activeTab === 'audience') fetchRecipients(1);
  }, [activeTab]);

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      <TownCrierHeader
        activeTab={activeTab}
        onOpenComposer={() => setIsComposerOpen(true)}
        onOpenAddRecipient={() => setIsAddRecipientOpen(true)}
        onOpenCreateGong={() => {
          setEditingGong(null);
          setIsGongDrawerOpen(true);
        }}
        onOpenEmbedDrawer={() => setIsEmbedDrawerOpen(true)}
        onOpenMigrator={() => setIsMigratorOpen(true)}
        onRefreshAudience={() => {
          fetchRecipients(1);
          fetchAnalytics();
        }}
      />

      <TownCrierAnalytics analytics={analytics} />

      <div className="border-b border-royal-700/10">
        <nav className="flex space-x-8">
          {[
            ['broadcasts', 'Broadcasts & Essays'],
            ['gongs', `Channels / Gongs (${gongs.length})`],
            ['triggers', 'Triggers & Signals'],
            ['audience', `Audience (${pagination.total || analytics.totalSubscribers || 0})`],
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key as Tab)}
              className={`py-3 px-1 border-b-2 text-xs font-bold transition-colors ${
                activeTab === key
                  ? 'border-royal-700 text-royal-800'
                  : 'border-transparent text-thistle-500 hover:text-royal-800'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      {activeTab === 'broadcasts' && (
        <TownCrierBroadcastsTab
          broadcasts={broadcasts}
          loading={loadingBroadcasts}
          onOpenComposer={() => setIsComposerOpen(true)}
          onRefresh={() => {
            fetchBroadcasts();
            fetchAnalytics();
          }}
        />
      )}

      {activeTab === 'gongs' && (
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

      {activeTab === 'triggers' && <TownCrierTriggersTab gongs={gongs} />}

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
      )}

      <TownCrierGongDrawer
        isOpen={isGongDrawerOpen}
        onClose={() => setIsGongDrawerOpen(false)}
        editingGong={editingGong}
        onSuccess={(savedGong) => {
          fetchGongs();
          fetchAnalytics();
          setQuickstartGong(savedGong);
        }}
      />

      <GongQuickstartModal
        isOpen={Boolean(quickstartGong)}
        onClose={() => setQuickstartGong(null)}
        gong={quickstartGong}
      />

      <TownCrierComposerDrawer
        isOpen={isComposerOpen}
        onClose={() => setIsComposerOpen(false)}
        gongs={gongs}
        onSuccess={() => {
          fetchBroadcasts();
          fetchAnalytics();
        }}
      />

      <TownCrierAddRecipientDrawer
        isOpen={isAddRecipientOpen}
        onClose={() => setIsAddRecipientOpen(false)}
        onSuccess={() => {
          fetchRecipients(1);
          fetchAnalytics();
        }}
      />

      <TownCrierEmbedDrawer
        isOpen={isEmbedDrawerOpen}
        onClose={() => setIsEmbedDrawerOpen(false)}
        gongs={gongs}
      />

      <RefugeeMigratorDrawer
        isOpen={isMigratorOpen}
        onClose={() => setIsMigratorOpen(false)}
        defaultTargetMode="TOWN_CRIER"
        gongs={gongs}
        onSuccess={() => {
          fetchRecipients(1);
          fetchAnalytics();
        }}
      />
    </div>
  );
};