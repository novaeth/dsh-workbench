import { describe, expect, it } from 'vitest';
import { CLIENT_SEATS, assembleClientSlots } from '../slots';
import { assembleMarketSeats } from '../slots-market';
import { assembleSidebarSeats } from '../slots-sidebar';
import { assembleWorkbenchSeats } from '../slots-workbench';
import { assembleGateSeats } from '../slots-gate';
import { createClientUnitRegistry } from '@/kernel/client/registry';
import type { UnitManifests } from '@/kernel/client/unit-manifests';
import { createWorkspaceSnapshotAdapter } from '@/shared/api/workspace-snapshot';

interface RegisteredSeat {
  readonly name: string;
  readonly id?: string;
  readonly key?: string;
  readonly order?: number;
  readonly priority?: number;
  readonly locale?: string;
  readonly inject?: unknown;
  readonly label?: unknown;
  readonly children?: unknown;
}

function harness() {
  const injected: string[] = [];
  const registered: RegisteredSeat[] = [];
  const factories: string[] = [];
  const effects: string[] = [];
  const noop = (): void => undefined;
  const unsubscribe = (): (() => void) => () => undefined;
  const contextMenus = {
    notify: noop,
    active: { getSnapshot: () => null, subscribe: unsubscribe },
    opener: { getSnapshot: () => null, subscribe: unsubscribe },
  };
  const services: Record<string, unknown> = { contextMenus };
  const ctx = {
    provide: () => () => undefined,
    effect: (fn: () => unknown, label?: string) => {
      if (label !== undefined) effects.push(label);
      const cleanup = fn();
      return typeof cleanup === 'function' ? cleanup : () => undefined;
    },
    get: (name: string) => services[name],
    logger: { warn: noop, error: noop },
    locale: {
      bind: () => (key: string) => key,
      register: () => () => undefined,
      resolveText: (text: { readonly zh: string }) => text.zh,
    },
    slots: {
      inject: (name: string, callback: () => unknown) => {
        injected.push(name);
        const result = callback();
        if (typeof result === 'function') return result as () => void;
        if (result !== null && typeof result === 'object' && Symbol.iterator in result) {
          const disposers = [...(result as Iterable<() => void>)];
          return () => {
            for (const dispose of [...disposers].reverse()) dispose();
          };
        }
        return () => undefined;
      },
      register: (config: RegisteredSeat) => {
        registered.push(config);
        return () => undefined;
      },
      registerFactory: (config: { readonly name: string }) => {
        factories.push(config.name);
        return () => undefined;
      },
      entriesOfSlot: () => [],
      subscribe: unsubscribe,
      provideRoot: () => () => undefined,
    },
    layout: {
      selectPanel: noop,
      toggleSidebar: noop,
      openRightbar: noop,
      closeRightbar: noop,
      panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: unsubscribe },
    },
    uiWorkspace: { startSession: noop, openWorkspace: noop, openSession: noop, pickDirectory: noop },
    workspaces: {
      list: { getSnapshot: () => ({ items: [] }), subscribe: unsubscribe },
      environments: { getSnapshot: () => [], subscribe: unsubscribe },
      create: async () => undefined,
      rename: async () => undefined,
      updateEnvironment: noop,
    },
    sessions: { list: { getSnapshot: () => ({ items: [] }), subscribe: unsubscribe } },
    remote: { session: {}, agentPresets: {} },
    inputTriggers: { registerSource: () => () => undefined },
    conversation: {},
    shortcuts: { catalog: { getSnapshot: () => [], subscribe: unsubscribe } },
  } as unknown as Parameters<typeof assembleClientSlots>[0];
  return { ctx, injected, registered, factories, effects };
}

function findSeat(registered: readonly RegisteredSeat[], name: string, id?: string): RegisteredSeat {
  const found = registered.find((one) => one.name === name && (id === undefined || one.id === id));
  if (found === undefined) throw new Error(`missing registration: ${name} ${id ?? ''}`);
  return found;
}

