import React, { useCallback, useEffect, useState } from 'react';
import api, { getErrorMessage } from '../services/api';

type Approval = { id: string; summary: string; createdAt: string; expiresAt: string };

export const Approvals: React.FC = () => {
  const [items, setItems] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setItems((await api.get('/approvals')).data); setError(''); }
    catch (err) { setError(getErrorMessage(err, 'Could not load approvals.')); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (id: string, approve: boolean) => {
    try { await api.post(`/approvals/${id}/decision`, { approve }); await load(); }
    catch (err) { setError(getErrorMessage(err, 'Could not save your decision.')); await load(); }
  };

  return (
    <>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <div>
          <h1 className="text-xl font-black text-royal-950">Approvals</h1>
          <p className="text-xs text-thistle-500">An AI agent asked to send email on your behalf. Nothing is sent until you approve. Requests expire after 30 minutes.</p>
        </div>
        {error && <div role="alert" className="p-3 rounded-xl bg-red-50 text-red-800 text-xs">{error}</div>}
        {loading ? <p className="text-xs text-thistle-500">Loading…</p> : items.length === 0 ? (
          <p className="py-16 text-center text-xs text-thistle-500">Nothing is waiting for your approval.</p>
        ) : items.map((a) => (
          <div key={a.id} className="p-4 bg-white border border-royal-700/10 rounded-2xl space-y-3">
            <p className="text-sm text-royal-950 break-words">{a.summary}</p>
            <p className="text-[11px] text-thistle-500">Requested {new Date(a.createdAt).toLocaleString()}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => decide(a.id, true)} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold">Approve</button>
              <button type="button" onClick={() => decide(a.id, false)} className="px-4 py-2 bg-white border border-royal-700/10 rounded-xl text-xs font-bold text-royal-950">Deny</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
};

export default Approvals;
