import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet } from '../common/Sheet';
import { registrarAPI, domainAPI, getErrorMessage } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_DOMAIN_MARKUP, DomainMarkup, domainOrderPricing, formatUsd } from '../../lib/domainPricing';

interface DomainResult {
  domain: string;
  available: boolean;
  years: number;
  price: number | null;
  renewalPrice: number | null;
  currency?: string;
  platformFee: number | null;
  totalPrice: number | null;
  renewalPlatformFee: number | null;
  renewalTotalPrice: number | null;
  premium: boolean;
  reason?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onOpenConnectProvider: (domainName: string) => void;
  onOpenMailboxWizard: () => void;
}

const EMPTY_CONTACT = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address1: '',
  address2: '',
  city: '',
  state: '',
  zip: '',
  country: 'US',
  companyName: '',
};

const inputClass = 'w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs text-royal-950 focus:outline-none focus:border-gold-500';

export const DomainPurchaseDrawer: React.FC<Props> = ({ isOpen, onClose, onSuccess, onOpenConnectProvider, onOpenMailboxWizard }) => {
  const { toast } = useToast();
  const { user } = useAuth();
  const [step, setStep] = useState<'search' | 'checkout' | 'tracking' | 'setup'>('search');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<DomainResult[]>([]);
  const [markup, setMarkup] = useState<DomainMarkup>(DEFAULT_DOMAIN_MARKUP);
  const [selected, setSelected] = useState<DomainResult | null>(null);
  const [years, setYears] = useState(1);
  const [autoRenew, setAutoRenew] = useState(true);
  const [contact, setContact] = useState({ ...EMPTY_CONTACT });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<any | null>(null);
  const [setupDomain, setSetupDomain] = useState<any | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollCount = useRef(0);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setContact((prev) => (prev.email ? prev : { ...prev, email: user?.email || '', firstName: user?.name?.split(' ')[0] || '', lastName: user?.name?.split(' ').slice(1).join(' ') || '' }));
    registrarAPI.orders().then((res) => setOrders(res.data?.orders || [])).catch(() => {});
  }, [isOpen, user?.email, user?.name]);

  useEffect(() => {
    if (!isOpen) {
      if (pollTimer.current) clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
      pollTimer.current = null;
    };
  }, [isOpen]);

  const checkoutPricing = useMemo(() => {
    if (!selected || selected.price === null) return null;
    return domainOrderPricing(selected.price, years, markup);
  }, [selected, years, markup]);

  const checkOrder = async (orderId: string, silent = false) => {
    try {
      const res = await registrarAPI.order(orderId);
      setOrder(res.data);
      if (res.data?.status === 'COMPLETED') {
        if (pollTimer.current) clearInterval(pollTimer.current);
        pollTimer.current = null;
        await refreshSetupDomain(selected?.domain || res.data?.domainName || '');
        setStep('setup');
        onSuccess();
        if (!silent) toast.success(`${res.data.domainName} is registered. Next: set up email.`, 'Domain purchased');
      } else if (res.data?.status === 'FAILED') {
        if (pollTimer.current) clearInterval(pollTimer.current);
        pollTimer.current = null;
        setError(res.data.errorMessage || 'Vercel could not complete this order.');
      }
    } catch (err: any) {
      if (!silent) setError(getErrorMessage(err, 'Could not refresh order status'));
    }
  };

  const refreshSetupDomain = async (domainName: string) => {
    try {
      const res = await domainAPI.getAll();
      const list = Array.isArray(res.data) ? res.data : [];
      setSetupDomain(list.find((d: any) => d.domainName?.toLowerCase() === domainName.toLowerCase()) || null);
    } catch {}
  };

  const startTracking = (created: any) => {
    setOrder(created);
    setError('');
    setStep('tracking');
    pollCount.current = 0;
    if (pollTimer.current) clearInterval(pollTimer.current);
    if (created?.status === 'COMPLETED') {
      void checkOrder(created.id);
      return;
    }
    pollTimer.current = setInterval(() => {
      pollCount.current += 1;
      void checkOrder(created.id, true);
      if (pollCount.current >= 36 && pollTimer.current) {
        clearInterval(pollTimer.current);
        pollTimer.current = null;
      }
    }, 5000);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const domains = query.split(/[\s,]+/).map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (domains.length === 0) return;
    setSearching(true);
    setError('');
    setResults([]);
    setSelected(null);
    try {
      const res = await registrarAPI.search(domains.slice(0, 5));
      setResults(res.data?.results || []);
      if (res.data?.markup) setMarkup(res.data.markup);
      if (!res.data?.results?.length) setError('No results returned. Check the domain spelling.');
    } catch (err: any) {
      setError(getErrorMessage(err, 'Could not search domains'));
    } finally {
      setSearching(false);
    }
  };

  const chooseDomain = (result: DomainResult) => {
    if (!result.available) return;
    setSelected(result);
    setYears(1);
    setAutoRenew(true);
    setError('');
    setStep('checkout');
  };

  const handleBuy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !checkoutPricing) return;
    setSubmitting(true);
    setError('');
    try {
      const payload = {
        years,
        autoRenew,
        // Vercel's expectedPrice is the registrar base price (not the customer total with platform fee).
        expectedPrice: checkoutPricing.baseTotal,
        contact: { ...contact, address2: contact.address2 || undefined, companyName: contact.companyName || undefined },
        idempotencyKey: `midas-domain-${selected.domain}-${Date.now()}`,
      };
      const res = await registrarAPI.buy(selected.domain, payload);
      toast.success(`Purchase submitted for ${selected.domain}`, 'Order placed');
      startTracking(res.data);
    } catch (err: any) {
      setError(getErrorMessage(err, 'Could not purchase domain'));
    } finally {
      setSubmitting(false);
    }
  };

  const setupSteps = useMemo(() => {
    const d = setupDomain;
    return [
      { label: 'Domain purchased', done: true, detail: order?.domainName || selected?.domain || 'Registered with Vercel' },
      {
        label: 'Email provider connected',
        done: Boolean(d && (d.status === 'active' || d.sendTestPassedAt) && (d.espProvider || 'mailgun')),
        detail: d ? `${d.espProvider || 'mailgun'} · ${d.status || 'pending'}` : (order?.domainName ? 'Pending — connect Mailgun, Resend or SMTP' : 'Pending'),
      },
      { label: 'Mail DNS records verified', done: Boolean(d && d.spfStatus && d.dkimStatus), detail: d ? `SPF ${d.spfStatus ? '✓' : 'pending'} · DKIM ${d.dkimStatus ? '✓' : 'pending'}` : 'Pending' },
      { label: 'Sending mailbox created', done: Boolean(d && (d.senders || []).length > 0), detail: d ? `${(d.senders || []).length} mailbox(es)` : 'Pending' },
      { label: 'Test email passed', done: Boolean(d?.sendTestPassedAt), detail: d?.sendTestPassedAt ? 'Verified' : 'Pending' },
    ];
  }, [setupDomain, order, selected]);

  const contactValid = Boolean(
    contact.firstName.trim() && contact.lastName.trim() && contact.email.trim() && contact.phone.trim() &&
    contact.address1.trim() && contact.city.trim() && contact.state.trim() && contact.zip.trim() && contact.country.trim()
  );

  const setC = (key: keyof typeof EMPTY_CONTACT, value: string) => setContact((prev) => ({ ...prev, [key]: value }));

  return (
    <Sheet
      isOpen={isOpen}
      onClose={() => { if (!submitting) onClose(); }}
      title="Buy a Domain"
      description="Search live Vercel registrar availability and pricing in USD. Buying a domain registers it — email setup is a separate next step."
      width="xl"
    >
      {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>}

      {step === 'search' && (
        <div className="space-y-4">
          <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. jaysbistro.shop, jaysbistro.com"
              aria-label="Domain names to search"
              className={inputClass + ' flex-1'}
            />
            <button type="submit" disabled={searching || !query.trim()} className="px-4 py-2 btn-royal rounded-xl text-xs font-bold disabled:opacity-50">
              {searching ? 'Searching…' : 'Search domains'}
            </button>
          </form>
          <p className="text-[11px] text-thistle-500">
            Search up to 5 names (comma separated). Prices are Vercel at-cost in USD plus a transparent {markup.percent}% platform fee (min ${markup.minUsd}, max ${markup.maxUsd} per order).
          </p>

          {results.length > 0 && (
            <div className="border border-royal-700/10 rounded-xl overflow-x-auto">
              <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
                <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Domain</th>
                    <th className="py-2.5 px-3">Registration</th>
                    <th className="py-2.5 px-3">Platform fee</th>
                    <th className="py-2.5 px-3">Total today</th>
                    <th className="py-2.5 px-3">Renews at</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10">
                  {results.map((r) => (
                    <tr key={r.domain}>
                      <td className="py-2.5 px-3 font-mono font-bold text-royal-950">
                        {r.domain}
                        {r.premium && <span className="ml-1.5 text-[9px] uppercase font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-1">Premium</span>}
                      </td>
                      <td className="py-2.5 px-3">{r.available ? formatUsd(r.price) : <span className="text-rose-700 font-bold">Unavailable</span>}</td>
                      <td className="py-2.5 px-3">{r.available ? formatUsd(r.platformFee) : '—'}</td>
                      <td className="py-2.5 px-3 font-bold">{r.available ? `${formatUsd(r.totalPrice)} USD` : '—'}</td>
                      <td className="py-2.5 px-3 text-thistle-500">{r.available ? `${formatUsd(r.renewalTotalPrice)}/yr` : '—'}</td>
                      <td className="py-2.5 px-3 text-right">
                        {r.available ? (
                          <button type="button" onClick={() => chooseDomain(r)} className="px-3 py-1.5 btn-royal rounded-lg text-xs font-bold">Buy</button>
                        ) : (
                          <span className="text-[11px] text-thistle-500">Try another</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {orders.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] font-bold uppercase text-thistle-500">Recent domain orders</p>
              <div className="space-y-1.5">
                {orders.slice(0, 5).map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-royal-700/10 bg-thistle-50/60 text-xs">
                    <span className="font-mono font-bold">{o.domainName}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white border border-royal-700/10">{o.status}</span>
                    <button type="button" onClick={() => { setSelected({ domain: o.domainName } as DomainResult); setOrder(o); setStep(o.status === 'COMPLETED' ? 'setup' : 'tracking'); if (o.status === 'COMPLETED') void refreshSetupDomain(o.domainName); else startTracking(o); }} className="text-royal-700 font-bold hover:underline">
                      {o.status === 'COMPLETED' ? 'Continue setup' : 'Check status'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] text-thistle-500">
            Tip: MIDAS managed transactional delivery works right away without using this domain. Buying a domain is for branded sending, receiving mailboxes, Town Crier pages or a custom storefront domain.
          </p>
        </div>
      )}

      {step === 'checkout' && selected && checkoutPricing && (
        <form onSubmit={handleBuy} className="space-y-4 text-xs">
          <div className="p-3 bg-thistle-50 border border-royal-700/10 rounded-xl flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono font-black text-sm text-royal-950">{selected.domain}</p>
              <p className="text-thistle-500 mt-0.5">Registered with Vercel in your name · charged in USD</p>
            </div>
            <button type="button" onClick={() => setStep('search')} className="text-royal-700 font-bold hover:underline">Change domain</button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase mb-1">Registration term</label>
              <select value={years} onChange={(e) => setYears(Number(e.target.value))} className={inputClass}>
                {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y} year{y > 1 ? 's' : ''}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 pt-5 font-semibold text-royal-950">
              <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
              Auto-renew (can be changed later)
            </label>
          </div>

          <div className="p-3 rounded-xl border border-royal-700/10 space-y-1.5">
            <div className="flex justify-between"><span>Registration ({years} yr × {formatUsd(selected.price)})</span><span>{formatUsd(checkoutPricing.baseTotal)}</span></div>
            <div className="flex justify-between"><span>Platform fee ({markup.percent}%, min ${markup.minUsd}, max ${markup.maxUsd})</span><span>{formatUsd(checkoutPricing.platformFee)}</span></div>
            <div className="flex justify-between font-black text-sm pt-1.5 border-t border-royal-700/10"><span>Total today (USD)</span><span>{formatUsd(checkoutPricing.totalPrice)}</span></div>
            <div className="flex justify-between text-thistle-500"><span>Renews at (before tax)</span><span>{formatUsd(selected.renewalTotalPrice)}/yr</span></div>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase text-thistle-500 mb-2">Registrant contact (required by the registrar)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input value={contact.firstName} onChange={(e) => setC('firstName', e.target.value)} placeholder="First name *" aria-label="First name" className={inputClass} required />
              <input value={contact.lastName} onChange={(e) => setC('lastName', e.target.value)} placeholder="Last name *" aria-label="Last name" className={inputClass} required />
              <input type="email" value={contact.email} onChange={(e) => setC('email', e.target.value)} placeholder="Registrant email *" aria-label="Registrant email" className={inputClass} required />
              <input value={contact.phone} onChange={(e) => setC('phone', e.target.value)} placeholder="Phone (+15551234567) *" aria-label="Phone" className={inputClass} required />
              <div className="sm:col-span-2"><input value={contact.address1} onChange={(e) => setC('address1', e.target.value)} placeholder="Street address *" aria-label="Street address" className={inputClass} required /></div>
              <input value={contact.address2} onChange={(e) => setC('address2', e.target.value)} placeholder="Address line 2" aria-label="Address line 2" className={inputClass} />
              <input value={contact.companyName} onChange={(e) => setC('companyName', e.target.value)} placeholder="Company (optional)" aria-label="Company" className={inputClass} />
              <input value={contact.city} onChange={(e) => setC('city', e.target.value)} placeholder="City *" aria-label="City" className={inputClass} required />
              <input value={contact.state} onChange={(e) => setC('state', e.target.value)} placeholder="State/Region *" aria-label="State" className={inputClass} required />
              <input value={contact.zip} onChange={(e) => setC('zip', e.target.value)} placeholder="Postal code *" aria-label="Postal code" className={inputClass} required />
              <input value={contact.country} onChange={(e) => setC('country', e.target.value)} placeholder="Country (ISO 2-letter) *" aria-label="Country" className={inputClass} maxLength={2} required />
            </div>
          </div>
          <p className="text-[11px] text-thistle-500">
            If the registrant email is not your Vercel account/team owner email, confirm the verification email within 15 days or the domain will be paused (clientHold). Some TLDs require extra contact fields; Vercel will return the exact requirement if needed.
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-royal-700/10">
            <button type="button" onClick={() => setStep('search')} className="px-4 py-2 text-thistle-500 font-bold">Back</button>
            <button type="submit" disabled={submitting || !contactValid} className="px-5 py-2 btn-royal rounded-xl font-bold disabled:opacity-50">
              {submitting ? 'Placing order…' : `Buy ${selected.domain} for ${formatUsd(checkoutPricing.totalPrice)}`}
            </button>
          </div>
        </form>
      )}

      {step === 'tracking' && order && (
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl border border-royal-700/10 bg-thistle-50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-black text-sm">{order.domainName}</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white border border-royal-700/10">{order.status}</span>
            </div>
            <p className="text-thistle-500">Order {order.vercelOrderId || order.id} · {order.years} year(s) · {order.autoRenew ? 'auto-renew on' : 'auto-renew off'}</p>
            {order.status === 'ORDERED' && <p className="text-royal-800">Vercel is processing the registration. We check automatically every few seconds; you can also close this window and check back under Recent orders.</p>}
            {order.errorMessage && <p role="alert" className="text-rose-700">{order.errorMessage}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => checkOrder(order.id)} className="px-4 py-2 border border-royal-700/15 rounded-xl font-bold">Refresh status</button>
            <button type="button" onClick={() => { setStep('search'); registrarAPI.orders().then((res) => setOrders(res.data?.orders || [])).catch(() => {}); }} className="px-4 py-2 text-thistle-500 font-bold">Back to search</button>
          </div>
        </div>
      )}

      {step === 'setup' && (
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            <p className="font-bold text-sm">Domain registered — mail is not set up yet</p>
            <p className="mt-1">Buying a domain only gives you ownership. To send or receive email from <span className="font-mono font-bold">{order?.domainName || selected?.domain}</span>, finish the setup steps below. Until then use the MIDAS managed sender for transactional alerts.</p>
          </div>
          <ul className="space-y-2">
            {setupSteps.map((s) => (
              <li key={s.label} className="flex items-start gap-2 p-3 rounded-xl border border-royal-700/10 bg-white">
                <span className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${s.done ? 'bg-emerald-100 text-emerald-700' : 'bg-thistle-100 text-thistle-500'}`}>
                  {s.done ? '✓' : '•'}
                </span>
                <div className="flex-1">
                  <p className={`font-bold ${s.done ? 'text-emerald-800' : 'text-royal-950'}`}>{s.label}</p>
                  <p className="text-thistle-500">{s.detail}</p>
                </div>
                {s.label === 'Email provider connected' && !s.done && (
                  <button type="button" onClick={() => onOpenConnectProvider(order?.domainName || selected?.domain || '')} className="px-3 py-1.5 btn-royal rounded-lg font-bold">Connect provider</button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-royal-700/10">
            <button type="button" onClick={() => refreshSetupDomain(order?.domainName || selected?.domain || '')} className="px-4 py-2 border border-royal-700/15 rounded-xl font-bold">Refresh setup status</button>
            <button type="button" onClick={onOpenMailboxWizard} className="px-4 py-2 border border-royal-700/15 rounded-xl font-bold">Connect mailbox</button>
            <button type="button" onClick={onClose} className="px-5 py-2 btn-royal rounded-xl font-bold">Done</button>
          </div>
        </div>
      )}
    </Sheet>
  );
};
