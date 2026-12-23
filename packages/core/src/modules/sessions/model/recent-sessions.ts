import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { orderByRecency } from './session-node';
import { workspaceSessionCandidates, type WorkspaceSessionCandidate } from './workspace-sessions';

export type RecentSessionRow = WorkspaceSessionCandidate;

export interface RecentSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
}

export interface RecentSessionsWindow {
  readonly visible: readonly RecentSessionRow[];
  readonly hiddenCount: number;
  readonly hasOverflow: boolean;
  readonly expandedAll: boolean;
}

export const RECENT_REVEAL_ALL = Number.POSITIVE_INFINITY;

export function recentSessions(input: RecentSessionsInput): readonly RecentSessionRow[] {
  const candidates = workspaceSessionCandidates(input);
  const byId = new Map(candidates.map((candidate) => [candidate.row.id, candidate]));
  return orderByRecency(candidates.map((candidate) => candidate.row))
    .map((row) => byId.get(row.id))
    .filter((candidate): candidate is RecentSessionRow => candidate !== undefined);
}

export function recentSessionsWindow(
  rows: readonly RecentSessionRow[],
  limit: number,
  revealed: number | null,
): RecentSessionsWindow {
  const visibleCount =
    revealed === null
      ? limit
      : revealed === RECENT_REVEAL_ALL
        ? rows.length
        : Math.max(limit, revealed);
  const visible = rows.slice(0, visibleCount);
  const hiddenCount = rows.length - visible.length;
  const hasOverflow = rows.length > limit;
  const expandedAll = hasOverflow && revealed !== null && hiddenCount === 0;
  return { visible, hiddenCount, hasOverflow, expandedAll };
}

export function nextRecentReveal(
  rows: readonly RecentSessionRow[],
  limit: number,
  revealed: number | null,
): number {
  const window = recentSessionsWindow(rows, limit, revealed);
  if (window.hiddenCount <= limit) return RECENT_REVEAL_ALL;
  return window.visible.length + limit;
}
