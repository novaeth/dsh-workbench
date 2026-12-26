import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { folderContainingPath, pathBase, workspaceFoldersOf, workspaceRootOf } from '@dsh-workbench/shared';
import { sessionDirectoryOf } from './session-node';
import type { SessionGroupRef } from './session-groups';

export interface SessionGroupRootInput {
  readonly workspaces: readonly WorkspaceView[];
  readonly sessions: SessionsSnapshot;
  readonly environments: readonly EnvironmentView[];
  readonly sessionId: string | null;
  readonly group: SessionGroupRef;
}

export function sessionGroupRootOf(input: SessionGroupRootInput): string | null {
  if (input.group.kind === 'workspace') {
    return workspaceRootOf({
      workspace: input.group.workspace,
      session: sessionDirectoryOf(input.sessions, input.sessionId ?? undefined),
      environments: input.environments,
    });
  }
  if (input.sessionId === null) return null;
  const directory = sessionDirectoryOf(input.sessions, input.sessionId)?.cwd?.trim() ?? '';
  if (directory === '') return null;
  const folders = input.workspaces.flatMap((workspace) =>
    workspaceFoldersOf(workspace, input.environments),
  );
  return folderContainingPath(folders, directory) ?? directory;
}

export function displayWorkspaceOf(input: {
  readonly workspace: WorkspaceView | null;
  readonly sessionId: string | null;
  readonly root: string | null;
}): WorkspaceView | null {
  if (input.workspace !== null) {
    return { ...input.workspace, path: input.root ?? input.workspace.path };
  }
  if (input.root === null || input.sessionId === null) return null;
  return {
    workspaceId: '',
    defaultEnvironmentId: '',
    path: input.root,
    title: pathBase(input.root),
    sessionIds: [input.sessionId],
    createdAt: '',
    updatedAt: '',
  };
}
