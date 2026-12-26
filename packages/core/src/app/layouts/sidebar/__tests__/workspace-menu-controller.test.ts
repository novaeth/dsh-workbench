import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DshContextMenus,
  DshContextMenuTarget,
  DshMenuActionView,
  DshMenuPoint,
  DshMenuResolution,
  DshObservable,
  WorkspaceView,
} from '@dsh-workbench/shared';
import {
  createWorkspaceMenu,
  deleteTargetOf,
  matchesWorkspaceDeleteRow,
  workspaceMenuExternalTrigger,
} from '../workspace-menu/workspace-menu';

interface FakeStore<T> extends DshObservable<T> {
  set(next: T): void;
}

function fakeStore<T>(initial: T): FakeStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => value,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(next) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

interface FakeResolution extends DshMenuResolution {
  readonly source: FakeStore<readonly DshMenuActionView[]>;
  readonly disposed: () => boolean;
}

function fakeResolution(actions: readonly DshMenuActionView[]): FakeResolution {
  const source = fakeStore(actions);
  let disposed = false;
  return {
    source,
    ready: Promise.resolve(),
    select: () => {},
    dispose: () => {
      disposed = true;
    },
    disposed: () => disposed,
  };
}

const workspace: WorkspaceView = {
  workspaceId: 'w1',
  defaultEnvironmentId: 'env',
  path: '/w/alpha',
  title: '',
  sessionIds: [],
  createdAt: 0,
  updatedAt: 0,
};

const deletion: DshMenuActionView = {
  id: 'workspace.delete/delete',
  label: '删除工作区',
  danger: true,
  separatorBefore: true,
};
const edit: DshMenuActionView = { id: 'workspace.edit/edit', label: '编辑项目' };

class FakeElement {
  textContent: string;
  parentMenu: FakeElement | null = null;
  menuRows: FakeElement[] = [];

  constructor(textContent: string) {
    this.textContent = textContent;
  }

  closest(selector: string): FakeElement | null {
    if (selector === 'button[role="menuitem"]') return this;
    if (selector === '[role="menu"][data-context-menu]') return this.parentMenu;
    return null;
  }

  querySelectorAll(): FakeElement[] {
    return this.menuRows;
  }
}

function fakeDocument() {
  let click: ((event: MouseEvent) => void) | null = null;
  let pointerdown: ((event: Event) => void) | null = null;
  return {
    document: {
      addEventListener: (type: string, listener: (event: Event) => void) => {
        if (type === 'click') click = listener as (event: MouseEvent) => void;
        if (type === 'pointerdown') pointerdown = listener;
      },
      removeEventListener: (type: string) => {
        if (type === 'click') click = null;
        if (type === 'pointerdown') pointerdown = null;
      },
    } as unknown as Document,
    fire: (event: MouseEvent) => click?.(event),
    pointerDown: () => pointerdown?.({} as Event),
  };
}

function deleteClick(row: FakeElement): { event: MouseEvent; prevent: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } {
  const prevent = vi.fn();
  const stop = vi.fn();
  const event = {
    target: row,
    preventDefault: prevent,
    stopImmediatePropagation: stop,
  } as unknown as MouseEvent;
  return { event, prevent, stop };
}

function menuRows(deleteRow: FakeElement, otherRow: FakeElement): FakeElement {
  const menu = new FakeElement('');
  otherRow.parentMenu = menu;
  deleteRow.parentMenu = menu;
  menu.menuRows = [otherRow, deleteRow];
  return menu;
}

function fakeMenus(resolution: FakeResolution) {
  const active = fakeStore<DshContextMenuTarget | null>(null);
  const opened: Array<{ target: DshContextMenuTarget; point: DshMenuPoint }> = [];
  const resolvedTargets: DshContextMenuTarget[] = [];
  let closed = 0;
  const menus = {
    active,
    open: (target: DshContextMenuTarget, point: DshMenuPoint) => {
      opened.push({ target, point });
      active.set(target);
    },
    close: () => {
      closed += 1;
      active.set(null);
    },
    resolve: (target: DshContextMenuTarget) => {
      resolvedTargets.push(target);
      return resolution;
    },
  } as unknown as DshContextMenus;
  return { menus, active, opened, resolvedTargets, closed: () => closed };
}

