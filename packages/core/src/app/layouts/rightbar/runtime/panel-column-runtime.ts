import type { DshClientContext, DshLayoutPanels, DshSidebarRight } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { boundaryOf } from '@/shared/components/EntryBoundary';
import { openBootLongTaskDetail, setLongTaskNavigation, type LongTaskNavigation } from '@/shared/hooks/data/long-task-navigation';
import { Rightbar, type RightbarActions } from '../shell/Rightbar';
import { createRightbarStore, type RightbarColumn, type RightbarPersistence, type RightbarState } from '../shell/store';
import { seedRightbarWidth } from '../shell/rightbar-width';
import { createDshBorrow } from './dsh-borrow';
import { createDshColumnSource, type DshColumnSource } from './dsh-column-source';
import { createPanelActiveSource, createRightbarTrack } from './rightbar-track';

export interface RightbarObservable {
  getSnapshot(): RightbarState;
  subscribe(listener: () => void): () => void;
}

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
  readonly rightbarHooks: { readonly hooks: { readonly rightbar: RightbarObservable } };
  readonly actions: RightbarActions;
  readonly dshColumn: DshColumnSource;
  selectColumn(column: RightbarColumn): void;
  start(): void;
  dispose(): void;
}

export function createPanelColumnRuntime(options: PanelColumnRuntimeOptions): PanelColumnRuntime {
  const { ctx, units } = options;
  const seat = options.seat ?? { name: 'rightbar', priority: -1 };
  const store = createRightbarStore(options.persistence);
  const rightbar: RightbarObservable = {
    getSnapshot: () => store.getSnapshot(),
    subscribe: (listener) => store.subscribe(listener),
  };
  const rightbarHooks = { hooks: { rightbar } };
  const track = createRightbarTrack(ctx.layout);
  const layoutPanels = (ctx.layout as typeof ctx.layout & { readonly panels?: DshLayoutPanels }).panels;
  let widthSeeded = false;
  let armed = false;
  let disposeColumn: (() => void) | undefined;
  let disposed = false;

  const seedWidthOnce = (): void => {
    if (widthSeeded || disposed) return;
    widthSeeded = true;
    seedRightbarWidth(layoutPanels);
  };

  const actions: RightbarActions = {
    openMarket: () => {
      if (!disposed) options.openMarket();
    },
    applyRightbar: (presentation) => {
      if (disposed) return;
      track.apply(presentation);
      if (presentation.shown) seedWidthOnce();
    },
    releaseRightbar: () => track.release(),
    toggleRightbar: () => {
      if (!disposed) store.toggleExpanded();
    },
    setExpanded: (expanded) => {
      if (!disposed) store.setExpanded(expanded);
    },
    openPanel: (step) => {
      if (!disposed) store.open(step);
    },
    goToPanel: (index) => {
      if (!disposed) store.goTo(index);
    },
    closeDetail: () => {
      if (!disposed) store.closeDetail();
    },
    buildModule: options.buildModule,
    reloadManifests: options.reloadManifests,
    units,
    manifestReads: options.manifestReads,
  };

  const armWorkbenchColumn = (): void => {
    if (armed || disposed) return;
    armed = true;
    disposeColumn = ctx.slots.inject(seat.name as never, () =>
      ctx.slots.register(
        {
          name: seat.name,
          priority: seat.priority,
          locale: LOCALE_NS,
          inject: () => ({
            ...actions,
            hooks: { rightbar, panelActive: createPanelActiveSource(ctx.layout.panelInfo) },
            units,
          }),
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
      track.release();
      store.setColumn('dsh');
      ctx.layout.closeRightbar();
      releaseWorkbenchColumn();
    },
    reclaimColumn: () => {
      store.setColumn('workbench');
      armWorkbenchColumn();
      store.setExpanded(true);
    },
  });

  const dshColumn = createDshColumnSource(() => borrow.open(), [
    ctx.layout.panelInfo,
    { subscribe: (listener) => official()?.mounted.subscribe(listener) ?? (() => undefined) },
    { subscribe: (listener) => store.subscribe(listener) },
  ]);

  const selectColumn = (column: RightbarColumn): void => {
    if (disposed) return;
    if (store.getSnapshot().column === column) {
      if (column === 'workbench') actions.toggleRightbar();
      else borrow.toggle();
      return;
    }
    if (column === 'workbench') borrow.back();
    else borrow.use();
  };

  const openLongTaskDetail = (unit: string, id: string): void => {
    if (disposed) return;
    borrow.back();
    store.openDetail(unit, id);
    store.setExpanded(true);
  };

  return {
    rightbar,
    rightbarHooks,
    actions,
    dshColumn,
    selectColumn,

    start() {
      if (disposed) return;
      setLongTaskNavigation({ openDetail: openLongTaskDetail, openWorkspace: options.openWorkspace });
      openBootLongTaskDetail();
      borrow.start();
      if (store.getSnapshot().column === 'workbench') armWorkbenchColumn();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      setLongTaskNavigation(null);
      borrow.dispose();
      track.dispose();
      releaseWorkbenchColumn();
      try {
        if (store.getSnapshot().column === 'workbench') ctx.layout.closeRightbar();
      } catch (error) {
        console.warn('[dsh-workbench] 卸载时收起右栏失败：', error);
      }
    },
  };
}
