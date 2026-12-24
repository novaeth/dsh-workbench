import type {
  DshClientContext,
  DshContextMenus,
  DshContextMenuTarget,
  DshMenuPoint,
  DshObservable,
  DshRemoteAccess,
  PanelEntry,
  SessionId,
  WorkspaceId,
} from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import type { WorkspaceMenuAccessAction } from './workspace/WorkspaceRowMenu';

const NO_MENU_TARGET: DshObservable<DshContextMenuTarget | null> = {
  getSnapshot: () => null,
  subscribe: () => () => undefined,
};

export function readPanels(ctx: DshClientContext): PanelEntry[] {
  return ctx.slots
    .entriesOfSlot('sidebar.panellist')
    .map(({ options }) => ({
      id: options.id ?? options.key ?? '',
      order: options.order ?? 0,
      label: options.label ?? options.id ?? options.key ?? '',
    }))
    .sort((a, b) => a.order - b.order);
}

function contextMenusOf(ctx: DshClientContext): DshContextMenus | undefined {
  return ctx.get('contextMenus');
}

export function sessionMenuSeat(ctx: DshClientContext) {
  const menus = (): DshContextMenus | undefined => contextMenusOf(ctx);
  return {
    openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint): void => {
      const live = menus();
      if (live === undefined) return;
      const active = live.active.getSnapshot();
      if (active?.kind === 'session' && active.value.sessionId === sessionId) live.close();
      else live.open({ kind: 'session', value: { sessionId: sessionId as SessionId, displayTitle } }, point);
    },
    hooks: { sessionMenuTarget: menus()?.active ?? NO_MENU_TARGET },
  };
}

export function workspaceWrites(ctx: DshClientContext) {
  const t = ctx.locale.bind(LOCALE_NS);
  const notify = (text: string, success: boolean): void => {
    contextMenusOf(ctx)?.notify(text, success);
  };
  return {
    workspaceAccess: (workspaceId: string, action: WorkspaceMenuAccessAction): boolean => {
      const access = remoteAccessOf(ctx);
      return access === undefined ? true : access.source('workspace', workspaceId, action).getSnapshot();
    },
    editWorkspace: (workspaceId: string): void => {
      ctx.uiWorkspace.editProject(workspaceId as WorkspaceId);
    },
    deleteWorkspace: async (workspaceId: string) => {
      try {
        await ctx.workspaces.delete(workspaceId as WorkspaceId);
        return true;
      } catch {
        return false;
      }
    },
    archiveAllSessions: (workspaceId: string): void => {
      void ctx.uiWorkspace.archiveAllSessions(workspaceId as WorkspaceId).then((archived) => {
        const n = archived.length;
        notify(t(n === 1 ? 'project.archive.done.one' : 'project.archive.done.other', { n }), true);
      }).catch((reason: unknown) => {
        const failure = archiveFailureOf(reason);
        if (failure?.code === 'workspace/sessions-active') {
          const n = failure.count;
          notify(t(n === 1 ? 'project.archive.active.one' : 'project.archive.active.other', { n }), false);
          return;
        }
        console.warn('workspace sessions archive rejected:', reason);
        notify(t('project.archive.failed'), false);
      });
    },
  };
}

function remoteAccessOf(ctx: DshClientContext): DshRemoteAccess | undefined {
  const access: DshRemoteAccess | undefined = ctx.get('remoteAccess');
  return access;
}

function archiveFailureOf(reason: unknown): { readonly code: string; readonly count: number } | undefined {
  if (!(reason instanceof Error) || reason.name !== 'WorkspaceArchiveError') return undefined;
  const rpc: unknown = Reflect.get(reason, 'rpcError');
  if (typeof rpc !== 'object' || rpc === null) return undefined;
  const code: unknown = Reflect.get(rpc, 'code');
  if (typeof code !== 'string') return undefined;
  const details: unknown = Reflect.get(rpc, 'details');
  const sessions: unknown = typeof details === 'object' && details !== null ? Reflect.get(details, 'sessions') : undefined;
  return { code, count: Array.isArray(sessions) ? sessions.length : 0 };
}
