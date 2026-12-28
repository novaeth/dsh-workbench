import type { DshClientContext } from '@dsh-workbench/shared';
import { currentContextOf } from '@/app/layouts/current-context';
import type { WorkspaceSnapshotSource } from '@/shared/api/workspace-snapshot';

function sourceOf(ctx: DshClientContext): WorkspaceSnapshotSource {
  return { workspaces: ctx.workspaces.list, environments: ctx.workspaces.environments };
}

function contextOf(ctx: DshClientContext, snapshots: WorkspaceSnapshotSource) {
  const sessions = ctx.get('sessions');
  return currentContextOf({
    workspaces: snapshots.workspaces.getSnapshot().items,
    sessions: sessions?.list.getSnapshot() ?? { byId: {}, projectionsBySession: {} },
    environments: snapshots.environments.getSnapshot(),
  });
}

export function currentWorkspacePathOf(ctx: DshClientContext, snapshots = sourceOf(ctx)): string | null {
  return contextOf(ctx, snapshots).root;
}

export function currentSessionIdOf(ctx: DshClientContext, snapshots = sourceOf(ctx)): string | null {
  return contextOf(ctx, snapshots).sessionId;
}
