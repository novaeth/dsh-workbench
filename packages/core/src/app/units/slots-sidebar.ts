import type { DshClientContext, WorkspaceId } from '@dsh-workbench/shared';
import { LOCALE_NS, SIDEBAR_CHILD_SLOTS, messageOf } from '@dsh-workbench/shared';
import type { WorkspaceSnapshotAdapter } from '@/shared/api/workspace-snapshot';
import { WORKSHOP_PAST_TITLES, WORKSHOP_TITLE } from '@/shared/api/diy';
import { attemptEntry, guardedEffect } from '@/shared/hooks/runtime/entry-report';
import { createSidebarEditionBoot } from '@/app/layouts/sidebar/sidebar-edition-boot';
import { Sidebar } from '@/app/layouts/sidebar/Sidebar';
import { createSidebarController } from '@/app/layouts/sidebar/sidebar-controller';
import type { StartSession } from '@/app/layouts/sidebar/workspace-state/start-session';
import { PanelIcon } from '@/app/layouts/sidebar/panel/PanelIcon';
import { PanelTrailing } from '@/app/layouts/sidebar/panel/PanelTrailing';
import { LongTaskDot } from '@/app/layouts/sidebar/footer/LongTaskDot';
import { LongTaskHover } from '@/app/layouts/sidebar/footer/LongTaskHover';
import { installWorkshopPreset } from '@/app/layouts/sidebar/workshop-preset';
import { LeadingControls } from '@/app/layouts/shell/LeadingControls';
import { mountSeat, seatOf, type ClientSlotName } from './seat-table';

export interface SidebarSeatsInput {
  readonly ctx: DshClientContext;
  readonly workspaceSnapshots: WorkspaceSnapshotAdapter;
  readonly startSessionIn: StartSession;
  readonly workshopOf: () => { readonly workspace: { readonly workspaceId: string } } | null;
}

export function assembleSidebarSeats(input: SidebarSeatsInput): void {
  const { ctx, workspaceSnapshots, startSessionIn, workshopOf } = input;
  let ownSidebarRegistered = false;

  const registerOwnSidebar = (): void => {
    if (ownSidebarRegistered) return;
    ownSidebarRegistered = true;
    const sidebar = createSidebarController(ctx, workspaceSnapshots);
    const iconSeat = seatOf('sidebar.panel.icon');
    const trailingSeat = seatOf('sidebar.panel.trailing');
    mountSeat(
      ctx,
      seatOf('sidebar'),
      {
        children: SIDEBAR_CHILD_SLOTS,
        inject: () => ({ sidebar }),
      },
      Sidebar,
      [
        {
          options: {
            name: iconSeat.slot,
            scope: 'root',
            children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } },
          },
          component: PanelIcon,
        },
        {
          options: {
            name: trailingSeat.slot,
            scope: 'root',
            inline: true,
            children: { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
          },
          component: PanelTrailing,
        },
      ],
    );
  };
  attemptEntry('sidebar', () => createSidebarEditionBoot({ ctx, register: registerOwnSidebar }).start());

  attemptEntry('shell-leading', () => {
    const seat = seatOf('shell.leading');
    const startSession = (): void => {
      startSessionIn(undefined);
    };
    ctx.effect(
      () => mountSeat(
        ctx,
        seat,
        { inject: () => ({ toggleSidebar: () => ctx.layout.toggleSidebar(), startSession }) },
        LeadingControls,
      ),
      'dsh-workbench: 窗口左上角的重开与新建',
    );
  });

  const registerLongTaskSeat = (slot: ClientSlotName, component: unknown): void => {
    mountSeat(
      ctx,
      seatOf(slot, { id: 'long-task' }),
      { inject: () => ({ t: ctx.locale.bind(LOCALE_NS) }) },
      component,
    );
  };
  registerLongTaskSeat('sidebar.session.row.leading', LongTaskDot);
  registerLongTaskSeat('sidebar.session.row.hover', LongTaskHover);

  ctx.effect(() => {
    const workshop = workshopOf()?.workspace;
    if (workshop === undefined) return () => undefined;
    const title = workspaceSnapshots.workspaces.getSnapshot().items.find((item) => item.workspaceId === workshop.workspaceId)?.title;
    if (title !== undefined && WORKSHOP_PAST_TITLES.includes(title) && title !== WORKSHOP_TITLE) {
      void ctx.workspaces.rename(workshop.workspaceId as WorkspaceId, WORKSHOP_TITLE).catch((error: unknown) => {
        ctx.logger?.warn?.(
          `[dsh-workbench] 工坊那一行的旧名字没换成「${WORKSHOP_TITLE}」：${messageOf(error)}`,
        );
      });
    }
    return () => undefined;
  }, 'dsh-workbench: 工坊那一行的旧名字换成新名字');

  ctx.effect(
    () => guardedEffect('workshop-preset', () => installWorkshopPreset(ctx, workspaceSnapshots)),
    'dsh-workbench: dsh 自己起的工坊空白会话补上 DIY 模式',
  );
}