describe('浏览器侧槽位元数据表', () => {
  it('★ 座位表写清槽名、顺序与边界：sidebar / children / factories / leading / long-task / market / footer / settings / rightbar / conversation', () => {
    expect(CLIENT_SEATS).toEqual([
      { slot: 'sidebar', priority: -1, locale: 'workbench' },
      { slot: 'sidebar.panel.icon' },
      { slot: 'sidebar.panel.trailing' },
      { slot: 'shell.leading', priority: 1, locale: 'workbench' },
      {
        slot: 'sidebar.session.row.leading',
        id: 'long-task',
        order: 50,
        locale: 'workbench',
      },
      {
        slot: 'sidebar.session.row.hover',
        id: 'long-task',
        order: 50,
        locale: 'workbench',
      },
      { slot: 'sidebar.panellist', id: 'workbench-market', order: 30, locale: 'workbench' },
      { slot: 'main', key: 'workbench-market', locale: 'workbench' },
      { slot: 'sidebar.footer.action', id: 'workbench-long-task', order: 5, locale: 'workbench' },
      { slot: 'sidebar.footer.action', id: 'workbench-debug', order: 10, locale: 'workbench' },
      { slot: 'settings.section', id: 'workbench-settings', order: 40, locale: 'workbench' },
      { slot: 'settings.section.icon', id: 'workbench-settings' },
      { slot: 'rightbar', priority: -1, locale: 'workbench' },
      { slot: 'conversation.approval.detail', priority: -1, locale: 'workbench' },
      { slot: 'conversation.input.dock', id: 'workbench-flow', order: 10, locale: 'workbench' },
      {
        slot: 'conversation.session.header.corner',
        priority: -1,
        locale: 'workbench',
      },
    ]);
  });
});

