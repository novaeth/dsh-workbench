import type { EnvironmentView, SessionsSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { workspaceRootOf } from '@dsh-workbench/shared';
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
  const current = workspaceOfSession(input.workspaces, sessionId ?? undefined);
  const workspace =
    current ??
    input.workspaces.find((item) => item.workspaceId === input.selectedWorkspaceId) ??
    input.workspaces[0] ??
    null;
  const root =
    workspace === null
      ? null
      : workspaceRootOf({
          workspace,
          session: sessionDirectoryOf(input.sessions, sessionId ?? undefined),
          environments: input.environments,
        });
  return { sessionId, workspace, root };
}
