import type { DshClientContext, DshSidebarRight } from '@dsh-workbench/shared';
import { createLifetime } from '@/kernel/client/store-kit';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { openBootLongTaskDetail, setLongTaskNavigation, type LongTaskNavigation } from '@/shared/hooks/data/long-task-navigation';
import { Rightbar } from '../shell/Rightbar';
import type { RightbarColumn } from '../shell/store';
import type { LocalSnapshotPersistence } from '@/shared/hooks/runtime/browser-prefs';
import { createRightbarController, type RightbarController } from '../rightbar-controller';
import { createDshBorrow } from './dsh-borrow';
import { createDshColumnSource, type DshColumnSource } from './dsh-column-source';
import { logLineOf } from '@dsh-workbench/shared';

export type PanelColumnMount<Seat> = (
  seat: Seat,
  inject: () => Record<string, unknown>,
  component: unknown,
) => () => void;

export interface PanelColumnRuntimeOptions<Seat = unknown> {
  readonly ctx: DshClientContext;
  readonly units: ClientUnitRegistry;
  readonly manifestReads: UnitManifests;
  readonly buildModule: (prompt?: string) => void;
  readonly reloadManifests: () => void;
  readonly openMarket: () => void;
  readonly openWorkspace: LongTaskNavigation['openWorkspace'];
  readonly persistence?: LocalSnapshotPersistence;
  readonly seat: Seat;
  readonly mountColumn: PanelColumnMount<Seat>;
}

export interface PanelColumnRuntime {
  readonly controller: RightbarController;
  readonly dshColumn: DshColumnSource;
  selectColumn(column: RightbarColumn): void;
  start(): void;
  dispose(): void;
}

export function createPanelColumnRuntime<Seat>(options: PanelColumnRuntimeOptions<Seat>): PanelColumnRuntime {
  const { ctx } = options;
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
  const lifetime = createLifetime();

  const armWorkbenchColumn = (): void => {
    if (armed || lifetime.disposed) return;
    armed = true;
    disposeColumn = options.mountColumn(options.seat, () => ({ rightbar: controller }), Rightbar);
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
      controller.store.setColumn('dsh');
      ctx.layout.closeRightbar();
      releaseWorkbenchColumn();
    },
    reclaimColumn: () => {
      controller.store.setColumn('workbench');
      armWorkbenchColumn();
      controller.store.setExpanded(true);
    },
  });

  const dshColumn = createDshColumnSource(() => borrow.open(), [
    ctx.layout.panelInfo,
    { subscribe: (listener) => official()?.mounted.subscribe(listener) ?? (() => undefined) },
    { subscribe: (listener) => controller.store.subscribe(listener) },
  ]);

  const selectColumn = (column: RightbarColumn): void => {
    if (lifetime.disposed) return;
    if (controller.store.getSnapshot().column === column) {
      if (column === 'workbench') controller.store.toggleExpanded();
      else borrow.toggle();
      return;
    }
    if (column === 'workbench') borrow.back();
    else borrow.use();
  };

  const openLongTaskDetail = (unit: string, id: string): void => {
    if (lifetime.disposed) return;
    borrow.back();
    controller.store.openDetail(unit, id);
    controller.store.setExpanded(true);
  };

  lifetime.onDispose(() => {
    setLongTaskNavigation(null);
    borrow.dispose();
    controller.dispose();
    releaseWorkbenchColumn();
    try {
      if (controller.store.getSnapshot().column === 'workbench') ctx.layout.closeRightbar();
    } catch (error) {
      console.warn(logLineOf('卸载时收起右栏失败：'), error);
    }
  });

  return {
    controller,
    dshColumn,
    selectColumn,

    start() {
      if (lifetime.disposed) return;
      setLongTaskNavigation({ openDetail: openLongTaskDetail, openWorkspace: options.openWorkspace });
      openBootLongTaskDetail();
      borrow.start();
      if (controller.store.getSnapshot().column === 'workbench') armWorkbenchColumn();
    },

    dispose() {
      lifetime.dispose();
    },
  };
}