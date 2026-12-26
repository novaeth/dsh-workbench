import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { folderContainingPath, workspaceFoldersOf, workspaceRootOf } from '@dsh-workbench/shared';
import { currentSessionId, sessionDirectoryOf, workspaceOfSession } from '@/modules/sessions';

export interface CurrentContextInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly environments: readonly EnvironmentView[];
  readonly selectedWorkspaceId: string | null;
  readonly panelActive: boolean;
}

export interface CurrentContext {
  readonly sessionId: string | null;
  readonly workspace: WorkspaceView | null;
  readonly root: string | null;
}

export function currentContextOf(input: CurrentContextInput): CurrentContext {
  const sessionId = currentSessionId(input.sessions, input.panelActive) ?? null;
  const member = workspaceOfSession(input.workspaces, sessionId ?? undefined);
  if (member !== null) {
    return {
      sessionId,
      workspace: member,
      root: workspaceRootOf({
        workspace: member,
        session: sessionDirectoryOf(input.sessions, sessionId ?? undefined),
        environments: input.environments,
      }),
    };
  }
  if (sessionId !== null) {
    const directory = sessionDirectoryOf(input.sessions, sessionId)?.cwd?.trim() ?? '';
    if (directory === '') return { sessionId, workspace: null, root: null };
    const folders = input.workspaces.flatMap((workspace) =>
      workspaceFoldersOf(workspace, input.environments),
    );
    return {
      sessionId,
      workspace: null,
      root: folderContainingPath(folders, directory) ?? directory,
    };
  }
  const selected =
    input.workspaces.find((item) => item.workspaceId === input.selectedWorkspaceId) ??
    input.workspaces[0] ??
    null;
  return {
    sessionId: null,
    workspace: selected,
    root:
      selected === null
        ? null
        : workspaceRootOf({
            workspace: selected,
            session: null,
            environments: input.environments,
          }),
  };
}
