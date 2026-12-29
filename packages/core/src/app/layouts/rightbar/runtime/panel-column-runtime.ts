import type { DshClientContext, DshSidebarRight } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { boundaryOf } from '@/shared/components/EntryBoundary';
import { openBootLongTaskDetail, setLongTaskNavigation, type LongTaskNavigation } from '@/shared/hooks/data/long-task-navigation';
import { Rightbar } from '../shell/Rightbar';
import type { RightbarColumn, RightbarPersistence } from '../shell/store';
import {
  createRightbarController,
  type RightbarActions,
  type RightbarController,
  type RightbarObservable,
} from '../rightbar-controller';
import { createDshBorrow } from './dsh-borrow';
import { createDshColumnSource, type DshColumnSource } from './dsh-column-source';

export type { RightbarObservable } from '../rightbar-controller';

export interface PanelColumnRuntimeOptions {
  readonly ctx: DshClientContext;
  readonly units: ClientUnitRegistry;
  readonly manifestReads: UnitManifests;
  readonly buildModule: (prompt?: string) => void;
  readonly reloadManifests: () => void;
  readonly openMarket: () => void;
  readonly openWorkspace: LongTaskNavigation['openWorkspace'];
  readonly persistence?: RightbarPersistence;
  readonly seat?: { readonly name: string; readonly priority: number } | undefined;
}

export interface PanelColumnRuntime {
  readonly rightbar: RightbarObservable;
  readonly controller: RightbarController;
  readonly actions: RightbarActions;
  readonly dshColumn: DshColumnSource;
  selectColumn(column: RightbarColumn): void;
  start(): void;
  dispose(): void;
}

export function createPanelColumnRuntime(options: PanelColumnRuntimeOptions): PanelColumnRuntime {
  const { ctx } = options;
  const seat = options.seat ?? { name: 'rightbar', priority: -1 };
  const controller = createRightbarController(ctx, {
    units: options.units,
    manifestReads: options.manifestReads,
    buildModule: options.buildModule,
    reloadManifests: options.reloadManifests,
    openMarket: options.openMarket,
    persistence: options.persistence,
  });
  let armed = false;
  let disposeColumn: (() => void) | undefined;
  let disposed = false;

  const armWorkbenchColumn = (): void => {
    if (armed || disposed) return;
    armed = true;
    disposeColumn = ctx.slots.inject(seat.name as never, () =>
      ctx.slots.register(
        {
          name: seat.name,
          priority: seat.priority,
          locale: LOCALE_NS,
          inject: () => ({ rightbar: controller }),
        } as never,
        boundaryOf(seat.name, Rightbar) as never,
      ),
    );
  };

  const releaseWorkbenchColumn = (): void => {
    armed = false;
    disposeColumn?.();
    disposeColumn = undefined;
  };

  const official = (): DshSidebarRight | undefined => ctx.get('sidebarRight');
  const borrow = createDshBorrow({
    official,
    yieldColumn: () => {
      controller.releaseRightbar();
      controller.setColumn('dsh');
      ctx.layout.closeRightbar();
      releaseWorkbenchColumn();
    },
    reclaimColumn: () => {
      controller.setColumn('workbench');
      armWorkbenchColumn();
      controller.setExpanded(true);
    },
  });

  const dshColumn = createDshColumnSource(() => borrow.open(), [
    ctx.layout.panelInfo,
    { subscribe: (listener) => official()?.mounted.subscribe(listener) ?? (() => undefined) },
    { subscribe: (listener) => controller.subscribe(listener) },
  ]);

  const selectColumn = (column: RightbarColumn): void => {
    if (disposed) return;
    if (controller.getSnapshot().column === column) {
      if (column === 'workbench') controller.toggleRightbar();
      else borrow.toggle();
      return;
    }
    if (column === 'workbench') borrow.back();
    else borrow.use();
  };

  const openLongTaskDetail = (unit: string, id: string): void => {
    if (disposed) return;
    borrow.back();
    controller.openDetail(unit, id);
    controller.setExpanded(true);
  };

  return {
    rightbar: controller,
    controller,
    actions: controller,
    dshColumn,
    selectColumn,

    start() {
      if (disposed) return;
      setLongTaskNavigation({ openDetail: openLongTaskDetail, openWorkspace: options.openWorkspace });
      openBootLongTaskDetail();
      borrow.start();
      if (controller.getSnapshot().column === 'workbench') armWorkbenchColumn();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      setLongTaskNavigation(null);
      borrow.dispose();
      controller.dispose();
      releaseWorkbenchColumn();
      try {
        if (controller.getSnapshot().column === 'workbench') ctx.layout.closeRightbar();
      } catch (error) {
        console.warn('[dsh-workbench] 卸载时收起右栏失败：', error);
      }
    },
  };
}