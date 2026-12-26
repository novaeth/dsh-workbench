import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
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
