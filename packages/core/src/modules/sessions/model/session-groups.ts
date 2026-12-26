import type { SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { currentRowSessionId, sessionRows, workspaceOfSession } from './session-node';

export const UNGROUPED_GROUP_ID = '__dsh-workbench-ungrouped__';

export const UNGROUPED_LABEL_KEY = 'session.group.ungrouped';

export interface SessionGroupWorkspace {
  readonly workspaceId: string;
  readonly label: string;
  readonly sessionIds: readonly string[];
}

export interface SessionGroupEntry {
  readonly id: string;
  readonly workspaceId: string;
  readonly workspace: string;
  readonly ungrouped?: boolean | undefined;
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

export function sessionGroupEntriesOf(input: {
  readonly workspaces: readonly SessionGroupWorkspace[];
  readonly archivedIds: ReadonlySet<string>;
  readonly admitted: (id: string) => boolean;
  readonly unassignedIds?: readonly string[] | undefined;
}): SessionGroupEntry[] {
  const seen = new Map<string, SessionGroupEntry>();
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

export interface SessionGroupSceneInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly archivedIds: ReadonlySet<string>;
}

export interface SessionGroupScene {
  readonly ungroupedIds: readonly string[];
  readonly ungroupedWorkspace: WorkspaceView;
  readonly hasUngrouped: boolean;
  readonly currentIsUngrouped: boolean;
  readonly displayUngrouped: boolean;
  readonly listWorkspaces: readonly WorkspaceView[];
}

export function ungroupedWorkspaceOf(ungroupedIds: readonly string[]): WorkspaceView {
  return {
    workspaceId: UNGROUPED_GROUP_ID,
    defaultEnvironmentId: '',
    path: '',
    title: '',
    sessionIds: ungroupedIds,
    createdAt: '',
    updatedAt: '',
  };
}

export function sessionGroupSceneOf(input: SessionGroupSceneInput): SessionGroupScene {
  const currentRowId = currentRowSessionId(input.sessions);
  const ungroupedIds = unassignedSessionIds(input.workspaces, Object.keys(input.sessions.byId));
  const ungroupedWorkspace = ungroupedWorkspaceOf(ungroupedIds);
  const hasUngrouped = sessionRows(
    ungroupedIds,
    input.sessions,
    input.archivedIds,
    currentRowId,
  ).length > 0;
  const currentIsUngrouped =
    currentRowId !== undefined && workspaceOfSession(input.workspaces, currentRowId) === null;
  const displayUngrouped = currentIsUngrouped && hasUngrouped;
  const listWorkspaces = ungroupedIds.length > 0 ? [...input.workspaces, ungroupedWorkspace] : input.workspaces;
  return {
    ungroupedIds,
    ungroupedWorkspace,
    hasUngrouped,
    currentIsUngrouped,
    displayUngrouped,
    listWorkspaces,
  };
}

export type SessionGroupRef =
  | { readonly kind: 'workspace'; readonly workspace: WorkspaceView }
  | { readonly kind: 'ungrouped'; readonly workspace: null }
  | { readonly kind: 'none'; readonly workspace: null };

export function sessionGroupOf(
  workspaces: readonly WorkspaceView[],
  currentRowId: string | undefined,
): SessionGroupRef {
  if (currentRowId === undefined) return { kind: 'none', workspace: null };
  const member = workspaceOfSession(workspaces, currentRowId);
  return member === null
    ? { kind: 'ungrouped', workspace: null }
    : { kind: 'workspace', workspace: member };
}
