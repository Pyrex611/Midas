import React, { useState } from 'react';
import { senderAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { Icons } from '../../lib/icons';

export interface Sender {
  id: string;
  localPart: string;
  displayName: string | null;
  status: string;
  dailyLimit: number;
  sentCountToday: number;
  warmupDay: number;
}

interface DomainSenderListProps {
  domainId: string;
  domainName: string;
  sendTestPassedAt: string | null;
  senders: Sender[];
  onRefresh: () => void;
}

export const DomainSenderList: React.FC<DomainSenderListProps> = ({
  domainId,
  domainName,
  sendTestPassedAt,
  senders,
  onRefresh,
}) => {
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [localPart, setLocalPart] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [addingSender, setAddingSender] = useState(false);
  const [editingSenderId, setEditingSenderId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDailyLimit, setEditDailyLimit] = useState<number>(20);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingSenderId, setDeletingSenderId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleAddSender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!localPart.trim()) return;

    setAddingSender(true);
    try {
      await senderAPI.create(domainId, localPart.trim(), displayName.trim() || undefined);
      toast.success(`Sender ${localPart.trim()}@ added to rotation`, 'Created');
      setLocalPart('');
      setDisplayName('');
      setFormOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not create sender mailbox'), 'Sender Limit / Error');
    } finally {
      setAddingSender(false);
    }
  };

  const handleStartEdit = (sender: Sender) => {
    setEditingSenderId(sender.id);
    setEditDisplayName(sender.displayName || '');
    setEditDailyLimit(sender.dailyLimit || 20);
  };

  const handleSaveEdit = async (senderId: string) => {
    setSavingEdit(true);
    try {
      await senderAPI.update(senderId, {
        displayName: editDisplayName.trim(),
        dailyLimit: Math.max(1, Number(editDailyLimit) || 20),
      });
      toast.success('Mailbox sender settings updated', 'Saved');
      setEditingSenderId(null);
      onRefresh();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update sender'), 'Error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSenderId) return;
    setDeleting(true);
    try {
      await senderAPI.delete(deletingSenderId);
      toast.info('Sender mailbox removed from rotation', 'Removed');
      setDeletingSenderId(null);
      onRefresh();
    } catch {
      toast.error('Could not remove sender', 'Error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="border-t border-royal-700/10 pt-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-xs font-bold text-royal-800 uppercase tracking-wider">Sending Mailboxes (Senders)</h4>
        {sendTestPassedAt && (
          <button
            onClick={() => setFormOpen((prev) => !prev)}
            className="text-xs text-royal-700 hover:text-royal-950 font-bold flex items-center gap-1"
          >
            {formOpen ? <Icons.Close className="text-[11px]" /> : <Icons.Plus className="text-[11px] text-gold-600" />}
            <span>{formOpen ? 'Cancel' : 'Add Sender'}</span>
          </button>
        )}
      </div>

      {formOpen && (
        <form onSubmit={handleAddSender} className="mb-4 p-4 bg-thistle-50 border border-royal-700/10 rounded-xl flex flex-wrap items-end gap-3 animate-in fade-in duration-150">
          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Local Address</label>
            <div className="flex items-center">
              <input
                type="text"
                value={localPart}
                onChange={(e) => setLocalPart(e.target.value)}
                placeholder="sales"
                required
                className="w-28 px-2.5 py-1.5 bg-white border border-royal-700/10 rounded-l-lg text-xs font-mono focus:outline-none focus:border-gold-500"
              />
              <span className="px-2.5 py-1.5 border border-l-0 border-royal-700/10 rounded-r-lg bg-thistle-100 text-[11px] text-royal-800 font-mono">
                @{domainName}
              </span>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Display Name (Optional)</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Alex Mercer"
              className="px-2.5 py-1.5 bg-white border border-royal-700/10 rounded-lg text-xs focus:outline-none focus:border-gold-500"
            />
          </div>

          <button
            type="submit"
            disabled={addingSender}
            className="px-4 py-1.5 btn-royal rounded-lg text-xs font-bold"
          >
            {addingSender ? 'Creating...' : 'Save Sender'}
          </button>
        </form>
      )}

      {senders.length === 0 ? (
        <p className="text-xs text-thistle-500 italic">
          {sendTestPassedAt ? 'No senders added yet. Add an address (e.g. sales@, alex@) to attach to campaigns.' : 'Pass the send test above before adding mailboxes.'}
        </p>
      ) : (
        <div className="space-y-2">
          {senders.map((sender) => {
            const isEditing = editingSenderId === sender.id;
            return (
              <div key={sender.id} className="p-3 bg-thistle-50/70 border border-royal-700/10 rounded-xl text-xs space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="font-mono font-bold text-royal-950">{sender.localPart}@{domainName}</span>
                    {sender.displayName && <span className="text-royal-800/75 ml-2 font-medium">"{sender.displayName}"</span>}
                    <span className="text-thistle-500 ml-3 text-[11px]">
                      {sender.sentCountToday}/{sender.dailyLimit} sent today · warmup day {sender.warmupDay}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingSenderId(null) : handleStartEdit(sender))}
                      className="text-royal-700 hover:text-royal-950 font-bold text-xs"
                    >
                      {isEditing ? 'Cancel' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSenderId(sender.id)}
                      className="text-thistle-500 hover:text-rose-600 text-xs font-medium transition-colors flex items-center gap-1"
                    >
                      <Icons.Trash />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-2 border-t border-royal-700/10 flex flex-wrap items-end gap-2">
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Display Name</label>
                      <input
                        type="text"
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        placeholder="Alex Mercer"
                        className="px-2.5 py-1 bg-white border border-royal-700/10 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-thistle-500 mb-0.5">Daily Limit</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={editDailyLimit}
                        onChange={(e) => setEditDailyLimit(Number(e.target.value))}
                        className="w-20 px-2.5 py-1 bg-white border border-royal-700/10 rounded-lg text-xs font-mono font-bold"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(sender.id)}
                      disabled={savingEdit}
                      className="px-3.5 py-1 btn-royal rounded-lg text-xs font-bold"
                    >
                      {savingEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingSenderId)}
        onClose={() => setDeletingSenderId(null)}
        onConfirm={handleConfirmDelete}
        title="Remove Mailbox Sender"
        description="Campaigns using this address will stop dispatching from it."
        confirmLabel="Remove Sender"
        loading={deleting}
      />
    </div>
  );
};