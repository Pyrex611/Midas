export const SUPPRESSION_SCOPES = ['all', 'cold_outreach', 'newsletter'] as const;
export type SuppressionScope = (typeof SUPPRESSION_SCOPES)[number];

export function normalizeSuppressionScope(value: unknown): SuppressionScope {
  const clean = String(value ?? '').trim().toLowerCase();
  if (clean === 'cold_outreach' || clean === 'newsletter') return clean;
  return 'all';
}

export function isEmailBlocked(
  email: string,
  blocklist: { pattern: string; scope?: string | null }[],
  scope: SuppressionScope = 'all'
): boolean {
  const cleanEmail = email.trim().toLowerCase();
  const emailDomain = cleanEmail.split('@')[1] || '';
  return blocklist.some((b) => {
    const entryScope = normalizeSuppressionScope(b.scope);
    if (entryScope !== 'all' && entryScope !== scope) return false;
    const cleanPattern = b.pattern.trim().toLowerCase().replace(/^\*@?/, '').replace(/^@/, '');
    if (!cleanPattern) return false;
    return (
      cleanEmail === cleanPattern ||
      emailDomain === cleanPattern ||
      cleanEmail.endsWith('@' + cleanPattern) ||
      cleanEmail.endsWith('.' + cleanPattern)
    );
  });
}
