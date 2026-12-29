import {
  STORAGE_KEY_RECENT_COLLAPSED,
  STORAGE_KEY_RECENT_LIMIT,
  readText,
  writeText,
} from '@dsh-workbench/shared';
import { createStore } from '@/kernel/client/store-kit';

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
  const store = createStore<RecentPrefs>({
    limit: recentLimitOf(persistence.read(STORAGE_KEY_RECENT_LIMIT)),
    collapsed: persistence.read(STORAGE_KEY_RECENT_COLLAPSED) === '1',
  });
  return {
    getSnapshot: () => store.snapshot(),
    subscribe: store.subscribe,
    setLimit(value) {
      const next = clampRecentLimit(value);
      const snapshot = store.snapshot();
      if (next === snapshot.limit) return;
      persistence.write(STORAGE_KEY_RECENT_LIMIT, String(next));
      store.set({ ...snapshot, limit: next });
    },
    setCollapsed(value) {
      const snapshot = store.snapshot();
      if (value === snapshot.collapsed) return;
      persistence.write(STORAGE_KEY_RECENT_COLLAPSED, value ? '1' : null);
      store.set({ ...snapshot, collapsed: value });
    },
  };
}

export const recentPrefsStore = createRecentPrefsStore();
