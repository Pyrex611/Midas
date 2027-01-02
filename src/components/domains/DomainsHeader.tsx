import React from 'react';
import { Icons } from '../../lib/icons';

interface DomainsHeaderProps {
  domainsCount: number;
  onOpenConnectDrawer: () => void;
  onOpenMailboxWizard?: () => void;
  onOpenBuyDomain?: () => void;
}

export const DomainsHeader: React.FC<DomainsHeaderProps> = ({
  domainsCount,
  onOpenConnectDrawer,
  onOpenMailboxWizard,
  onOpenBuyDomain,
}) => {
  return (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-royal-700/10">
      <div>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl sm:text-3xl font-black text-royal-950 tracking-tight">Sending Domains</h1>
          <button
            onClick={onOpenConnectDrawer}
            className="px-3.5 py-1.5 btn-royal text-xs font-bold rounded-xl flex items-center gap-1.5"
          >
            <Icons.Plus className="text-gold-300" />
            <span>Connect New Domain</span>
          </button>
          {onOpenBuyDomain && (
            <button
              onClick={onOpenBuyDomain}
              className="px-3.5 py-1.5 bg-white border border-royal-700/10 text-royal-950 text-xs font-bold rounded-xl flex items-center gap-1.5 hover:bg-thistle-50"
            >
              <Icons.Search className="text-gold-600" />
              <span>Buy a Domain</span>
            </button>
          )}
          {onOpenMailboxWizard && (
            <button
              onClick={onOpenMailboxWizard}
              className="px-3.5 py-1.5 bg-white border border-royal-700/10 text-royal-950 text-xs font-bold rounded-xl flex items-center gap-1.5 hover:bg-thistle-50"
            >
              <span>Connect Mailbox</span>
            </button>
          )}
        </div>
        <p className="text-xs text-thistle-500 mt-1">
          Manage authenticated sending domains, Mailgun keys, sender avatars (BIMI), and mailbox quotas.
        </p>
      </div>

      <div className="text-xs font-bold bg-white text-royal-800 px-3 py-1.5 rounded-xl border border-royal-700/10 shadow-xs">
        {domainsCount} Domain{domainsCount === 1 ? '' : 's'} Active
      </div>
    </div>
  );
};