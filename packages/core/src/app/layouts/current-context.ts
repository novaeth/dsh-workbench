import { useMemo } from 'react';
import type { EnvironmentView, SessionsSnapshot, WorkspaceSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import {
  currentRowSessionId,
  currentSessionId,
  recentlyActiveWorkspaceOf,
  sessionGroupOf,
  sessionGroupRootOf,
  type SessionGroupRef,
} from '@/modules/sessions';

export interface CurrentContextInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly environments: readonly EnvironmentView[];
}

export interface CurrentContext {
  readonly sessionId: string | null;
  readonly workspace: WorkspaceView | null;
  readonly root: string | null;
}

export interface CurrentContextSnapshotInput {
  readonly workspaces: WorkspaceSnapshot;
  readonly sessions: SessionsSnapshot;
  readonly environments: readonly EnvironmentView[];
}

export interface CurrentContextView extends CurrentContext {
  readonly noProject: boolean;
  readonly pending: boolean;
}

export function currentContextOf(input: CurrentContextInput): CurrentContext {
  const sessionId = currentSessionId(input.sessions, false) ?? null;
  const rowSessionId = currentRowSessionId(input.sessions);
  const group = sessionGroupOf(input.workspaces, rowSessionId);
  const root = (group: SessionGroupRef): string | null =>
    sessionGroupRootOf({
      workspaces: input.workspaces,
      sessions: input.sessions,
      environments: input.environments,
      sessionId,
      group,
    });
  if (group.kind === 'workspace') {
    return { sessionId, workspace: group.workspace, root: root(group) };
  }
  if (sessionId !== null) {
    return { sessionId, workspace: null, root: root(group) };
  }
  const selected = recentlyActiveWorkspaceOf({ workspaces: input.workspaces, sessions: input.sessions });
  return {
    sessionId: null,
    workspace: selected,
    root: selected === null ? null : root({ kind: 'workspace', workspace: selected }),
  };
}

export function currentContextViewOf(input: CurrentContextSnapshotInput): CurrentContextView {
  const { workspaces, sessions, environments } = input;
  if (workspaces.phase === 'pending' || sessions.phase === 'pending') {
    return { sessionId: null, workspace: null, root: null, noProject: false, pending: true };
  }
  const context = currentContextOf({ workspaces: workspaces.items, sessions, environments });
  return {
    ...context,
    noProject: context.sessionId !== null && context.workspace === null && context.root === null,
    pending: false,
  };
}

export function useCurrentContext(input: CurrentContextSnapshotInput): CurrentContextView {
  const { workspaces, sessions, environments } = input;
  return useMemo(
    () => currentContextViewOf({ workspaces, sessions, environments }),
    [workspaces, sessions, environments],
  );
}
