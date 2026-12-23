import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { orderByRecency } from './session-node';

export const RECENT_SESSION_LIMIT = 5;

export interface RecentSessionRow {
  readonly row: SessionSummary;
  readonly workspaceId: string;
  readonly workspace: string;
}

export interface RecentSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly visibleCount?: number;
}

export interface RecentSessions {
  readonly rows: readonly RecentSessionRow[];
  readonly visible: readonly RecentSessionRow[];
  readonly hiddenCount: number;
}

export function recentSessions(input: RecentSessionsInput): RecentSessions {
  const seen = new Set<string>();
  const entries: RecentSessionRow[] = [];
  for (const workspace of input.workspaces) {
    const label = workspace.title === '' ? workspace.path : workspace.title;
    for (const id of workspace.sessionIds) {
      if (seen.has(id) || input.archivedIds.has(id)) continue;
      const row = input.list.byId[id];
      if (row === undefined || row.origin === 'subagent' || row.blank) continue;
      seen.add(id);
      entries.push({ row, workspaceId: workspace.workspaceId, workspace: label });
    }
  }
  const entryById = new Map(entries.map((entry) => [entry.row.id, entry]));
  const rows = orderByRecency(entries.map((entry) => entry.row))
    .map((row) => entryById.get(row.id))
    .filter((entry): entry is RecentSessionRow => entry !== undefined);
  const count = Math.max(0, input.visibleCount ?? RECENT_SESSION_LIMIT);
  const visible = rows.slice(0, count);
  return { rows, visible, hiddenCount: rows.length - visible.length };
}
