import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  sessionGroupEntriesOf,
  type SessionGroupEntry,
  type SessionGroupWorkspace,
} from './session-groups';
import { sessionAdmittedOf } from './session-admission';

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

export type CandidateWorkspace = SessionGroupWorkspace;

export type CandidateEntry = SessionGroupEntry;

export interface RecencyKey {
  readonly id: string;
  readonly updatedAt: number;
}

export function compareByRecency(left: RecencyKey, right: RecencyKey): number {
  if (left.updatedAt !== right.updatedAt) return right.updatedAt - left.updatedAt;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

export function workspaceSessionCandidates(
  input: WorkspaceSessionsInput,
): WorkspaceSessionCandidate[] {
  const entries = sessionGroupEntriesOf({
    workspaces: input.workspaces.map((workspace) => ({
      workspaceId: workspace.workspaceId,
      label: workspace.title === '' ? workspace.path : workspace.title,
      sessionIds: workspace.sessionIds,
    })),
    archivedIds: input.archivedIds,
    admitted: (id) => {
      const row = input.list.byId[id];
      return row !== undefined && sessionAdmittedOf({ origin: row.origin, blank: row.blank });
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
