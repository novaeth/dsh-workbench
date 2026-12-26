import type { DshClientContext } from '@dsh-workbench/shared';
import { currentContextOf } from '@/app/layouts/current-context';
import { selectedProjectId } from '@/app/layouts/project-selection';

function contextOf(ctx: DshClientContext) {
  const sessions = ctx.get('sessions');
  return currentContextOf({
    workspaces: ctx.workspaces.list.getSnapshot().items,
    sessions: sessions?.list.getSnapshot() ?? { byId: {}, projectionsBySession: {} },
    environments: ctx.workspaces.environments.getSnapshot(),
    selectedWorkspaceId: selectedProjectId(),
    panelActive: false,
  });
}

export function currentWorkspacePathOf(ctx: DshClientContext): string | null {
  return contextOf(ctx).root;
}

export function currentSessionIdOf(ctx: DshClientContext): string | null {
  return contextOf(ctx).sessionId;
}
