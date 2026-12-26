const REPO_FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function normalizeRepoFullName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 200 || !REPO_FULL_NAME.test(trimmed)) return null;
  if (trimmed.split('/').some((part) => part === '.' || part === '..')) return null;
  return trimmed;
}