describe('工作区菜单：打开仍走官方，动作视图只拿来认删除项', () => {
  it('打开时把官方 target 与坐标交给 contextMenus.open，并从 resolve 的动作视图映射删除项', () => {
    const resolution = fakeResolution([edit, deletion]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });

    seat.open(workspace, { point: { x: 10, y: 20 }, align: 'end', mode: 'toggle' });

    expect(fake.opened).toEqual([
      {
        target: {
          kind: 'workspace',
          value: { workspaceId: 'w1', path: '/w/alpha', displayTitle: 'alpha' },
        },
        point: { x: 10, y: 20 },
      },
    ]);
    expect(fake.resolvedTargets).toEqual([fake.opened[0]?.target]);
    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: 'w1',
      deleteTarget: { label: '删除工作区', index: 1 },
      deleteRequest: null,
      pickerClose: 0,
    });
  });

  it('★ 按动作 id 认删除，不按文案；同名动作不会顶替它', () => {
    const decoy: DshMenuActionView = { id: 'workspace.copy/copy', label: '删除工作区' };
    const resolution = fakeResolution([decoy, deletion]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });

    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });

    expect(seat.state.getSnapshot().deleteTarget).toEqual({ label: '删除工作区', index: 1 });
  });

  it('★ afterContent 的动作不占主菜单序号', () => {
    const footer: DshMenuActionView = {
      id: 'workspace.footer/footer',
      label: '删除工作区',
      afterContent: true,
    };
    expect(deleteTargetOf([footer, edit, deletion])).toEqual({ label: '删除工作区', index: 1 });
  });

  it('动作视图更新时删除项跟着更新，关掉菜单会 dispose 这次 resolution', () => {
    const resolution = fakeResolution([edit]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });

    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.state.getSnapshot().deleteTarget).toBeNull();
    resolution.source.set([edit, deletion]);
    expect(seat.state.getSnapshot().deleteTarget).toEqual({ label: '删除工作区', index: 1 });
    fake.active.set(null);
    expect(resolution.disposed()).toBe(true);
    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: null,
      pickerClose: 1,
    });
  });

  it('再点同一工作区是关；其它工作区是换一份', () => {
    const resolution = fakeResolution([edit, deletion]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });

    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(fake.closed()).toBe(1);
    expect(fake.active.getSnapshot()).toBeNull();
    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: null,
      pickerClose: 1,
    });
  });

  it('★ 删除点击要同时对上序号与标签，别的项点不中', () => {
    const decoy = { textContent: '删除工作区' } as unknown as Element;
    const row = { textContent: '删除工作区 Delete' } as unknown as Element;
    const rows = [decoy, row];

    expect(matchesWorkspaceDeleteRow(rows, row, { label: '删除工作区', index: 1 })).toBe(true);
    expect(matchesWorkspaceDeleteRow(rows, decoy, { label: '删除工作区', index: 1 })).toBe(false);
    expect(matchesWorkspaceDeleteRow(rows, row, { label: '删除工作区', index: 0 })).toBe(false);
    expect(matchesWorkspaceDeleteRow(rows, row, { label: '别的动作', index: 1 })).toBe(false);
  });
});

describe('工作区菜单：删除点击由控制器截住，确认交给对话框', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function seatWithClick(resolution: FakeResolution, canDelete = true) {
    vi.stubGlobal('Element', FakeElement);
    const fake = fakeMenus(resolution);
    const doc = fakeDocument();
    const seat = createWorkspaceMenu({
      menus: () => fake.menus,
      document: doc.document,
      workspaceOf: (workspaceId) => (workspaceId === workspace.workspaceId ? workspace : undefined),
      canDelete: () => canDelete,
    });
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    return { fake, doc, seat };
  }

  it('★ 点中匹配的删除项：截住官方点击、关菜单，并把待删工作区交给对话框', () => {
    const resolution = fakeResolution([edit, deletion]);
    const { fake, doc, seat } = seatWithClick(resolution);
    const deleteRow = new FakeElement('删除工作区');
    const otherRow = new FakeElement('编辑项目');
    menuRows(deleteRow, otherRow);
    const { event, prevent, stop } = deleteClick(deleteRow);

    doc.fire(event);

    expect(prevent).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(fake.closed()).toBe(1);
    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: workspace,
      pickerClose: 1,
    });
    seat.dismissDelete();
    expect(seat.state.getSnapshot().deleteRequest).toBeNull();
  });

  it('★ 点别的项不拦，仍走官方回调', () => {
    const resolution = fakeResolution([edit, deletion]);
    const { fake, doc, seat } = seatWithClick(resolution);
    const deleteRow = new FakeElement('删除工作区');
    const otherRow = new FakeElement('编辑项目');
    menuRows(deleteRow, otherRow);
    const { event, prevent, stop } = deleteClick(otherRow);

    doc.fire(event);

    expect(prevent).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    expect(fake.closed()).toBe(0);
    expect(seat.state.getSnapshot().workspaceId).toBe('w1');
    expect(seat.state.getSnapshot().deleteRequest).toBeNull();
  });

  it('★ 没有删除权限：照样截住官方动作，但不打开确认框', () => {
    const resolution = fakeResolution([edit, deletion]);
    const { doc, seat } = seatWithClick(resolution, false);
    const deleteRow = new FakeElement('删除工作区');
    const otherRow = new FakeElement('编辑项目');
    menuRows(deleteRow, otherRow);
    const { event, prevent } = deleteClick(deleteRow);

    doc.fire(event);

    expect(prevent).toHaveBeenCalledTimes(1);
    expect(seat.state.getSnapshot().deleteRequest).toBeNull();
  });

  it('★ 关掉菜单只收菜单状态，待确认的删除请求留到对话框自己关', () => {
    const resolution = fakeResolution([edit, deletion]);
    const { fake, doc, seat } = seatWithClick(resolution);
    const deleteRow = new FakeElement('删除工作区');
    const otherRow = new FakeElement('编辑项目');
    menuRows(deleteRow, otherRow);
    doc.fire(deleteClick(deleteRow).event);

    fake.active.set(null);

    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: workspace,
      pickerClose: 1,
    });
    seat.dismissDelete();
    expect(seat.state.getSnapshot().deleteRequest).toBeNull();
  });
});

