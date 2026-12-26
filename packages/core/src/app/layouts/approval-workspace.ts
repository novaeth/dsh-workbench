import type { DshClientContext } from '@dsh-workbench/shared';
import { currentContextOf } from '@/app/layouts/current-context';

function contextOf(ctx: DshClientContext) {
  const sessions = ctx.get('sessions');
  return currentContextOf({
    workspaces: ctx.workspaces.list.getSnapshot().items,
    sessions: sessions?.list.getSnapshot() ?? { byId: {}, projectionsBySession: {} },
    environments: ctx.workspaces.environments.getSnapshot(),
  });
}

export function currentWorkspacePathOf(ctx: DshClientContext): string | null {
  return contextOf(ctx).root;
}

export function currentSessionIdOf(ctx: DshClientContext): string | null {
  return contextOf(ctx).sessionId;
}
