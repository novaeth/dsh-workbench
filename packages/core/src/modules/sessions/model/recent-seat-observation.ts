import type { RecentSeatRow } from '@dsh-workbench/shared';
import type { RecentActivity, RecentSeatCandidate, RecentSeatsInput } from './recent-seats';
import { sessionGroupEntriesOf, type SessionGroupWorkspace } from './session-groups';

export type RecentSeatWorkspace = SessionGroupWorkspace;

export interface RecentSeatSummary {
  readonly id: string;
  readonly updatedAt: number;
  readonly blank: boolean;
  readonly origin?: string | undefined;
  readonly parentSessionId?: string | undefined;
  readonly running: boolean;
}

export interface RecentSeatReading {
  readonly completedTurn: number;
  readonly readTurn: number;
  readonly manualUnread: boolean;
}

export interface RecentSeatObservation {
  readonly workspaces: readonly RecentSeatWorkspace[];
  readonly archivedIds: ReadonlySet<string>;
  readonly summaries: ReadonlyMap<string, RecentSeatSummary>;
  readonly running: ReadonlyMap<string, boolean>;
  readonly activity: ReadonlyMap<string, number>;
  readonly engaged: ReadonlySet<string>;
  readonly unread: ReadonlySet<string>;
  readonly pending: ReadonlySet<string>;
}

export function unreadSessions(readings: ReadonlyMap<string, RecentSeatReading>): ReadonlySet<string> {
  const unread = new Set<string>();
  for (const [id, record] of readings) {
    if (record.manualUnread || record.completedTurn > record.readTurn) unread.add(id);
  }
  return unread;
}

export function recentSeatInput(observation: RecentSeatObservation): RecentSeatsInput {
  const candidates = sessionGroupEntriesOf({
    workspaces: observation.workspaces,
    archivedIds: observation.archivedIds,
    admitted: (id) => {
      const summary = observation.summaries.get(id);
      return summary !== undefined && summary.origin !== 'subagent' && !(summary.blank && !observation.engaged.has(id));
    },
    unassignedIds: [...observation.summaries.keys()],
  });
  const runningOf = (id: string): boolean =>
    observation.running.get(id) ?? observation.summaries.get(id)?.running ?? false;
  const childrenRunning = new Set<string>();
  for (const summary of observation.summaries.values()) {
    if (summary.parentSessionId !== undefined && runningOf(summary.id)) childrenRunning.add(summary.parentSessionId);
  }
  const seatCandidates: RecentSeatCandidate[] = [];
  const rows: Record<string, RecentSeatRow> = {};
  const active: Record<string, RecentActivity> = {};
  for (const entry of candidates) {
    rows[entry.id] = entry.ungrouped === true
      ? { workspaceId: null, workspace: '' }
      : { workspaceId: entry.workspaceId, workspace: entry.workspace };
    const summary = observation.summaries.get(entry.id);
    if (summary === undefined) continue;
    seatCandidates.push({
      id: entry.id,
      updatedAt: Math.max(summary.updatedAt, observation.activity.get(entry.id) ?? 0),
    });
    const flags: RecentActivity = {
      pending: observation.pending.has(entry.id),
      unread: observation.unread.has(entry.id),
      running: runningOf(entry.id) || childrenRunning.has(entry.id),
    };
    if (flags.pending || flags.unread || flags.running) active[entry.id] = flags;
  }
  return { candidates: seatCandidates, active, rows };
}
