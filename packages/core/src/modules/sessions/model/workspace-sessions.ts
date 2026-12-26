import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';

export interface WorkspaceSessionCandidate {
  readonly row: SessionSummary;
  readonly workspaceId: string;
  readonly workspace: string;
  readonly ungrouped?: boolean | undefined;
}

export interface WorkspaceSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
  readonly includeUngrouped?: boolean | undefined;
}

export interface CandidateWorkspace {
  readonly workspaceId: string;
  readonly label: string;
  readonly sessionIds: readonly string[];
}

export interface CandidateEntry {
  readonly id: string;
  readonly workspaceId: string;
  readonly workspace: string;
  readonly ungrouped?: boolean | undefined;
}

export interface RecencyKey {
  readonly id: string;
  readonly updatedAt: number;
}

export const UNGROUPED_GROUP_ID = '__dsh-workbench-ungrouped__';

export function compareByRecency(left: RecencyKey, right: RecencyKey): number {
  if (left.updatedAt !== right.updatedAt) return right.updatedAt - left.updatedAt;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

export function recentCandidateEntries(input: {
  readonly workspaces: readonly CandidateWorkspace[];
  readonly archivedIds: ReadonlySet<string>;
  readonly admitted: (id: string) => boolean;
  readonly unassignedIds?: readonly string[] | undefined;
}): CandidateEntry[] {
  const seen = new Map<string, CandidateEntry>();
  const accounted = new Set<string>();
  for (const workspace of input.workspaces) {
    for (const id of workspace.sessionIds) {
      accounted.add(id);
      if (input.archivedIds.has(id) || seen.has(id) || !input.admitted(id)) continue;
      seen.set(id, { id, workspaceId: workspace.workspaceId, workspace: workspace.label });
    }
  }
  for (const id of input.unassignedIds ?? []) {
    if (accounted.has(id) || input.archivedIds.has(id) || seen.has(id) || !input.admitted(id)) continue;
    seen.set(id, { id, workspaceId: UNGROUPED_GROUP_ID, workspace: '', ungrouped: true });
  }
  return [...seen.values()];
}

export function unassignedSessionIds(
  workspaces: readonly { readonly sessionIds: readonly string[] }[],
  candidateIds: readonly string[],
): string[] {
  const accounted = new Set<string>();
  for (const workspace of workspaces) {
    for (const id of workspace.sessionIds) accounted.add(id);
  }
  return candidateIds.filter((id) => !accounted.has(id));
}

export function workspaceSessionCandidates(
  input: WorkspaceSessionsInput,
  admitted: (row: SessionSummary) => boolean = (row) => row.origin !== 'subagent' && !row.blank,
): WorkspaceSessionCandidate[] {
  const entries = recentCandidateEntries({
    workspaces: input.workspaces.map((workspace) => ({
      workspaceId: workspace.workspaceId,
      label: workspace.title === '' ? workspace.path : workspace.title,
      sessionIds: workspace.sessionIds,
    })),
    archivedIds: input.archivedIds,
    admitted: (id) => {
      const row = input.list.byId[id];
      return row !== undefined && admitted(row);
    },
    unassignedIds: input.includeUngrouped === true ? Object.keys(input.list.byId) : undefined,
  });
  const candidates: WorkspaceSessionCandidate[] = [];
  for (const entry of entries) {
    const row = input.list.byId[entry.id];
    if (row !== undefined) {
      candidates.push({
        row,
        workspaceId: entry.workspaceId,
        workspace: entry.workspace,
        ...(entry.ungrouped === true ? { ungrouped: true } : {}),
      });
    }
  }
  return candidates;
}
