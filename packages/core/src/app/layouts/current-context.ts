import dayjs from 'dayjs';
import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { folderContainingPath, workspaceFoldersOf, workspaceRootOf } from '@dsh-workbench/shared';
import {
  currentRowSessionId,
  currentSessionId,
  sessionDirectoryOf,
  workspaceOfSession,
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

function stampOf(value: number | string): number {
  const parsed = dayjs(value).valueOf();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function recentWorkspaceOf(
  workspaces: readonly WorkspaceView[],
  sessions: SessionsSnapshot,
): WorkspaceView | null {
  let selected: WorkspaceView | null = null;
  let selectedTime = Number.NEGATIVE_INFINITY;
  for (const workspace of workspaces) {
    let latest = Number.NEGATIVE_INFINITY;
    for (const sessionId of workspace.sessionIds) {
      const session = sessions.byId[sessionId];
      if (session !== undefined) latest = Math.max(latest, session.updatedAt);
    }
    if (latest === Number.NEGATIVE_INFINITY) latest = stampOf(workspace.createdAt);
    if (selected === null || latest > selectedTime) {
      selected = workspace;
      selectedTime = latest;
    }
  }
  return selected;
}

export function currentContextOf(input: CurrentContextInput): CurrentContext {
  const sessionId = currentSessionId(input.sessions, false) ?? null;
  const rowSessionId = currentRowSessionId(input.sessions);
  const member = workspaceOfSession(input.workspaces, rowSessionId);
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
  const selected = recentWorkspaceOf(input.workspaces, input.sessions);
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
