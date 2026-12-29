import type { DshClientContext, WorkspaceId } from '@dsh-workbench/shared';
import { diyDraftOptions } from '@/shared/api/diy';
import { findWorkshop } from '@/shared/api/workshop-state';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';

export type StartSession = (workspaceId: string | undefined, prompt?: string) => void;

export function startSessionOf(ctx: DshClientContext, snapshots: WorkspaceSnapshotSource): StartSession {
  return (workspaceId, prompt) => {
    const workshop = findWorkshop(
      snapshots.workspaces.getSnapshot().items,
      snapshots.environments.getSnapshot(),
    );
    const options =
      workspaceId === undefined
        ? undefined
        : diyDraftOptions(
            workspaceId,
            workshop?.state === 'ready' ? workshop.workspace.workspaceId : undefined,
            prompt,
          );
    if (workspaceId === undefined) ctx.uiWorkspace.startSession(undefined);
    else if (options === undefined) ctx.uiWorkspace.startSession(workspaceId as WorkspaceId);
    else ctx.uiWorkspace.startSession(workspaceId as WorkspaceId, options);
  };
}