import type { RecentSeatRow, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { UNGROUPED_GROUP_ID } from './session-groups';
import { compareByRecency } from './session-recency';
import { workspaceSessionCandidates, type WorkspaceSessionCandidate } from './workspace-sessions';

export type RecentSessionRow = WorkspaceSessionCandidate;

export interface RecentSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly orderIds: readonly string[];
  readonly rows?: Readonly<Record<string, RecentSeatRow>> | undefined;
  readonly orderLoaded: boolean;
  readonly engaged?: ReadonlySet<string> | undefined;
}

export interface RecentSessionsWindow {
  readonly visible: readonly RecentSessionRow[];
  readonly hiddenCount: number;
  readonly hasOverflow: boolean;
  readonly expandedAll: boolean;
}

export const RECENT_REVEAL_ALL = Number.POSITIVE_INFINITY;

function hostOrderedEntries(input: RecentSessionsInput): readonly RecentSessionRow[] {
  const ordered: RecentSessionRow[] = [];
  const seen = new Set<string>();
  for (const id of input.orderIds) {
    if (seen.has(id)) continue;
    const row = input.list.byId[id];
    const meta = input.rows?.[id];
    if (row === undefined || meta === undefined) continue;
    seen.add(id);
    const ungrouped = meta.workspaceId === null;
    ordered.push({
      row,
      workspaceId: ungrouped ? UNGROUPED_GROUP_ID : meta.workspaceId,
      workspace: meta.workspace,
      ...(ungrouped ? { ungrouped: true } : {}),
    });
  }
  return ordered;
}

export function recentSessions(input: RecentSessionsInput): readonly RecentSessionRow[] {
  if (input.orderLoaded) return hostOrderedEntries(input);
  const candidates = workspaceSessionCandidates({
    workspaces: input.workspaces,
    list: input.list,
    archivedIds: input.archivedIds,
    includeUngrouped: true,
    ...(input.engaged === undefined ? {} : { engaged: input.engaged }),
  });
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
