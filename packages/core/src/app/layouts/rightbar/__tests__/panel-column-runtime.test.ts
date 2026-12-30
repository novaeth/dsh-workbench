import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY_RIGHTBAR, type DshClientContext } from '@dsh-workbench/shared';
import type { ClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { openLongTaskDetailOf, setLongTaskNavigation } from '@/shared/hooks/data/long-task-navigation';
import type { RightbarPersistence } from '../shell/store';
import { createPanelColumnRuntime, type PanelColumnRuntimeOptions } from '../runtime/panel-column-runtime';

function memoryPersistence() {
  const data = new Map<string, string>();
  const persistence: RightbarPersistence = {
    readFlag: (key, fallback) => {
      const value = data.get(key);
      return value === undefined ? fallback : value === 'true';
    },
    writeFlag: (key, value) => data.set(key, String(value)),
    readText: (key) => data.get(key) ?? null,
    writeText: (key, value) => {
      if (value === null) data.delete(key);
      else data.set(key, value);
    },
  };
  return { data, persistence };
}

function fixture(options: { persistence?: RightbarPersistence; official?: Record<string, unknown> } = {}) {
  const closeRightbar = vi.fn();
  const openRightbar = vi.fn();
  const selectPanel = vi.fn();
  const disposeColumn = vi.fn();
  const registered: Array<{ inject?: () => unknown }> = [];
  const panelInfo = {
    getSnapshot: () => ({ activePanelId: null }),
    subscribe: () => () => undefined,
  };
  const ctx = {
    layout: { closeRightbar, openRightbar, selectPanel, panelInfo },
    slots: {
      register: (registerOptions: { inject?: () => unknown }) => {
        registered.push(registerOptions);
        return { args: [registerOptions] };
      },
      inject: (_name: string, register: () => unknown) => {
        register();
        return disposeColumn;
      },
    },
    get: (name: string) => name === 'sidebarRight' ? options.official : undefined,
  } as unknown as DshClientContext;
  const runtimeOptions: PanelColumnRuntimeOptions = {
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
  };
  return { closeRightbar, openRightbar, disposeColumn, registered, runtimeOptions };
}

afterEach(() => {
  setLongTaskNavigation(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('面板列运行', () => {
  it('挂上右栏只注入一个 controller：动作与两只 hook 都从它身上拿', () => {
    const { runtimeOptions, registered } = fixture();
    const runtime = createPanelColumnRuntime(runtimeOptions);
    runtime.start();

    expect(registered).toHaveLength(1);
    expect(registered[0]?.inject?.()).toEqual({ rightbar: runtime.controller });
    runtime.dispose();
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
