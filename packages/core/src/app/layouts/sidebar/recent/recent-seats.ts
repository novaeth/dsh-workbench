import { STORAGE_KEY_RECENT_SEATS } from '@dsh-workbench/shared';
import {
  EMPTY_RECENT_SEATS,
  syncRecentSeats,
  type RecentActivity,
  type RecentSeatState,
  type RecentSeatsInput,
} from '@/modules/sessions';
import { createLocalSnapshotStore, type LocalSnapshotPersistence } from '../local-snapshot-store';

export interface RecentSeatsStore {
  getSnapshot(): RecentSeatState;
  subscribe(listener: () => void): () => void;
  sync(input: RecentSeatsInput): void;
}

function activityOf(value: unknown): RecentActivity | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const { pending, unread, running } = record;
  if (typeof pending !== 'boolean' || typeof unread !== 'boolean' || typeof running !== 'boolean') {
    return undefined;
  }
  return { pending, unread, running };
}

export function parseRecentSeatState(text: string | null): RecentSeatState {
  if (text === null || text.trim() === '') return EMPTY_RECENT_SEATS;
  let decoded: unknown;
  try {
    decoded = JSON.parse(text) as unknown;
  } catch (error) {
    console.warn('[dsh-workbench] 最近分组抢位记录读不出来，按空顺序重建', error);
    return EMPTY_RECENT_SEATS;
  }
  if (typeof decoded !== 'object' || decoded === null) return EMPTY_RECENT_SEATS;
  const record = decoded as { readonly order?: unknown; readonly active?: unknown };
  const order: string[] = [];
  const seen = new Set<string>();
  if (Array.isArray(record.order)) {
    for (const id of record.order) {
      if (typeof id !== 'string' || seen.has(id)) continue;
      seen.add(id);
      order.push(id);
    }
  }
  const active: Record<string, RecentActivity> = {};
  if (typeof record.active === 'object' && record.active !== null && !Array.isArray(record.active)) {
    for (const [id, value] of Object.entries(record.active as Record<string, unknown>)) {
      const flags = activityOf(value);
      if (flags !== undefined) active[id] = flags;
    }
  }
  return { order, active };
}

export function createRecentSeatsStore(
  persistence?: LocalSnapshotPersistence,
): RecentSeatsStore {
  const base = createLocalSnapshotStore(
    STORAGE_KEY_RECENT_SEATS,
    parseRecentSeatState,
    persistence,
  );
  return {
    getSnapshot: base.getSnapshot,
    subscribe: base.subscribe,
    sync(input) {
      base.setSnapshot(syncRecentSeats(base.getSnapshot(), input));
    },
  };
}

export const recentSeatsStore = createRecentSeatsStore();
