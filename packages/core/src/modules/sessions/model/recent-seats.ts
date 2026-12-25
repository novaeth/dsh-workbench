import type {
  SessionStatusSnapshot,
  SessionSummary,
  SessionsSnapshot,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { sessionNode } from './session-node';
import {
  compareCandidatesByRecency,
  workspaceSessionCandidates,
} from './workspace-sessions';

export interface RecentActivity {
  readonly pending: boolean;
  readonly unread: boolean;
  readonly running: boolean;
}

export interface RecentSeatState {
  readonly order: readonly string[];
  readonly active: Readonly<Record<string, RecentActivity>>;
}

export interface RecentSeatsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly statusById: SessionStatusSnapshot;
  readonly archivedIds: ReadonlySet<string>;
}

export const EMPTY_RECENT_SEATS: RecentSeatState = { order: [], active: {} };

const NO_IDS: ReadonlySet<string> = new Set();
const NO_ACTIVITY: RecentActivity = { pending: false, unread: false, running: false };

function activityOf(
  row: SessionSummary,
  statusById: SessionStatusSnapshot,
  list: SessionsSnapshot,
): RecentActivity {
  const node = sessionNode(row, statusById, list, NO_IDS, NO_IDS);
  return {
    pending: node.pendingInteraction !== undefined,
    unread: node.completed,
    running: node.running || node.runningSubagentCount > 0,
  };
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

function sameOrder(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameActive(
  left: Readonly<Record<string, RecentActivity>>,
  right: Readonly<Record<string, RecentActivity>>,
): boolean {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  for (const id of leftKeys) {
    const before = left[id];
    const after = right[id];
    if (before === undefined || after === undefined || !sameActivity(before, after)) return false;
  }
  return true;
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
  const candidates = workspaceSessionCandidates(input);
  const present = new Set(candidates.map((candidate) => candidate.row.id));
  const order: string[] = [];
  const placed = new Set<string>();
  for (const id of state.order) {
    if (!present.has(id) || placed.has(id)) continue;
    order.push(id);
    placed.add(id);
  }
  const append = candidates
    .filter((candidate) => !placed.has(candidate.row.id))
    .sort(compareCandidatesByRecency);
  for (const candidate of append) {
    order.push(candidate.row.id);
    placed.add(candidate.row.id);
  }
  const active: Record<string, RecentActivity> = {};
  const bumps: { readonly id: string; readonly priority: number }[] = [];
  for (const candidate of candidates) {
    const id = candidate.row.id;
    const previous = state.active[id] ?? NO_ACTIVITY;
    const next = activityOf(candidate.row, input.statusById, input.list);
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
  if (sameOrder(state.order, nextOrder) && sameActive(state.active, active)) return state;
  return { order: nextOrder, active };
}
