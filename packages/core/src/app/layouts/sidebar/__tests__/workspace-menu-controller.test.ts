import { describe, expect, it } from 'vitest';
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
    expect(seat.state.getSnapshot()).toEqual({ workspaceId: null, deleteTarget: null });
  });

  it('再点同一工作区是关；其它工作区是换一份', () => {
    const resolution = fakeResolution([edit, deletion]);
    const fake = fakeMenus(resolution);
    const seat = createWorkspaceMenu({ menus: () => fake.menus });

    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(fake.closed()).toBe(1);
    expect(fake.active.getSnapshot()).toBeNull();
    expect(seat.state.getSnapshot()).toEqual({ workspaceId: null, deleteTarget: null });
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
