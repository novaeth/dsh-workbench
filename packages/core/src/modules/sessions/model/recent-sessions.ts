import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  compareByRecency,
  workspaceSessionCandidates,
  type WorkspaceSessionCandidate,
} from './workspace-sessions';

export type RecentSessionRow = WorkspaceSessionCandidate;

export interface RecentSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly orderIds: readonly string[];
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
  const ordered: RecentSessionRow[] = [];
  const seen = new Set<string>();
  for (const id of input.orderIds) {
    const candidate = byId.get(id);
    if (candidate === undefined || seen.has(id)) continue;
    ordered.push(candidate);
    seen.add(id);
  }
  const fallback = candidates
    .filter((candidate) => !seen.has(candidate.row.id))
    .sort((left, right) => compareByRecency(left.row, right.row));
  ordered.push(...fallback);
  return ordered;
}

export function recentSessionsWindow(
  rows: readonly RecentSessionRow[],
  limit: number,
  revealed: number | null,
): RecentSessionsWindow {
  const baseCount =
    revealed === null
      ? limit
      : revealed === RECENT_REVEAL_ALL
        ? rows.length
        : Math.max(limit, revealed);
  const visible = rows.slice(0, baseCount);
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
