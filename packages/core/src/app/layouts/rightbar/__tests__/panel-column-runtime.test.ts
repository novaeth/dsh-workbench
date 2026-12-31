import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY_RIGHTBAR, type DshClientContext } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { openLongTaskDetailOf, setLongTaskNavigation } from '@/shared/hooks/data/long-task-navigation';
import type { LocalSnapshotPersistence } from '@/shared/hooks/runtime/browser-prefs';
import { createPanelColumnRuntime, type PanelColumnRuntimeOptions } from '../runtime/panel-column-runtime';

function memoryPersistence() {
  const data = new Map<string, string>();
  const persistence: LocalSnapshotPersistence = {
    read: (key) => data.get(key) ?? null,
    write: (key, value) => {
      if (value === null) data.delete(key);
      else data.set(key, value);
    },
  };
  return { data, persistence };
}

function fixture(options: { persistence?: LocalSnapshotPersistence; official?: Record<string, unknown> } = {}) {
  const closeRightbar = vi.fn();
  const openRightbar = vi.fn();
  const selectPanel = vi.fn();
  const disposeColumn = vi.fn();
  const mounted: Array<{ seat: unknown; inject: () => Record<string, unknown>; component: unknown }> = [];
  const panelInfo = {
    getSnapshot: () => ({ activePanelId: null }),
    subscribe: () => () => undefined,
  };
  const ctx = {
    layout: { closeRightbar, openRightbar, selectPanel, panelInfo },
    get: (name: string) => name === 'sidebarRight' ? options.official : undefined,
  } as unknown as DshClientContext;
  const runtimeOptions: PanelColumnRuntimeOptions<{ readonly slot: string; readonly priority: number }> = {
    ctx,
    units: {} as ClientUnitRegistry,
    manifestReads: {
      snapshot: () => ({ manifests: [], installable: null, settled: false, problem: null }),
      subscribe: () => () => undefined,
      refresh: () => undefined,
    } as UnitManifests,
    buildModule: vi.fn(),
    reloadManifests: vi.fn(),
    openMarket: vi.fn(),
    openWorkspace: vi.fn(),
    persistence: options.persistence,
    seat: { slot: 'rightbar', priority: -1 },
    mountColumn: (seat, inject, component) => {
      mounted.push({ seat, inject, component });
      return disposeColumn;
    },
  };
  return { closeRightbar, openRightbar, disposeColumn, mounted, runtimeOptions };
}

afterEach(() => {
  setLongTaskNavigation(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('面板列运行', () => {
  it('挂上右栏经座位给的 mountColumn：座位从表里传入，注入只交一个 controller', () => {
    const { runtimeOptions, mounted, disposeColumn } = fixture();
    const runtime = createPanelColumnRuntime(runtimeOptions);
    runtime.start();

    expect(mounted).toHaveLength(1);
    expect(mounted[0]?.seat).toEqual({ slot: 'rightbar', priority: -1 });
    expect(mounted[0]?.inject()).toEqual({ rightbar: runtime.controller });
    expect(mounted[0]?.component).toBeTypeOf('function');
    runtime.dispose();
    expect(disposeColumn).toHaveBeenCalled();
  });

  it('从长任务入口回到工作台列并展开详情，清理后入口不再写状态', () => {
    const { runtimeOptions } = fixture();
    const runtime = createPanelColumnRuntime(runtimeOptions);
    runtime.start();

    openLongTaskDetailOf('unit-demo', 'task-1');

    expect(runtime.controller.store.getSnapshot().column).toBe('workbench');
    expect(runtime.controller.store.getSnapshot().expanded).toBe(true);
    expect(runtime.controller.store.getSnapshot().detail).toEqual({ unit: 'unit-demo', id: 'task-1' });

    runtime.dispose();
    openLongTaskDetailOf('unit-demo', 'task-2');
    expect(runtime.controller.store.getSnapshot().detail).toEqual({ unit: 'unit-demo', id: 'task-1' });
  });

  it('借道后回到工作台会取消待打开动作', () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { querySelector: () => null });
    const toggleExpanded = vi.fn();
    const official = {
      mounted: { getSnapshot: () => undefined, subscribe: () => () => undefined },
      isExpanded: () => false,
      toggleExpanded,
    };
    const { runtimeOptions } = fixture({ official });
    const runtime = createPanelColumnRuntime(runtimeOptions);
    runtime.start();

    runtime.selectColumn('dsh');
    expect(runtime.controller.store.getSnapshot().column).toBe('dsh');
    runtime.selectColumn('workbench');
    vi.advanceTimersByTime(200);

    expect(runtime.controller.store.getSnapshot().column).toBe('workbench');
    expect(runtime.controller.store.getSnapshot().expanded).toBe(true);
    expect(toggleExpanded).not.toHaveBeenCalled();
    runtime.dispose();
  });

  it('重新创建实例只恢复持久状态，不继承临时详情', () => {
    const { data, persistence } = memoryPersistence();
    const first = createPanelColumnRuntime(fixture({ persistence }).runtimeOptions);
    first.start();
    openLongTaskDetailOf('unit-demo', 'task-old');
    first.controller.store.setExpanded(false);
    first.dispose();

    const second = createPanelColumnRuntime(fixture({ persistence }).runtimeOptions);

    expect(data.get(STORAGE_KEY_RIGHTBAR)).toBe('false');
    expect(second.controller.store.getSnapshot().expanded).toBe(false);
    expect(second.controller.store.getSnapshot().trail).toEqual([{ kind: 'board' }]);
    expect(second.controller.store.getSnapshot().detail).toBeNull();
    second.dispose();
  });
});
