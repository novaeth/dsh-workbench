import type { RecentSeatRow } from '@dsh-workbench/shared';
import { compareByRecency } from './session-recency';
import type { RecencyKey } from './session-recency';

export interface RecentActivity {
  readonly pending: boolean;
  readonly unread: boolean;
  readonly running: boolean;
}

export type RecentSeatCandidate = RecencyKey;

export interface RecentSeatState {
  readonly order: readonly string[];
  readonly active: Readonly<Record<string, RecentActivity>>;
}

export interface RecentSeatsInput {
  readonly candidates: readonly RecentSeatCandidate[];
  readonly active: Readonly<Record<string, RecentActivity>>;
  readonly rows?: Readonly<Record<string, RecentSeatRow>> | undefined;
  readonly engaged?: readonly string[] | undefined;
}

export const EMPTY_RECENT_SEATS: RecentSeatState = { order: [], active: {} };

const NO_ACTIVITY: RecentActivity = { pending: false, unread: false, running: false };

function uniqueCandidates(raw: readonly RecentSeatCandidate[]): RecentSeatCandidate[] {
  const byId = new Map<string, RecentSeatCandidate>();
  for (const candidate of raw) {
    const existing = byId.get(candidate.id);
    if (existing === undefined || candidate.updatedAt > existing.updatedAt) byId.set(candidate.id, candidate);
  }
  return [...byId.values()];
}

function bumpPriorityOf(previous: RecentActivity, next: RecentActivity): number | undefined {
  if (!previous.pending && next.pending) return 0;
  if (!previous.unread && next.unread) return 1;
  if (!previous.running && next.running && !(previous.pending && !next.pending)) return 2;
  return undefined;
}

function sameActivity(left: RecentActivity, right: RecentActivity): boolean {
  return left.pending === right.pending && left.unread === right.unread && left.running === right.running;
}

export function sameSeatOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameRecord<T>(
  left: Readonly<Record<string, T>>,
  right: Readonly<Record<string, T>>,
  same: (before: T, after: T) => boolean,
): boolean {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  for (const id of leftKeys) {
    const before = left[id];
    const after = right[id];
    if (before === undefined || after === undefined || !same(before, after)) return false;
  }
  return true;
}

export function sameSeatRows(
  left: Readonly<Record<string, RecentSeatRow>>,
  right: Readonly<Record<string, RecentSeatRow>>,
): boolean {
  return sameRecord(
    left,
    right,
    (before, after) => before.workspaceId === after.workspaceId && before.workspace === after.workspace,
  );
}

function sameActive(
  left: Readonly<Record<string, RecentActivity>>,
  right: Readonly<Record<string, RecentActivity>>,
): boolean {
  return sameRecord(left, right, sameActivity);
}

function compareBumps(
  left: { readonly id: string; readonly priority: number },
  right: { readonly id: string; readonly priority: number },
): number {
  if (left.priority !== right.priority) return left.priority - right.priority;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

export function syncRecentSeats(state: RecentSeatState, input: RecentSeatsInput): RecentSeatState {
  const candidates = uniqueCandidates(input.candidates);
  const present = new Set(candidates.map((candidate) => candidate.id));
  const order: string[] = [];
  const placed = new Set<string>();
  for (const id of state.order) {
    if (!present.has(id) || placed.has(id)) continue;
    order.push(id);
    placed.add(id);
  }
  const append = candidates.filter((candidate) => !placed.has(candidate.id)).sort(compareByRecency);
  for (const candidate of append) {
    order.push(candidate.id);
    placed.add(candidate.id);
  }
  const active: Record<string, RecentActivity> = {};
  const bumps: { readonly id: string; readonly priority: number }[] = [];
  for (const candidate of candidates) {
    const id = candidate.id;
    const previous = state.active[id] ?? NO_ACTIVITY;
    const next = input.active[id] ?? NO_ACTIVITY;
    if (next.pending || next.unread || next.running) active[id] = next;
    const priority = bumpPriorityOf(previous, next);
    if (priority !== undefined) bumps.push({ id, priority });
  }
  let nextOrder = order;
  if (bumps.length > 0) {
    const bumped = new Set(bumps.map((bump) => bump.id));
    const front = [...bumps].sort(compareBumps).map((bump) => bump.id);
    nextOrder = [...front, ...order.filter((id) => !bumped.has(id))];
  }
  if (sameSeatOrder(state.order, nextOrder) && sameActive(state.active, active)) return state;
  return { order: nextOrder, active };
}
