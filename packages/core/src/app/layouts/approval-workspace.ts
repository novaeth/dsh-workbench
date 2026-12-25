import type { DshClientContext } from '@dsh-workbench/shared';
import { workspaceRootOf } from '@dsh-workbench/shared';
import { currentSessionId, sessionDirectoryOf, workspaceOfSession } from '@/modules/sessions';

export function currentWorkspacePathOf(ctx: DshClientContext): string | null {
  const sessions = ctx.get('sessions');
  if (sessions === undefined) return null;
  const snapshot = sessions.list.getSnapshot();
  const current = currentSessionId(snapshot, false);
  const workspace = workspaceOfSession(ctx.workspaces.list.getSnapshot().items, current);
  if (workspace === null) return null;
  return workspaceRootOf({
    workspace,
    session: sessionDirectoryOf(snapshot, current),
    environments: ctx.workspaces.environments.getSnapshot(),
  });
}

export function currentSessionIdOf(ctx: DshClientContext): string | null {
  const sessions = ctx.get('sessions');
  if (sessions === undefined) return null;
  return currentSessionId(sessions.list.getSnapshot(), false) ?? null;
}
