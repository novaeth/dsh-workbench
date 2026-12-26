import { describe, expect, it } from 'vitest';
import type {
  DshContextMenus,
  DshMenuActionView,
  DshMenuResolution,
  DshObservable,
  WorkspaceView,
} from '@dsh-workbench/shared';
import { createWorkspaceMenu } from '../workspace-menu/workspace-menu';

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
  readonly selected: string[];
  readonly source: FakeStore<readonly DshMenuActionView[]>;
  readonly disposed: () => boolean;
}

function fakeResolution(actions: readonly DshMenuActionView[]): FakeResolution {
  const source = fakeStore(actions);
  const selected: string[] = [];
  let disposed = false;
  return {
    source,
    ready: Promise.resolve(),
    selected,
    select: (id) => {
      selected.push(id);
    },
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
const grouped: DshMenuActionView = {
  id: 'workspace.group/group',
  label: '更多',
  children: [{ id: 'workspace.group/group/copy', label: '复制路径' }],
};

function seatWith(resolution: FakeResolution) {
  const resolve = (): DshMenuResolution => resolution;
  const menus = { resolve } as unknown as DshContextMenus;
  return createWorkspaceMenu({ menus: () => menus });
}

describe('工作区菜单：模块自己开、自己选，删除交回工作台', () => {
  it('打开时用官方 target 形状 resolve，动作列表跟着 resolution 更新', () => {
    const resolution = fakeResolution([edit, deletion]);
    const seat = seatWith(resolution);
    seat.open(workspace, { point: { x: 10, y: 20 }, align: 'end', mode: 'toggle' });
    expect(seat.state.getSnapshot()).toMatchObject({
      workspaceId: 'w1',
      point: { x: 10, y: 20 },
      align: 'end',
      target: {
        kind: 'workspace',
        value: { workspaceId: 'w1', path: '/w/alpha', displayTitle: 'alpha' },
      },
    });
    expect(seat.state.getSnapshot().actions.map((action) => action.id)).toEqual([
      'workspace.edit/edit',
      'workspace.delete/delete',
    ]);
    resolution.source.set([edit]);
    expect(seat.state.getSnapshot().actions.map((action) => action.id)).toEqual([
      'workspace.edit/edit',
    ]);
  });

  it('再点同一工作区是关；其它工作区是换一份', () => {
    const resolution = fakeResolution([edit]);
    const seat = seatWith(resolution);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.state.getSnapshot().target).toBeNull();
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'open' });
    expect(seat.state.getSnapshot().target).not.toBeNull();
  });

  it('★ 官方动作仍走 resolution.select；只有删除那一项交回工作台、不调官方回调', () => {
    const resolution = fakeResolution([edit, deletion]);
    const seat = seatWith(resolution);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.select('workspace.edit/edit')).toEqual({ kind: 'menu', workspaceId: null });
    expect(resolution.selected).toEqual(['workspace.edit/edit']);
    expect(seat.state.getSnapshot().target).toBeNull();

    const second = fakeResolution([edit, deletion]);
    const seatB = seatWith(second);
    seatB.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seatB.select('workspace.delete/delete')).toEqual({ kind: 'delete', workspaceId: 'w1' });
    expect(second.selected).toEqual([]);
    expect(seatB.state.getSnapshot().target).toBeNull();
  });

  it('★ 按身份认删除，不按文案：别的动作文案写着删除也照常交回官方', () => {
    const labelled = { id: 'workspace.copy/copy', label: '删除工作区' };
    const resolution = fakeResolution([labelled]);
    const seat = seatWith(resolution);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.select('workspace.copy/copy').kind).toBe('menu');
    expect(resolution.selected).toEqual(['workspace.copy/copy']);
  });

  it('★ 子菜单里的动作也交回 resolution.select，并按官方组合 id 选', () => {
    const resolution = fakeResolution([grouped]);
    const seat = seatWith(resolution);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    expect(seat.select('workspace.group/group/copy')).toEqual({ kind: 'menu', workspaceId: null });
    expect(resolution.selected).toEqual(['workspace.group/group/copy']);
    expect(seat.state.getSnapshot().target).toBeNull();
  });

  it('关掉菜单会 dispose 这次 resolution，旧动作列表不再漏进新菜单', () => {
    const first = fakeResolution([edit]);
    const second = fakeResolution([deletion]);
    let call = 0;
    const menus = {
      resolve: () => (call++ === 0 ? first : second),
    } as unknown as DshContextMenus;
    const seat = createWorkspaceMenu({ menus: () => menus });
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    seat.close();
    expect(first.disposed()).toBe(true);
    expect(seat.state.getSnapshot().actions).toEqual([]);
    seat.open(workspace, { point: { x: 1, y: 2 }, align: 'end', mode: 'toggle' });
    first.source.set([edit, deletion]);
    expect(seat.state.getSnapshot().actions.map((action) => action.id)).toEqual([
      'workspace.delete/delete',
    ]);
  });
});
