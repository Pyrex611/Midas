import React from 'react';

interface TownCrierAnalyticsProps {
  analytics: {
    totalSubscribers: number;
    netGrowth30d: number;
    totalSent: number;
    broadcastsCount: number;
    churnRate: number;
    unsubscribedCount?: number;
    captureRecovery?: {
      partialCaptures: number;
      recoveriesSent: number;
      recoveredSubscribers: number;
      recoveryRate: number;
    };
    embedFunnel?: {
      impressions: number;
      modalOpens: number;
      step1Starts: number;
      completions: number;
      ecrPct: number;
    };
    topSources?: Array<{ source: string; count: number }>;
  };
}

export const TownCrierAnalytics: React.FC<TownCrierAnalyticsProps> = ({ analytics }) => {
  const recovery = analytics.captureRecovery;
  const funnel = analytics.embedFunnel;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Total Audience</span>
          <p className="text-xl font-black text-royal-950 mt-1">{analytics.totalSubscribers}</p>
          <p className="text-[10px] text-thistle-500 mt-0.5">Active subscribers</p>
        </div>
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">30-Day Growth</span>
          <p className="text-xl font-black text-emerald-700 mt-1">+{analytics.netGrowth30d}</p>
          <p className="text-[10px] text-thistle-500 mt-0.5">New signups</p>
        </div>
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Embed ECR %</span>
          <p className="text-xl font-black text-royal-700 mt-1">{funnel?.ecrPct ?? 0}%</p>
          <p className="text-[10px] text-thistle-500 mt-0.5">
            {(funnel?.impressions || 0) + (funnel?.modalOpens || 0)} views &rarr; {funnel?.completions || 0} signups
          </p>
        </div>
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Cart Recovery</span>
          <p className="text-xl font-black text-royal-700 mt-1">
            {recovery?.recoveredSubscribers || 0}
            <span className="text-xs font-mono text-thistle-500 ml-1">({recovery?.recoveryRate || 0}%)</span>
          </p>
          <p className="text-[10px] text-thistle-500 mt-0.5">
            {recovery?.partialCaptures || 0} partial · {recovery?.recoveriesSent || 0} nudged
          </p>
        </div>
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Total Sent</span>
          <p className="text-xl font-black text-royal-950 mt-1">{analytics.totalSent}</p>
          <p className="text-[10px] text-thistle-500 mt-0.5">{analytics.broadcastsCount} broadcasts</p>
        </div>
        <div className="p-4 card-midas rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Churn Rate</span>
          <p className="text-xl font-black text-amber-700 mt-1">{analytics.churnRate}%</p>
          <p className="text-[10px] text-thistle-500 mt-0.5">{analytics.unsubscribedCount || 0} unsubscribed</p>
        </div>
      </div>

      {analytics.topSources && analytics.topSources.length > 0 && (
        <div className="px-4 py-2.5 bg-white border border-royal-700/10 rounded-xl flex items-center gap-2 flex-wrap text-xs">
          <span className="text-[10px] font-black uppercase tracking-wider text-thistle-500">Top Acquisition Sources:</span>
          {analytics.topSources.map((src) => (
            <span key={src.source} className="px-2 py-0.5 rounded-md bg-thistle-50 border border-royal-700/10 font-mono text-[11px] font-bold text-royal-800">
              {src.source}: {src.count}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};