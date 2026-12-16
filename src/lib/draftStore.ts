// Remembers half-written emails in this browser so leaving a screen never loses work.
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const safeStore = (): Store | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };

export function saveDraft<T extends object>(key: string, value: T, store: Store | null = safeStore()): void {
  if (!store) return;
  try { store.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() })); } catch { /* storage full or blocked */ }
}

export function loadDraft<T extends object>(key: string, store: Store | null = safeStore()): (T & { savedAt: number }) | null {
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T & { savedAt: number }) : null;
  } catch { return null; }
}

export function clearDraft(key: string, store: Store | null = safeStore()): void {
  try { store?.removeItem(key); } catch { /* ignore */ }
}

/** True when a draft has anything worth keeping. */
export function hasContent(fields: Array<string | undefined | null>): boolean {
  return fields.some((f) => (f || '').trim().length > 0);
}
