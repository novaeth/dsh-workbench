import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';

export interface WorkspaceSessionCandidate {
  readonly row: SessionSummary;
  readonly workspaceId: string;
  readonly workspace: string;
}

export interface WorkspaceSessionsInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly list: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
}

export function compareCandidatesByRecency(
  left: WorkspaceSessionCandidate,
  right: WorkspaceSessionCandidate,
): number {
  if (left.row.updatedAt !== right.row.updatedAt) return right.row.updatedAt - left.row.updatedAt;
  if (left.row.id === right.row.id) return 0;
  return left.row.id < right.row.id ? -1 : 1;
}

export function workspaceSessionCandidates(input: WorkspaceSessionsInput): WorkspaceSessionCandidate[] {
  const seen = new Map<string, WorkspaceSessionCandidate>();
  for (const workspace of input.workspaces) {
    const label = workspace.title === '' ? workspace.path : workspace.title;
    for (const id of workspace.sessionIds) {
      if (input.archivedIds.has(id) || seen.has(id)) continue;
      const row = input.list.byId[id];
      if (row === undefined || row.origin === 'subagent' || row.blank) continue;
      seen.set(id, { row, workspaceId: workspace.workspaceId, workspace: label });
    }
  }
  return [...seen.values()];
}