describe('装配入口：座位都经同一个入口按表注册', () => {
  it('★ 每个座位带着表里的槽名 / 顺序 / 注入 / 边界注册；调试底部格不注入', () => {
    const { ctx, injected, registered, factories } = harness();
    assembleClientSlots(ctx);

    for (const slot of [
      'shell.leading',
      'sidebar.session.row.leading',
      'sidebar.session.row.hover',
      'sidebar.panellist',
      'main',
      'sidebar.footer.action',
      'settings.section',
      'settings.section.icon',
      'rightbar',
      'conversation.approval.detail',
      'conversation.input.dock',
      'conversation.session.header.corner',
    ]) {
      expect(injected, slot).toContain(slot);
    }

    expect(findSeat(registered, 'shell.leading')).toMatchObject({ priority: 1, locale: 'workbench' });
    expect(findSeat(registered, 'shell.leading').inject).toBeTypeOf('function');
    expect(findSeat(registered, 'sidebar.session.row.leading', 'long-task')).toMatchObject({
      order: 50,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.session.row.hover', 'long-task')).toMatchObject({
      order: 50,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.panellist', 'workbench-market')).toMatchObject({
      order: 30,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.panellist', 'workbench-market').inject).toBeUndefined();
    expect(findSeat(registered, 'main')).toMatchObject({
      key: 'workbench-market',
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.footer.action', 'workbench-long-task')).toMatchObject({
      order: 5,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.footer.action', 'workbench-long-task').inject).toBeUndefined();
    expect(findSeat(registered, 'sidebar.footer.action', 'workbench-debug')).toMatchObject({
      order: 10,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'sidebar.footer.action', 'workbench-debug').inject).toBeUndefined();
    expect(findSeat(registered, 'settings.section', 'workbench-settings')).toMatchObject({
      order: 40,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'settings.section', 'workbench-settings').inject).toBeTypeOf('function');
    expect(findSeat(registered, 'settings.section.icon', 'workbench-settings').locale).toBeUndefined();
    expect(findSeat(registered, 'rightbar')).toMatchObject({ priority: -1, locale: 'workbench' });
    expect(findSeat(registered, 'rightbar').inject).toBeTypeOf('function');
    expect(findSeat(registered, 'conversation.approval.detail')).toMatchObject({
      priority: -1,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'conversation.approval.detail').inject).toBeTypeOf('function');
    expect(findSeat(registered, 'conversation.input.dock', 'workbench-flow')).toMatchObject({
      order: 10,
      locale: 'workbench',
    });
    expect(findSeat(registered, 'conversation.input.dock', 'workbench-flow').inject).toBeTypeOf('function');
    expect(findSeat(registered, 'conversation.session.header.corner').inject).toBeTypeOf('function');
    expect(factories).toEqual([]);
  });
});

function fakeManifests(): UnitManifests {
  return {
    snapshot: () => ({ manifests: [], installable: null, settled: true, problem: null }),
    subscribe: () => () => undefined,
    refresh: () => undefined,
  };
}

describe('按域子装配：每个域可单独构造并产出自己的产物', () => {
  it('assembleMarketSeats：建面板列、注册市场与对话列座位、启动市场动作运行时', () => {
    const { ctx, injected, registered, effects } = harness();
    const manifestReads = fakeManifests();
    const units = createClientUnitRegistry({ manifests: manifestReads });
    const workspaceSnapshots = createWorkspaceSnapshotAdapter({
      workspaces: ctx.workspaces.list,
      environments: ctx.workspaces.environments,
      read: async () => undefined,
    });
    const seats = assembleMarketSeats({
      ctx,
      units,
      manifestReads,
      workspaceSnapshots,
      buildModule: () => undefined,
    });
    expect(seats.panelColumn.start).toBeTypeOf('function');
    expect(seats.marketAction.start).toBeTypeOf('function');
    for (const slot of [
      'rightbar',
      'sidebar.panellist',
      'main',
      'conversation.approval.detail',
      'conversation.input.dock',
      'conversation.session.header.corner',
    ]) {
      expect(injected, slot).toContain(slot);
    }
    expect(findSeat(registered, 'main')).toMatchObject({ key: 'workbench-market' });
    expect(effects).toContain('dsh-workbench: market auto check');
    expect(effects).toContain('dsh-workbench: market action runtime');
    workspaceSnapshots.dispose();
  });

  it('assembleSidebarSeats：注册侧栏与左上角座位，挂上标题与预设两个 effect', () => {
    const { ctx, injected, registered, effects } = harness();
    const workspaceSnapshots = createWorkspaceSnapshotAdapter({
      workspaces: ctx.workspaces.list,
      environments: ctx.workspaces.environments,
      read: async () => undefined,
    });
    let started = 0;
    assembleSidebarSeats({
      ctx,
      workspaceSnapshots,
      startSessionIn: () => {
        started += 1;
      },
      workshopOf: () => null,
    });
    for (const slot of ['shell.leading', 'sidebar.session.row.leading', 'sidebar.session.row.hover']) {
      expect(injected, slot).toContain(slot);
    }
    const leading = findSeat(registered, 'shell.leading');
    const inject = leading.inject as () => { readonly startSession: () => void };
    inject().startSession();
    expect(started).toBe(1);
    expect(effects).toContain('dsh-workbench: 工坊那一行的旧名字换成新名字');
    expect(effects).toContain('dsh-workbench: dsh 自己起的工坊空白会话补上 DIY 模式');
    workspaceSnapshots.dispose();
  });

  it('assembleWorkbenchSeats：装引用源、底部动作与工作台设置座位', () => {
    const { ctx, injected, registered, effects } = harness();
    assembleWorkbenchSeats({ ctx, sessionNow: () => undefined });
    expect(injected).toContain('sidebar.footer.action');
    expect(injected).toContain('settings.section');
    expect(injected).toContain('settings.section.icon');
    expect(findSeat(registered, 'sidebar.footer.action', 'workbench-long-task')).toMatchObject({ order: 5 });
    expect(findSeat(registered, 'settings.section', 'workbench-settings')).toMatchObject({ order: 40 });
    expect(effects).toContain('dsh-workbench: 对话引用源卸载后复位');
  });

  it('assembleGateSeats：启动体检门建成后挂上清理 effect', () => {
    const { ctx, effects } = harness();
    assembleGateSeats({ ctx });
    expect(effects).toContain('dsh-workbench: env gate');
  });
});
