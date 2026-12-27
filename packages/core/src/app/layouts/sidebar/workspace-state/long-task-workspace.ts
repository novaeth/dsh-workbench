import type { DshClientContext, EnvironmentView, WorkspaceId, WorkspaceView } from '@dsh-workbench/shared';
import { folderContainingPath, workspaceFoldersOf } from '@dsh-workbench/shared';

interface OpenWorkspacePathOptions {
  readonly sessionId?: string | undefined;
  readonly environments?: readonly EnvironmentView[] | undefined;
}

function openWorkspaceByPath(
  items: readonly WorkspaceView[],
  path: string,
  pick: (workspaceId: string) => void,
  options: OpenWorkspacePathOptions = {},
): void {
  if (options.sessionId !== undefined) {
    const bySession = items.find((one) => one.sessionIds.includes(options.sessionId as string));
    if (bySession !== undefined) {
      pick(bySession.workspaceId);
      return;
    }
  }
  const foldersOf = (item: WorkspaceView): readonly string[] => workspaceFoldersOf(item, options.environments);
  const exact = items.find((one) => foldersOf(one).includes(path));
  if (exact !== undefined) {
    pick(exact.workspaceId);
    return;
  }
  const containing = items.find((one) => folderContainingPath(foldersOf(one), path) !== null);
  if (containing !== undefined) pick(containing.workspaceId);
}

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