describe('工作区菜单：指针在 picker 内的时间序由控制器判定', () => {
  function seatWithPointer() {
    const resolution = fakeResolution([edit, deletion]);
    const fake = fakeMenus(resolution);
    const doc = fakeDocument();
    const seat = createWorkspaceMenu({ menus: () => fake.menus, document: doc.document });
    return { fake, doc, seat };
  }

  function opened() {
    const ctx = seatWithPointer();
    ctx.seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    return ctx;
  }

  it('★ 指针按在 picker 内关掉菜单：picker 不跟着收', () => {
    const { fake, doc, seat } = opened();
    doc.pointerDown();
    seat.markPointerInPicker();
    fake.active.set(null);
    expect(seat.state.getSnapshot()).toEqual({
      workspaceId: null,
      deleteTarget: null,
      deleteRequest: null,
      pickerClose: 0,
    });
  });

  it('★ 指针按在 picker 外关掉菜单：picker 收一次', () => {
    const { fake, doc, seat } = opened();
    doc.pointerDown();
    fake.active.set(null);
    expect(seat.state.getSnapshot().pickerClose).toBe(1);
  });

  it('★ 再点同一个三点收起菜单：指针在 picker 内，picker 不收', () => {
    const { doc, seat } = opened();
    doc.pointerDown();
    seat.markPointerInPicker();
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.state.getSnapshot().workspaceId).toBeNull();
    expect(seat.state.getSnapshot().pickerClose).toBe(0);
  });

  it('★ 指针按下位置每次都重算：先按在 picker 内，后来按在外面，关菜单仍要收起', () => {
    const { fake, doc, seat } = opened();
    doc.pointerDown();
    seat.markPointerInPicker();
    doc.pointerDown();
    fake.active.set(null);
    expect(seat.state.getSnapshot().pickerClose).toBe(1);
  });

  it('★ 菜单开着时先按过 picker 不算：以收起前最近一次按下为准', () => {
    const { fake, doc, seat } = opened();
    doc.pointerDown();
    seat.markPointerInPicker();
    fake.active.set(null);
    expect(seat.state.getSnapshot().pickerClose).toBe(0);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    doc.pointerDown();
    fake.active.set(null);
    expect(seat.state.getSnapshot().pickerClose).toBe(1);
  });
});

describe('工作区菜单：picker 把官方菜单里的节点认作内部动作', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('★ 菜单开着且节点在官方菜单里才算内部；菜单没开或节点在外都不算', () => {
    vi.stubGlobal('Element', FakeElement);
    const resolution = fakeResolution([edit, deletion]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });
    const deleteRow = new FakeElement('删除工作区');
    const otherRow = new FakeElement('编辑项目');
    menuRows(deleteRow, otherRow);
    expect(workspaceMenuExternalTrigger(seat.state.getSnapshot(), deleteRow as unknown as Node)).toBe(false);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    const opened = seat.state.getSnapshot();
    expect(workspaceMenuExternalTrigger(opened, deleteRow as unknown as Node)).toBe(true);
    expect(workspaceMenuExternalTrigger(opened, new FakeElement('外面') as unknown as Node)).toBe(false);
    expect(workspaceMenuExternalTrigger(opened, {} as Node)).toBe(false);
  });
});
