import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminAPI, getErrorMessage } from '../services/api';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useToast } from '../context/ToastContext';
import { Icons } from '../lib/icons';

export const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [checkingAccess, setCheckingAccess] = useState(true);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [isDbAdmin, setIsDbAdmin] = useState(false);
  const [isBootstrapMode, setIsBootstrapMode] = useState(false);
  const [passphraseConfigured, setPassphraseConfigured] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string>('');

  const [passphraseInput, setPassphraseInput] = useState('');
  const [verifyingPassphrase, setVerifyingPassphrase] = useState(false);
  const [sessionRemainingMinutes, setSessionRemainingMinutes] = useState(60);

  const [servicesHealth, setServicesHealth] = useState<any>(null);
  const [probingServices, setProbingServices] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logLevel, setLogLevel] = useState('');
  const [logQuery, setLogQuery] = useState('');

  const [neonSourceUrl, setNeonSourceUrl] = useState('');
  const [migratingNeon, setMigratingNeon] = useState(false);
  const [migrationProgressText, setMigrationProgressText] = useState('');
  const [migrationReport, setMigrationReport] = useState<any | null>(null);

  const [actionTargetDomain, setActionTargetDomain] = useState<{ id: string; name: string; type: 'pause' | 'unpause' } | null>(null);
  const [actionConfirmPassphrase, setActionConfirmPassphrase] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [funnel, setFunnel] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [domains, setDomains] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastActivityRef = useRef<number>(Date.now());
  const inactivityTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasInitializedRef = useRef(false);

  const lockSession = useCallback(() => {
    sessionStorage.removeItem('midas_operator_token');
    sessionStorage.removeItem('midas_operator_expires_at');
    if (!isDbAdmin && !isBootstrapMode) {
      setIsUnlocked(false);
      navigate('/', { replace: true });
    }
    window.dispatchEvent(new Event('operator_auth_changed'));
  }, [isDbAdmin, isBootstrapMode, navigate]);

  const recordActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  const fetchServicesHealth = async () => {
    setProbingServices(true);
    try {
      const res = await adminAPI.getServicesHealth();
      setServicesHealth(res.data);
    } catch {} finally {
      setProbingServices(false);
    }
  };

  const fetchLogs = useCallback(async (opts?: { level?: string; q?: string }) => {
    setLogsLoading(true);
    try {
      const res = await adminAPI.getLogs({
        level: (opts?.level ?? logLevel) || undefined,
        q: (opts?.q ?? logQuery).trim() || undefined,
        limit: 100,
      });
      setLogs(Array.isArray(res.data?.logs) ? res.data.logs : []);
      setLogsTotal(Number(res.data?.total) || 0);
    } catch {
      // Keep the last list on transient failures.
    } finally {
      setLogsLoading(false);
    }
  }, [logLevel, logQuery]);

  const downloadLogs = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `midas-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, usersRes, domainsRes, funnelRes] = await Promise.all([
        adminAPI.getStats(),
        adminAPI.listUsers(),
        adminAPI.listDomains(),
        adminAPI.getFunnel(30),
      ]);
      setStats(statsRes.data);
      setFunnel(funnelRes.data && Array.isArray(funnelRes.data.steps) ? funnelRes.data : null);
      setUsers(usersRes.data || []);
      setDomains(domainsRes.data || []);
      await fetchServicesHealth();
      void fetchLogs();
    } catch (err: any) {
      const msg = getErrorMessage(err, 'Failed to load operator metrics');
      setError(msg);
      if (err.response?.status === 403) {
        navigate('/', { replace: true });
      }
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  const verifyAccessAndLoad = useCallback(async () => {
    try {
      const res = await adminAPI.getAccessStatus();
      const d = res.data || {};
      setIsDbAdmin(Boolean(d.isAdmin));
      setIsBootstrapMode(Boolean(d.isBootstrapMode));
      setPassphraseConfigured(Boolean(d.passphraseConfigured));
      setCurrentUserId(d.currentUserId || '');

      const token = sessionStorage.getItem('midas_operator_token');
      const expiresAt = Number(sessionStorage.getItem('midas_operator_expires_at') || 0);
      const hasValidToken = Boolean(token && expiresAt > Date.now());

      if (d.hasAccess || hasValidToken) {
        setIsUnlocked(true);
        setCheckingAccess(false);
        await fetchAll();
        return;
      }

      if (!d.passphraseConfigured) {
        navigate('/', { replace: true });
        return;
      }

      setIsUnlocked(false);
      setCheckingAccess(false);
    } catch {
      navigate('/', { replace: true });
    }
  }, [navigate, fetchAll]);

  useEffect(() => {
    if (!hasInitializedRef.current) {
      hasInitializedRef.current = true;
      verifyAccessAndLoad();
    }

    window.addEventListener('mousemove', recordActivity);
    window.addEventListener('keydown', recordActivity);
    window.addEventListener('scroll', recordActivity);
    window.addEventListener('click', recordActivity);

    inactivityTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.max(0, 60 - Math.floor(elapsed / (60 * 1000)));
      setSessionRemainingMinutes(remaining);

      if (elapsed > 60 * 60 * 1000 && !isDbAdmin && !isBootstrapMode) {
        lockSession();
      }
    }, 30000);

    return () => {
      window.removeEventListener('mousemove', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('scroll', recordActivity);
      window.removeEventListener('click', recordActivity);
      if (inactivityTimerRef.current) clearInterval(inactivityTimerRef.current);
    };
  }, [verifyAccessAndLoad, lockSession, recordActivity, isDbAdmin, isBootstrapMode]);

  const handleToggleAdmin = async (userId: string, makeAdmin: boolean) => {
    setTogglingUserId(userId);
    try {
      await adminAPI.toggleUserAdmin(userId, makeAdmin);
      toast.success(
        makeAdmin ? 'Platform Superadmin privileges granted' : 'Superadmin privileges revoked',
        'Admin Role Updated'
      );
      window.dispatchEvent(new Event('operator_auth_changed'));
      await verifyAccessAndLoad();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Could not update admin privileges'), 'Admin Guard');
    } finally {
      setTogglingUserId(null);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphraseInput.trim()) return;

    setVerifyingPassphrase(true);
    try {
      const res = await adminAPI.unlock(passphraseInput.trim());
      sessionStorage.setItem('midas_operator_token', res.data.token);
      sessionStorage.setItem('midas_operator_expires_at', String(res.data.expiresAt));
      lastActivityRef.current = Date.now();
      setIsUnlocked(true);
      setPassphraseInput('');
      window.dispatchEvent(new Event('operator_auth_changed'));
      toast.success('Operator clearance authorized for 60 minutes', 'Session Active');
      await fetchAll();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Passphrase rejected.'), 'Access Denied');
    } finally {
      setVerifyingPassphrase(false);
    }
  };

  const handleRunNeonMigration = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSource = neonSourceUrl.trim();
    if (!cleanSource) return;

    setMigratingNeon(true);
    setMigrationReport(null);
    setMigrationProgressText('Fetching table list...');

    try {
      const tablesRes = await adminAPI.getMigrationTables();
      const allTables: string[] = tablesRes.data?.tables || [];
      const BATCH_SIZE = 4;

      let totalDurationMs = 0;
      let totalSourceRows = 0;
      let totalInsertedRows = 0;
      const allTableResults: any[] = [];

      const totalBatches = Math.max(1, Math.ceil(allTables.length / BATCH_SIZE));
      for (let i = 0; i < allTables.length; i += BATCH_SIZE) {
        const batchIdx = Math.floor(i / BATCH_SIZE) + 1;
        const batchTables = allTables.slice(i, i + BATCH_SIZE);
        setMigrationProgressText(`Migrating batch ${batchIdx}/${totalBatches} (${batchTables.join(', ')})...`);

        const res = await adminAPI.migrateFromNeon(cleanSource, batchTables);
        totalDurationMs += res.data.durationMs || 0;
        totalSourceRows += res.data.totalSourceRows || 0;
        totalInsertedRows += res.data.totalInsertedRows || 0;
        allTableResults.push(...(res.data.tables || []));
      }

      setMigrationReport({
        success: true,
        durationMs: totalDurationMs,
        totalSourceRows,
        totalInsertedRows,
        tables: allTableResults,
      });
      setNeonSourceUrl('');
      setMigrationProgressText('');
      toast.success(
        `Transferred ${totalInsertedRows} rows in ${totalDurationMs}ms across ${totalBatches} safe batches`,
        'Database Migration Complete'
      );
      await fetchAll();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Database migration failed'), 'Migration Error');
      setMigrationProgressText('');
    } finally {
      setMigratingNeon(false);
    }
  };

  const handleClearLock = async (lockName: string) => {
    try {
      await adminAPI.clearLock(lockName);
      toast.success(`Cleared lock for "${lockName}"`, 'Lock Released');
      await fetchServicesHealth();
    } catch {
      toast.error('Could not clear cron lock', 'Error');
    }
  };

  const handleExecuteProtectedAction = async () => {
    if (!actionTargetDomain) return;
    const needsPassphrase = !isDbAdmin && !isBootstrapMode;
    if (needsPassphrase && !actionConfirmPassphrase.trim()) return;

    setSubmittingAction(true);
    try {
      const pass = needsPassphrase ? actionConfirmPassphrase.trim() : undefined;
      if (actionTargetDomain.type === 'pause') {
        await adminAPI.pauseDomain(actionTargetDomain.id, pass);
        toast.warning(`Circuit breaker armed: ${actionTargetDomain.name} paused`, 'Action Executed');
      } else {
        await adminAPI.unpauseDomain(actionTargetDomain.id, pass);
        toast.success(`Domain ${actionTargetDomain.name} reactivated`, 'Circuit Cleared');
      }
      setActionTargetDomain(null);
      setActionConfirmPassphrase('');
      await fetchAll();
    } catch (err: any) {
      toast.error(getErrorMessage(err, 'Action authorization failed'), 'Unauthorized');
    } finally {
      setSubmittingAction(false);
    }
  };

  if (checkingAccess) {
    return <div className="py-24 text-center text-xs text-thistle-500">Verifying platform clearance...</div>;
  }

  if (!isUnlocked && passphraseConfigured) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center p-4 bg-thistle-canvas">
        <div className="w-full max-w-md card-midas rounded-3xl p-8 shadow-xl space-y-6 animate-in zoom-in-95 duration-150">
          <div className="w-12 h-12 rounded-2xl bg-royal-700 text-gold-300 border border-royal-700/12 flex items-center justify-center mx-auto shadow-md">
            <Icons.Lock className="text-xl" />
          </div>

          <div className="text-center space-y-1">
            <h2 className="text-xl font-black text-royal-950 tracking-tight">Operator Clearance Required</h2>
            <p className="text-xs text-thistle-500">
              Sign in with an <code className="font-mono font-bold">isAdmin</code> account or provide your configured operator passphrase.
            </p>
          </div>

          <form onSubmit={handleUnlock} className="space-y-4">
            <div>
              <label className="block text-[10px] font-bold text-thistle-500 uppercase tracking-wider mb-1">
                Operator Passphrase
              </label>
              <input
                type="password"
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
                placeholder="••••••••••••••••"
                required
                className="w-full px-4 py-2.5 bg-thistle-50 border border-royal-700/10 rounded-xl text-sm font-mono text-royal-950 focus:outline-none focus:border-gold-500"
                autoFocus
              />
            </div>

            <button
              type="submit"
              disabled={verifyingPassphrase}
              className="w-full py-2.5 btn-royal text-xs font-bold rounded-xl"
            >
              {verifyingPassphrase ? 'Verifying Clearance...' : 'Authenticate Operator'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      {isBootstrapMode && !isDbAdmin && (
        <div className="p-5 rounded-2xl bg-amber-50 border-2 border-gold-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-royal-700 text-gold-300 flex items-center justify-center shrink-0">
              <Icons.Admin />
            </div>
            <div>
              <p className="text-sm font-black text-royal-950">Bootstrap Mode Active — No Platform Admin Assigned Yet</p>
              <p className="text-xs text-royal-950/75 mt-0.5">
                Any user can currently view this page so you don&apos;t get locked out. Promote your test account below to immediately lock down <code className="font-mono">/admin</code>.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={togglingUserId === currentUserId}
            onClick={() => handleToggleAdmin(currentUserId, true)}
            className="px-5 py-2.5 btn-royal rounded-xl text-xs font-bold whitespace-nowrap"
          >
            {togglingUserId === currentUserId ? 'Promoting...' : 'Claim First Platform Admin'}
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-royal-700/10">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-royal-950 tracking-tight">Platform Deliverability Command</h1>
          <p className="text-xs text-thistle-500 mt-1">Cross-tenant operator visibility, role management, infrastructure telemetry, and circuit breakers.</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{isDbAdmin ? 'Superadmin Session' : isBootstrapMode ? 'Bootstrap Access' : `Operator (${sessionRemainingMinutes}m)`}</span>
          </div>
          {!isDbAdmin && !isBootstrapMode && (
            <button
              onClick={lockSession}
              className="px-3 py-1.5 border border-royal-700/10 bg-white text-royal-800 hover:bg-thistle-100 text-xs font-bold rounded-xl transition-colors"
            >
              Lock Dashboard
            </button>
          )}
        </div>
      </div>

      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <div className="flex items-center gap-2">
            <Icons.Bolt className="text-gold-600" />
            <h2 className="text-base font-black text-royal-950 tracking-tight">Resumable Neon &rarr; Supabase Data Migration</h2>
          </div>
          <p className="text-xs text-thistle-500 mt-0.5">
            Transfers tables in safe 4-table batches (<code className="font-mono">ON CONFLICT DO NOTHING</code>) so Vercel timeouts never abort mid-migration.
          </p>
        </div>

        <form onSubmit={handleRunNeonMigration} className="flex flex-col sm:flex-row gap-3">
          <input
            type="password"
            value={neonSourceUrl}
            onChange={(e) => setNeonSourceUrl(e.target.value)}
            placeholder="postgresql://neondb_owner:...@ep-...neon.tech/neondb?sslmode=require"
            required
            className="flex-1 px-4 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono text-royal-950 focus:outline-none focus:border-gold-500"
          />
          <button
            type="submit"
            disabled={migratingNeon || !neonSourceUrl.trim()}
            className="px-5 py-2 btn-royal rounded-xl text-xs font-bold whitespace-nowrap"
          >
            {migratingNeon ? 'Transferring Batches...' : 'Migrate Data from Neon'}
          </button>
        </form>

        {migrationProgressText && (
          <p className="text-xs font-mono font-bold text-royal-700 animate-pulse">{migrationProgressText}</p>
        )}

        {migrationReport && (
          <div className="p-4 bg-thistle-50 border border-royal-700/10 rounded-xl space-y-2 text-xs">
            <div className="flex justify-between font-bold text-royal-950">
              <span>Transfer Summary ({migrationReport.durationMs}ms)</span>
              <span className="text-emerald-700 font-mono">
                {migrationReport.totalInsertedRows} / {migrationReport.totalSourceRows} rows inserted
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
              {(migrationReport.tables || []).filter((t: any) => t.status === 'MIGRATED').map((t: any) => (
                <div key={t.table} className="p-2 bg-white border border-royal-700/10 rounded-lg flex justify-between">
                  <span className="font-bold truncate">{t.table}</span>
                  <span className="text-emerald-700">{t.insertedRows}/{t.sourceRows}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {loading && <div className="py-20 text-center text-xs text-thistle-500">Loading operator metrics...</div>}
      {error && <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-700">{error}</div>}

      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-royal-700/10">
          <div>
            <h2 className="text-base font-black text-royal-950 tracking-tight">Core Infrastructure Telemetry</h2>
            <p className="text-xs text-thistle-500 mt-0.5">Live operational status across database compute, AI provider endpoints, and worker locks.</p>
          </div>
          <button
            onClick={fetchServicesHealth}
            disabled={probingServices}
            className="px-3.5 py-1.5 btn-royal rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Icons.Bolt className="text-gold-300" />
            <span>{probingServices ? 'Probing Services...' : 'Probe All Services'}</span>
          </button>
        </div>

        {servicesHealth && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 text-xs">
            <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-thistle-500">Database Engine</span>
                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                  servicesHealth.database?.status === 'HEALTHY' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                }`}>
                  {servicesHealth.database?.status || 'UNKNOWN'}
                </span>
              </div>
              <p className="font-bold text-royal-950">Pooled PostgreSQL</p>
              <p className="text-[11px] text-thistle-500">
                Ping Latency: <strong className="text-royal-950 font-mono">{servicesHealth.database?.latencyMs ?? '—'} ms</strong>
              </p>
            </div>

            <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-thistle-500">AI Synthesis Engine</span>
                <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                  servicesHealth.aiEngine?.status === 'HEALTHY' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                }`}>
                  {servicesHealth.aiEngine?.status || 'DEGRADED'}
                </span>
              </div>
              <p className="font-bold text-royal-950">
                Provider: <span className="uppercase text-royal-700 font-mono">{servicesHealth.aiEngine?.configuredProvider || 'mock'}</span>
              </p>
              <p className="text-[11px] text-thistle-500">
                {servicesHealth.aiEngine?.latencyMs
                  ? `Response Latency: ${servicesHealth.aiEngine.latencyMs} ms`
                  : servicesHealth.aiEngine?.errorDetail
                  ? `Rejection: ${servicesHealth.aiEngine.errorDetail.substring(0, 45)}...`
                  : 'Operating on built-in Mock provider'}
              </p>
            </div>

            <div className="p-4 bg-thistle-50/70 border border-royal-700/10 rounded-xl space-y-2">
              <span className="text-[10px] font-bold uppercase text-thistle-500">Worker CronLocks</span>
              <div className="space-y-1">
                {(servicesHealth.cronLocks || []).map((lock: any) => {
                  const isLocked = Boolean(lock.lockedAt);
                  return (
                    <div key={lock.name} className="flex items-center justify-between text-[11px]">
                      <span className="font-mono font-bold text-royal-950">{lock.name}</span>
                      <div className="flex items-center gap-1.5">
                        <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                          isLocked ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {isLocked ? 'LOCKED' : 'FREE'}
                        </span>
                        {isLocked && (
                          <button
                            onClick={() => handleClearLock(lock.name)}
                            className="text-[9px] text-rose-600 font-bold hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            ['Users', stats.userCount],
            ['Sequences', stats.campaignCount],
            ['Total Leads', stats.leadCount],
            ['Domains', stats.domainCount],
            ['Sent Today', stats.sentToday],
            ['In Queue', stats.pendingCount],
          ].map(([label, value]) => (
            <div key={label as string} className="p-4 card-midas rounded-2xl text-center">
              <p className="text-2xl font-black text-royal-950">{value as number}</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-thistle-500 mt-1">{label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-royal-700/10">
          <div>
            <h2 className="text-base font-black text-royal-950 tracking-tight">System error logs</h2>
            <p className="text-xs text-thistle-500 mt-0.5">
              Server errors and incidents recorded for the last 30 days, with request IDs. Share the downloaded JSON to debug a failure.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Log level"
              value={logLevel}
              onChange={(e) => setLogLevel(e.target.value)}
              className="px-2.5 py-1.5 bg-white border border-royal-700/10 rounded-lg font-bold text-royal-950"
            >
              <option value="">All levels</option>
              <option value="error">Errors</option>
              <option value="warn">Warnings</option>
              <option value="info">Info</option>
            </select>
            <input
              type="search"
              aria-label="Search logs"
              value={logQuery}
              onChange={(e) => setLogQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') fetchLogs(); }}
              placeholder="Request ID, path or message"
              className="px-2.5 py-1.5 bg-white border border-royal-700/10 rounded-lg text-royal-950 w-48 sm:w-56"
            />
            <button
              type="button"
              onClick={() => fetchLogs()}
              disabled={logsLoading}
              className="px-3 py-1.5 btn-royal rounded-lg font-bold"
            >
              {logsLoading ? 'Loading...' : 'Search'}
            </button>
            <button
              type="button"
              onClick={downloadLogs}
              disabled={logs.length === 0}
              className="px-3 py-1.5 bg-white border border-royal-700/12 rounded-lg font-bold text-royal-950 disabled:opacity-50"
            >
              Download JSON
            </button>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-thistle-500">
            {logsLoading ? 'Loading logs...' : 'No errors recorded. Nice and quiet.'}
          </p>
        ) : (
          <>
            <p className="text-[11px] text-thistle-500">Showing {logs.length} of {logsTotal} entr{logsTotal === 1 ? 'y' : 'ies'}.</p>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
                <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10">
                  <tr>
                    <th className="py-2.5 px-3">When</th>
                    <th className="py-2.5 px-3">Level</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Request</th>
                    <th className="py-2.5 px-3">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-royal-700/10 text-royal-950">
                  {logs.map((entry) => (
                    <tr key={entry.id} className="align-top hover:bg-thistle-50/80">
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap text-thistle-500">
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          entry.level === 'error' ? 'bg-rose-50 text-rose-700' : entry.level === 'warn' ? 'bg-amber-50 text-amber-800' : 'bg-thistle-100 text-royal-800'
                        }`}>
                          {entry.level}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">{entry.source}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {entry.method ? `${entry.method} ` : ''}{entry.path || '—'}
                        {entry.statusCode ? ` · ${entry.statusCode}` : ''}
                        {entry.requestId ? (
                          <span className="block text-thistle-500">{entry.requestId}</span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3">
                        <p className="break-words">{entry.message}</p>
                        {entry.context && (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[11px] font-bold text-royal-700">Details</summary>
                            <pre className="mt-1 p-2 rounded-lg bg-thistle-50 border border-royal-700/10 text-[10px] overflow-x-auto whitespace-pre-wrap break-words">
                              {JSON.stringify(entry.context, null, 2)}
                            </pre>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {funnel && (
        <div className="card-midas rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-royal-700/10">
            <div>
              <h2 className="text-base font-black text-royal-950 tracking-tight">Activation funnel — last {funnel.days} days</h2>
              <p className="text-xs text-thistle-500 mt-0.5">
                Real accounts that reached each milestone. Signup base: {funnel.signupUsers || funnel.newUsers || 0} new account{(funnel.signupUsers || funnel.newUsers) === 1 ? '' : 's'}.
              </p>
            </div>
            <div className="text-left sm:text-right">
              <p className="text-2xl font-black text-royal-950">{funnel.activationRate}%</p>
              <p className="text-[10px] font-bold uppercase tracking-wider text-thistle-500">Sent their first email</p>
            </div>
          </div>
          <ol className="space-y-2.5">
            {(funnel.steps || []).map((step: any) => (
              <li key={step.event} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-royal-950">{step.label}</span>
                    <span className="text-thistle-500 ml-2 hidden sm:inline">{step.description}</span>
                  </div>
                  <div className="font-mono font-bold text-royal-950">
                    {step.users} <span className="text-thistle-500 font-sans font-semibold">({step.percentOfSignups}% of signups)</span>
                  </div>
                </div>
                <div className="w-full h-2.5 bg-thistle-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-royal-700 rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(0, Math.min(100, Number(step.percentOfSignups) || 0))}%` }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <h2 className="text-base font-black text-royal-950 tracking-tight">Cross-Tenant Sending Domains</h2>
          <p className="text-xs text-thistle-500 mt-0.5">Automated circuit breakers trigger auto-pause at &gt;5% bounce rate or &gt;0.3% complaint rate.</p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10">
              <tr>
                <th className="py-3 px-4">Domain</th>
                <th className="py-3 px-4">Owner</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Bounce</th>
                <th className="py-3 px-4">Complaint</th>
                <th className="py-3 px-4">Mailboxes</th>
                <th className="py-3 px-4 text-right">Circuit Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
              {domains.map((d) => (
                <tr key={d.id} className="hover:bg-thistle-50/80">
                  <td className="py-3 px-4 font-mono font-bold text-royal-950">{d.domainName}</td>
                  <td className="py-3 px-4 text-thistle-500">{d.user?.email}</td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                      d.status === 'active'
                        ? 'bg-emerald-50 text-emerald-700'
                        : d.status === 'paused_health_risk'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}>
                      {d.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono">{((d.bounceRate || 0) * 100).toFixed(1)}%</td>
                  <td className="py-3 px-4 font-mono">{((d.complaintRate || 0) * 100).toFixed(2)}%</td>
                  <td className="py-3 px-4 font-bold">{d.senders?.length || 0} Senders</td>
                  <td className="py-3 px-4 text-right">
                    {d.status === 'paused_health_risk' ? (
                      <button
                        onClick={() => setActionTargetDomain({ id: d.id, name: d.domainName, type: 'unpause' })}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs"
                      >
                        Reset &amp; Clear
                      </button>
                    ) : (
                      <button
                        onClick={() => setActionTargetDomain({ id: d.id, name: d.domainName, type: 'pause' })}
                        className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs"
                      >
                        Trip Breaker (Pause)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card-midas rounded-2xl p-6 space-y-4">
        <div className="pb-3 border-b border-royal-700/10">
          <h2 className="text-base font-black text-royal-950 tracking-tight">Active Workspaces &amp; Admin Privileges</h2>
          <p className="text-xs text-thistle-500 mt-0.5">Grant or revoke Superadmin status. The last remaining platform administrator cannot be removed.</p>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-royal-700/10 text-left text-xs">
            <thead className="bg-thistle-100/75 text-royal-800 font-bold uppercase tracking-wider border-b border-royal-700/10">
              <tr>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Sequences</th>
                <th className="py-3 px-4">Leads</th>
                <th className="py-3 px-4">Domains</th>
                <th className="py-3 px-4 text-right">Admin Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-royal-700/10 font-medium text-royal-950">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-thistle-50/80">
                  <td className="py-3 px-4 font-bold text-royal-950">
                    {u.email}
                    {u.id === currentUserId && (
                      <span className="ml-2 text-[10px] text-royal-600 font-mono">(You)</span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {u.isAdmin ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-royal-700 text-gold-300 border border-royal-700/12">
                        SUPERADMIN
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-thistle-100 text-royal-800">
                        MEMBER
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px]">
                    {u.isAdmin ? 'UNLIMITED' : (u.subscription?.plan || 'SCOUT')}
                  </td>
                  <td className="py-3 px-4">{u._count?.campaigns || 0}</td>
                  <td className="py-3 px-4">{u._count?.leads || 0}</td>
                  <td className="py-3 px-4">{u._count?.domains || 0}</td>
                  <td className="py-3 px-4 text-right">
                    {u.isAdmin ? (
                      <button
                        type="button"
                        disabled={togglingUserId === u.id}
                        onClick={() => handleToggleAdmin(u.id, false)}
                        className="px-3 py-1 bg-white border border-rose-300 text-rose-600 hover:bg-rose-50 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-50"
                      >
                        {togglingUserId === u.id ? 'Updating...' : 'Revoke Admin'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={togglingUserId === u.id}
                        onClick={() => handleToggleAdmin(u.id, true)}
                        className="px-3 py-1 btn-royal rounded-lg text-[11px] font-bold disabled:opacity-50"
                      >
                        {togglingUserId === u.id ? 'Updating...' : 'Set as Admin'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {isDbAdmin || isBootstrapMode ? (
        <ConfirmDialog
          isOpen={Boolean(actionTargetDomain)}
          onClose={() => setActionTargetDomain(null)}
          onConfirm={handleExecuteProtectedAction}
          title={`Confirm Domain ${actionTargetDomain?.type === 'pause' ? 'Pause' : 'Reactivation'}`}
          description={`Are you sure you want to ${actionTargetDomain?.type} all sending from domain ${actionTargetDomain?.name}?`}
          confirmLabel={actionTargetDomain?.type === 'pause' ? 'Trip Breaker (Pause)' : 'Reset & Unpause'}
          danger={actionTargetDomain?.type === 'pause'}
          loading={submittingAction}
        />
      ) : (
        actionTargetDomain && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-royal-950/65 backdrop-blur-sm" onClick={() => setActionTargetDomain(null)} />
            <div className="relative w-full max-w-md bg-white border border-royal-700/12 rounded-3xl p-6 shadow-2xl space-y-4 z-10 animate-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-800 border border-royal-700/12 flex items-center justify-center flex-shrink-0">
                  <Icons.Warning />
                </div>
                <div>
                  <h3 className="text-base font-bold text-royal-950">Confirm High-Impact Action</h3>
                  <p className="text-xs text-thistle-500">Action Protection is armed for cross-tenant modifications.</p>
                </div>
              </div>

              <p className="text-xs text-royal-950/80 bg-thistle-50 p-3 rounded-xl border border-royal-700/10">
                You are about to <strong className="text-royal-950 uppercase font-black">{actionTargetDomain.type}</strong> all sending from domain <span className="font-mono font-bold text-royal-700">{actionTargetDomain.name}</span>.
              </p>

              <div>
                <label className="block text-[10px] font-bold text-thistle-500 uppercase tracking-wider mb-1">
                  Re-enter Operator Passphrase
                </label>
                <input
                  type="password"
                  value={actionConfirmPassphrase}
                  onChange={(e) => setActionConfirmPassphrase(e.target.value)}
                  placeholder="••••••••••••••••"
                  className="w-full px-3 py-2 bg-thistle-50 border border-royal-700/10 rounded-xl text-xs font-mono focus:outline-none focus:border-gold-500"
                  autoFocus
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-royal-700/10">
                <button
                  type="button"
                  onClick={() => setActionTargetDomain(null)}
                  className="px-3.5 py-1.5 text-xs text-thistle-500 font-bold hover:text-royal-950"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteProtectedAction}
                  disabled={submittingAction || !actionConfirmPassphrase.trim()}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 shadow-xs"
                >
                  {submittingAction ? 'Verifying...' : 'Authorize Action'}
                </button>
              </div>
            </div>
          </div>
        )
      )}
    </div>
  );
};