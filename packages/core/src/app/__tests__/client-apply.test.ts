import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { apply } from '../client';
import {
  createEntryReportRuntime,
  entryIssues,
  installEntryReportRuntime,
} from '@/shared/hooks/runtime/entry-report';

interface Recorder {
  readonly injected: string[];
  readonly registered: string[];
  readonly cleanups: Map<string, () => void>;
  readonly openRightbar: ReturnType<typeof vi.fn>;
  readonly closeRightbar: ReturnType<typeof vi.fn>;
  readonly startSession: ReturnType<typeof vi.fn>;
  readonly notify: ReturnType<typeof vi.fn>;
  readonly updateEnvironment: ReturnType<typeof vi.fn>;
  readonly rootHooks: Record<string, unknown>[];
  rightbarInject?: () => Record<string, unknown>;
}

function fakeCtx(
  options: {
    throwOn?: string;
    withoutTriggerSource?: boolean;
    items?: readonly Record<string, unknown>[];
    environments?: readonly Record<string, unknown>[];
  } = {},
): { ctx: Parameters<typeof apply>[0]; seen: Recorder } {
  const openRightbar = vi.fn();
  const closeRightbar = vi.fn();
  const startSession = vi.fn();
  const notify = vi.fn();
  const updateEnvironment = vi.fn();
  const rootHooks: Record<string, unknown>[] = [];
  const layoutListeners = new Set<() => void>();
  const layoutChanged = (): void => {
    for (const listener of [...layoutListeners]) listener();
  };
  openRightbar.mockImplementation(() => {
    layoutChanged();
  });
  closeRightbar.mockImplementation(() => {
    layoutChanged();
  });
  const seen: Recorder = {
    injected: [],
    registered: [],
    cleanups: new Map(),
    openRightbar,
    closeRightbar,
    startSession,
    notify,
    updateEnvironment,
    rootHooks,
  };
  const noop = (): void => undefined;
  const unsubscribe = (): (() => void) => () => undefined;
  const contextMenus = { notify };
  const base = {
    provide: () => () => undefined,
    effect: (fn: () => unknown, label?: string) => {
      const cleanup = fn();
      if (label !== undefined && typeof cleanup === 'function') seen.cleanups.set(label, cleanup as () => void);
      return () => undefined;
    },
    get: (name: string) => (name === 'contextMenus' ? contextMenus : undefined),
    logger: { warn: noop },
    locale: {
      bind: () => (key: string) => key,
      register: () => () => undefined,
    },
    slots: {
      inject: (name: string, callback: () => unknown) => {
        if (name === options.throwOn) throw new Error(`槽 ${name} 在这一代 dsh 上不存在`);
        seen.injected.push(name);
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
      register: (config: { name: string; inject?: () => Record<string, unknown> }) => {
        seen.registered.push(config.name);
        if (config.name === 'rightbar' && config.inject !== undefined) seen.rightbarInject = config.inject;
        return () => undefined;
      },
      entriesOfSlot: () => [],
      subscribe: unsubscribe,
      provideRoot: (contribution: { readonly hooks?: Record<string, unknown> }) => {
        rootHooks.push(contribution.hooks ?? {});
        return () => undefined;
      },
    },
    layout: {
      selectPanel: noop,
      toggleSidebar: noop,
      openRightbar,
      closeRightbar,
      panelInfo: {
        getSnapshot: () => ({ activePanelId: null }),
        subscribe: (listener: () => void) => {
          layoutListeners.add(listener);
          return () => layoutListeners.delete(listener);
        },
      },
    },
    uiWorkspace: { startSession, openWorkspace: noop, openSession: noop, pickDirectory: noop },
    workspaces: {
      list: { getSnapshot: () => ({ items: options.items ?? [] }), subscribe: unsubscribe },
      environments: { getSnapshot: () => options.environments ?? [], subscribe: unsubscribe },
      create: async () => undefined,
      rename: async () => undefined,
      updateEnvironment,
    },
    sessions: { list: { getSnapshot: () => ({ items: [] }), subscribe: unsubscribe } },
    remote: { session: {}, agentPresets: {} },
    inputTriggers: options.withoutTriggerSource === true ? {} : { registerSource: () => () => undefined },
    conversation: {},
    contextMenus,
    shortcuts: {},
  };
  return { ctx: base as unknown as Parameters<typeof apply>[0], seen };
}

describe('客户端入口：缺东西或一处抛错都不把 dsh 拖下水', () => {
  it('★ 打开会话只交给官方当前会话，不再另存项目', () => {
    const source = readFileSync(new URL('../client.tsx', import.meta.url), 'utf8');
    expect(source).not.toContain('selectProject');
    expect(source).not.toContain('dsh-workbench.project');
    expect(source).not.toContain('当前会话切换时选中项目跟着走');
    expect(source).toContain('assembleClientSlots(ctx)');
    expect(source).not.toContain('ctx.slots.register');
    const controller = readFileSync(new URL('../layouts/sidebar/sidebar-controller.ts', import.meta.url), 'utf8');
    expect(controller).toContain('ctx.uiWorkspace.openSession(sessionId as SessionTarget)');
  });

  it('★ 正常环境：入口跑完、槽都注册上，没有任何跳过记录', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx();
    expect(() => apply(ctx)).not.toThrow();
    expect(entryIssues()).toEqual([]);
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(seen.injected).toContain('conversation.input.dock');
  });

  it('★ 快照 adapter 的根 hook 交给槽：environments 与 workbenchWorkspaces', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx();
    apply(ctx);
    const hooks = Object.assign({}, ...seen.rootHooks);

    expect(hooks['environments']).toBeDefined();
    expect(hooks['workbenchWorkspaces']).toBeDefined();
  });

  it('★ 一个座位在这一代 dsh 上没了：其余座位照常注册，入口不抛、只记一条跳过', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx({ throwOn: 'conversation.input.dock' });
    expect(() => apply(ctx)).not.toThrow();
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(seen.injected).not.toContain('conversation.input.dock');
    const messages = entryIssues().map((item) => item.message);
    expect(messages.some((text) => text.includes('客户端入口跳过：conversation.input.dock'))).toBe(true);
  });

  it('★ 某一代少了可选能力（输入触发源没登记口）：入口照样跑完，只记一条跳过', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx({ withoutTriggerSource: true });
    expect(() => apply(ctx)).not.toThrow();
    expect(entryIssues().map((item) => item.label)).toContain('context-chips');
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(entryIssues().every((item) => item.message.startsWith('[dsh-workbench]'))).toBe(true);
  });

  it('★ 卸载时右栏要是我们开着的就收起：别给 dsh 留一条空轨', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx();
    apply(ctx);
    const cleanup = seen.cleanups.get('dsh-workbench: 卸载时收起工作台自己开着的右栏');
    expect(cleanup).toBeDefined();
    cleanup?.();
    expect(seen.closeRightbar).toHaveBeenCalledTimes(1);
  });

  it('★ 工作台占着右栏时，上游关掉轨道后按工作台展示重新撑开；交还后不再抢', async () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const { ctx, seen } = fakeCtx();
    apply(ctx);
    expect(seen.rightbarInject).toBeTypeOf('function');
    const injected = seen.rightbarInject?.() as {
      rightbar: {
        applyRightbar: (presentation: { shown: boolean; track: boolean; fullscreen: boolean }) => void;
        releaseRightbar: () => void;
      };
    };

    injected.rightbar.applyRightbar({ shown: true, track: true, fullscreen: false });
    expect(seen.openRightbar).toHaveBeenCalledTimes(1);

    ctx.layout.closeRightbar();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.openRightbar).toHaveBeenCalledTimes(2);
    expect(seen.openRightbar).toHaveBeenLastCalledWith(true, false);

    injected.rightbar.releaseRightbar();
    ctx.layout.closeRightbar();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.openRightbar).toHaveBeenCalledTimes(2);
  });

  it('★ 工坊目录只是次要文件夹：构建模块只提示设为同一工作区主文件夹，不启动会话也不改 environment', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const workshop = '/Users/you/.dsh/workbench/diy';
    const items = [
      {
        workspaceId: 'w1',
        defaultEnvironmentId: 'env-1',
        path: '/Users/you/project',
        title: '项目',
        sessionIds: [],
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const environments = [
      {
        environmentId: 'env-1',
        resources: [
          { kind: 'dir', path: '/Users/you/project' },
          { kind: 'dir', path: workshop },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const { ctx, seen } = fakeCtx({ items, environments });
    apply(ctx);
    const injected = seen.rightbarInject?.() as { rightbar: { buildModule: (prompt?: string) => void } };

    injected.rightbar.buildModule('做一个模块');

    expect(seen.startSession).not.toHaveBeenCalled();
    expect(seen.notify).toHaveBeenCalledWith('project.workshop.notMain', false);
    expect(seen.updateEnvironment).not.toHaveBeenCalled();
  });

  it('★ 工坊目录是主文件夹：构建模块照常带 DIY 预设启动会话', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const workshop = '/Users/you/.dsh/workbench/diy';
    const items = [
      {
        workspaceId: 'w1',
        defaultEnvironmentId: 'env-1',
        path: workshop,
        title: '工坊',
        sessionIds: [],
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const environments = [
      {
        environmentId: 'env-1',
        resources: [{ kind: 'dir', path: workshop }],
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const { ctx, seen } = fakeCtx({ items, environments });
    apply(ctx);
    const injected = seen.rightbarInject?.() as { rightbar: { buildModule: (prompt?: string) => void } };

    injected.rightbar.buildModule('做一个模块');

    expect(seen.startSession).toHaveBeenCalledWith('w1', {
      agentPreset: 'workbench-diy',
      prompt: '做一个模块',
      whenDraftExists: 'replace',
    });
    expect(seen.notify).not.toHaveBeenCalled();
    expect(seen.updateEnvironment).not.toHaveBeenCalled();
  });
});
