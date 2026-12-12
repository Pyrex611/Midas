export type HealthCheck = { name: string; run: () => Promise<void> };
export type HealthReport = { status: 'ok' | 'degraded'; checks: Record<string, 'ok' | string>; timestamp: string };

/** Runs every check with a time limit. A failing or slow check marks the platform degraded; it never throws. */
export async function runHealthChecks(checks: HealthCheck[], timeoutMs = 5000): Promise<HealthReport> {
  const results: Record<string, 'ok' | string> = {};
  await Promise.all(checks.map(async (c) => {
    try {
      await Promise.race([c.run(), new Promise((_, rej) => setTimeout(() => rej(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs))]);
      results[c.name] = 'ok';
    } catch (err: any) {
      results[c.name] = String(err?.message || 'failed').slice(0, 160);
    }
  }));
  return { status: Object.values(results).every((v) => v === 'ok') ? 'ok' : 'degraded', checks: results, timestamp: new Date().toISOString() };
}
