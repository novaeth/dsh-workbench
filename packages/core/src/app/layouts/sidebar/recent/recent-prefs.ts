import {
  STORAGE_KEY_RECENT_COLLAPSED,
  STORAGE_KEY_RECENT_LIMIT,
  readText,
  writeText,
} from '@dsh-workbench/shared';

export const RECENT_LIMIT_DEFAULT = 3;
export const RECENT_LIMIT_MIN = 1;
export const RECENT_LIMIT_MAX = 20;

export interface RecentPrefs {
  readonly limit: number;
  readonly collapsed: boolean;
}

export interface RecentPrefsPersistence {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
}

export function recentLimitOf(text: string | null): number {
  if (text === null) return RECENT_LIMIT_DEFAULT;
  const value = Number(text.trim());
  if (!Number.isInteger(value) || value < RECENT_LIMIT_MIN || value > RECENT_LIMIT_MAX) {
    return RECENT_LIMIT_DEFAULT;
  }
  return value;
}

export function clampRecentLimit(value: number): number {
  if (!Number.isFinite(value)) return RECENT_LIMIT_DEFAULT;
  return Math.min(RECENT_LIMIT_MAX, Math.max(RECENT_LIMIT_MIN, Math.round(value)));
}

export interface RecentPrefsStore {
  getSnapshot(): RecentPrefs;
  subscribe(listener: () => void): () => void;
  setLimit(value: number): void;
  setCollapsed(value: boolean): void;
}

export function createRecentPrefsStore(
  persistence: RecentPrefsPersistence = { read: readText, write: writeText },
): RecentPrefsStore {
  let limit = recentLimitOf(persistence.read(STORAGE_KEY_RECENT_LIMIT));
  let collapsed = persistence.read(STORAGE_KEY_RECENT_COLLAPSED) === '1';
  let snapshot: RecentPrefs = { limit, collapsed };
  const listeners = new Set<() => void>();
  const emit = (): void => {
    snapshot = { limit, collapsed };
    for (const listener of listeners) listener();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setLimit(value) {
      const next = clampRecentLimit(value);
      if (next === limit) return;
      limit = next;
      persistence.write(STORAGE_KEY_RECENT_LIMIT, String(next));
      emit();
    },
    setCollapsed(value) {
      if (value === collapsed) return;
      collapsed = value;
      persistence.write(STORAGE_KEY_RECENT_COLLAPSED, value ? '1' : null);
      emit();
    },
  };
}

export const recentPrefsStore = createRecentPrefsStore();
