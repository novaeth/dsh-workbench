import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { apply } from '../client';
import { entryIssues, resetEntryIssues } from '@/shared/hooks/runtime/entry-report';

interface Recorder {
  readonly injected: string[];
  readonly registered: string[];
  readonly cleanups: Map<string, () => void>;
  readonly openRightbar: ReturnType<typeof vi.fn>;
  readonly closeRightbar: ReturnType<typeof vi.fn>;
  rightbarInject?: () => Record<string, unknown>;
}

function fakeCtx(
  options: { throwOn?: string; withoutTriggerSource?: boolean } = {},
): { ctx: Parameters<typeof apply>[0]; seen: Recorder } {
  const openRightbar = vi.fn();
  const closeRightbar = vi.fn();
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
  const seen: Recorder = { injected: [], registered: [], cleanups: new Map(), openRightbar, closeRightbar };
  const noop = (): void => undefined;
  const unsubscribe = (): (() => void) => () => undefined;
  const base = {
    provide: () => () => undefined,
    effect: (fn: () => unknown, label?: string) => {
      const cleanup = fn();
      if (label !== undefined && typeof cleanup === 'function') seen.cleanups.set(label, cleanup as () => void);
      return () => undefined;
    },
    get: () => undefined,
    logger: { warn: noop },
    locale: {
      bind: () => (key: string) => key,
      register: () => () => undefined,
    },
    slots: {
      inject: (name: string, callback: () => unknown) => {
        if (name === options.throwOn) throw new Error(`槽 ${name} 在这一代 dsh 上不存在`);
        seen.injected.push(name);
        return callback();
      },
      register: (config: { name: string; inject?: () => Record<string, unknown> }) => {
        seen.registered.push(config.name);
        if (config.name === 'rightbar' && config.inject !== undefined) seen.rightbarInject = config.inject;
        return () => undefined;
      },
      entriesOfSlot: () => [],
      subscribe: unsubscribe,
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
    uiWorkspace: { startSession: noop, openWorkspace: noop, openSession: noop, pickDirectory: noop },
    workspaces: {
      list: { getSnapshot: () => ({ items: [] }), subscribe: unsubscribe },
      create: async () => undefined,
      rename: async () => undefined,
    },
    sessions: { list: { getSnapshot: () => ({ items: [] }), subscribe: unsubscribe } },
    remote: { session: {}, agentPresets: {} },
    inputTriggers: options.withoutTriggerSource === true ? {} : { registerSource: () => () => undefined },
    conversation: {},
    contextMenus: {},
    shortcuts: {},
  };
  return { ctx: base as unknown as Parameters<typeof apply>[0], seen };
}

describe('客户端入口：缺东西或一处抛错都不把 dsh 拖下水', () => {
  it('★ 左栏打开会话前先同步当前项目（跨工作区最近分组/搜索结果打开后看板跟过去）', () => {
    const source = readFileSync(new URL('../client.tsx', import.meta.url), 'utf8');
    expect(source).toContain('selectProjectForSession(ctx.workspaces.list.getSnapshot().items, sessionId);');
    expect(source.indexOf('selectProjectForSession(ctx.workspaces.list.getSnapshot().items, sessionId);')).toBeLessThan(
      source.indexOf('ctx.uiWorkspace.openSession(sessionId as SessionTarget);'),
    );
  });

  it('★ 正常环境：入口跑完、槽都注册上，没有任何跳过记录', () => {
    resetEntryIssues();
    const { ctx, seen } = fakeCtx();
    expect(() => apply(ctx)).not.toThrow();
    expect(entryIssues()).toEqual([]);
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(seen.injected).toContain('conversation.input.dock');
  });

  it('★ 一个座位在这一代 dsh 上没了：其余座位照常注册，入口不抛、只记一条跳过', () => {
    resetEntryIssues();
    const { ctx, seen } = fakeCtx({ throwOn: 'conversation.input.dock' });
    expect(() => apply(ctx)).not.toThrow();
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(seen.injected).not.toContain('conversation.input.dock');
    const messages = entryIssues().map((item) => item.message);
    expect(messages.some((text) => text.includes('客户端入口跳过：conversation.input.dock'))).toBe(true);
  });

  it('★ 某一代少了可选能力（输入触发源没登记口）：入口照样跑完，只记一条跳过', () => {
    resetEntryIssues();
    const { ctx, seen } = fakeCtx({ withoutTriggerSource: true });
    expect(() => apply(ctx)).not.toThrow();
    expect(entryIssues().map((item) => item.label)).toContain('context-chips');
    expect(seen.injected).toContain('conversation.approval.detail');
    expect(entryIssues().every((item) => item.message.startsWith('[dsh-workbench]'))).toBe(true);
  });

  it('★ 卸载时右栏要是我们开着的就收起：别给 dsh 留一条空轨', () => {
    resetEntryIssues();
    const { ctx, seen } = fakeCtx();
    apply(ctx);
    const cleanup = seen.cleanups.get('dsh-workbench: 卸载时收起工作台自己开着的右栏');
    expect(cleanup).toBeDefined();
    cleanup?.();
    expect(seen.closeRightbar).toHaveBeenCalledTimes(1);
  });

  it('★ 工作台占着右栏时，上游关掉轨道后按工作台展示重新撑开；交还后不再抢', async () => {
    resetEntryIssues();
    const { ctx, seen } = fakeCtx();
    apply(ctx);
    expect(seen.rightbarInject).toBeTypeOf('function');
    const injected = seen.rightbarInject?.() as {
      applyRightbar: (presentation: { shown: boolean; track: boolean; fullscreen: boolean }) => void;
      releaseRightbar: () => void;
    };

    injected.applyRightbar({ shown: true, track: true, fullscreen: false });
    expect(seen.openRightbar).toHaveBeenCalledTimes(1);

    ctx.layout.closeRightbar();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.openRightbar).toHaveBeenCalledTimes(2);
    expect(seen.openRightbar).toHaveBeenLastCalledWith(true, false);

    injected.releaseRightbar();
    ctx.layout.closeRightbar();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.openRightbar).toHaveBeenCalledTimes(2);
  });
});
