import type { SessionSummary, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { workspaceLabelOf } from '@dsh-workbench/shared';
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
  readonly engaged?: ReadonlySet<string> | undefined;
  readonly current?: string | undefined;
}

export type CandidateWorkspace = SessionGroupWorkspace;

export type CandidateEntry = SessionGroupEntry;

export function workspaceSessionCandidates(
  input: WorkspaceSessionsInput,
): WorkspaceSessionCandidate[] {
  const entries = sessionGroupEntriesOf({
    workspaces: input.workspaces.map((workspace) => ({
      workspaceId: workspace.workspaceId,
      label: workspaceLabelOf(workspace),
      sessionIds: workspace.sessionIds,
    })),
    archivedIds: input.archivedIds,
    admitted: (id) => {
      const row = input.list.byId[id];
      return row !== undefined && sessionAdmittedOf({
        origin: row.origin,
        blank: row.blank,
        archived: input.archivedIds.has(id),
        current: row.id === input.current,
        engaged: input.engaged?.has(id) === true,
      });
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
