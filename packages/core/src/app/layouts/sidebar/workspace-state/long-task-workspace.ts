import type { DshClientContext, WorkspaceId } from '@dsh-workbench/shared';
import { openWorkspaceByPath } from '../session/session-pick';

export function longTaskWorkspaceOpener(ctx: DshClientContext): (path: string, session?: string) => void {
  return (path, session) => {
    openWorkspaceByPath(
      ctx.workspaces.list.getSnapshot().items,
      path,
      (workspaceId) => {
        void ctx.uiWorkspace.openWorkspace(workspaceId as WorkspaceId);
      },
      {
        ...(session === undefined ? {} : { sessionId: session }),
        environments: ctx.workspaces.environments.getSnapshot(),
      },
    );
  };
}
