import { describe, expect, it, vi } from 'vitest';
import type { DshClientContext, Translate } from '@dsh-workbench/shared';
import {
  createEntryReportRuntime,
  entryIssues,
  installEntryReportRuntime,
} from '@/shared/hooks/runtime/entry-report';
import { mountColumn, mountSeat, seatOf } from '../seat-table';

const Inner = (props: { readonly t?: Translate }): null => (void props, null);
const Other = (): null => null;

function harness(inject?: (name: string, callback: () => unknown) => unknown) {
  const order: string[] = [];
  const disposed: string[] = [];
  const registered: { config: Record<string, unknown>; component: unknown }[] = [];
  const factories: { config: Record<string, unknown>; component: unknown }[] = [];
  const defaults = (_injected: string, callback: () => unknown) => {
    const result = callback();
    if (typeof result === 'function') return result as () => void;
    if (result !== null && typeof result === 'object' && Symbol.iterator in result) {
      const disposers = [...(result as Iterable<() => void>)];
      return () => {
        for (const dispose of [...disposers].reverse()) dispose();
      };
    }
    return () => undefined;
  };
  const ctx = {
    slots: {
      inject: (name: string, callback: () => unknown) => {
        order.push(`inject:${name}`);
        return (inject ?? defaults)(name, callback);
      },
      register: (config: Record<string, unknown>, component: unknown) => {
        order.push(`register:${String(config.name)}${String(config.id ?? '') === '' ? '' : `:${String(config.id)}`}`);
        registered.push({ config, component });
        return () => {
          disposed.push(`seat:${String(config.name)}`);
        };
      },
      registerFactory: (config: Record<string, unknown>, component: unknown) => {
        order.push(`factory:${String(config.name)}`);
        factories.push({ config, component });
        return () => {
          disposed.push(`factory:${String(config.name)}`);
        };
      },
    },
  } as unknown as DshClientContext;
  return { ctx, order, disposed, registered, factories };
}

describe('mountSeat：座位装配只走这一处', () => {
  it('★ 按表登记：规格拷进注册项，extra 叠在上面，组件包进以槽名为标签的边界', () => {
    const { ctx, registered } = harness();
    const spec = seatOf('shell.leading');
    mountSeat(ctx, spec, { inject: () => ({ toggleSidebar: () => undefined }) }, Inner);
    expect(registered).toHaveLength(1);
    const { config, component } = registered[0]!;
    expect(config).toMatchObject({ name: 'shell.leading', priority: 1, locale: 'workbench' });
    expect(config.inject).toBeTypeOf('function');
    const element = (component as (props: object) => unknown)({ t: ((key: string) => key) as Translate }) as {
      readonly props?: Record<string, unknown>;
    };
    expect(element.props?.label).toBe('shell.leading');
  });

  it('★ 随座工厂先挂，再挂座位本身', () => {
    const { ctx, order, registered, factories } = harness();
    mountSeat(ctx, seatOf('sidebar'), { children: {} }, Inner, [
      { options: { name: 'sidebar.panel.icon', scope: 'root' }, component: Other },
      { options: { name: 'sidebar.panel.trailing', scope: 'root' }, component: Other },
    ]);
    expect(order).toEqual([
      'inject:sidebar',
      'factory:sidebar.panel.icon',
      'factory:sidebar.panel.trailing',
      'register:sidebar',
    ]);
    expect(factories.map((one) => one.config.name)).toEqual(['sidebar.panel.icon', 'sidebar.panel.trailing']);
    expect(registered).toHaveLength(1);
  });

  it('★ 返回的清理把工厂与座位一起退掉（逆序）', () => {
    const { ctx, disposed } = harness();
    const dispose = mountSeat(ctx, seatOf('sidebar'), {}, Inner, [
      { options: { name: 'sidebar.panel.icon', scope: 'root' }, component: Other },
    ]);
    dispose();
    expect(disposed).toEqual(['seat:sidebar', 'factory:sidebar.panel.icon']);
  });

  it('★ 槽不存在时吞进入口问题清单，不往上抛；清理仍可安全调用', () => {
    installEntryReportRuntime(createEntryReportRuntime());
    const fail = vi.fn(() => {
      throw new Error('no such slot');
    });
    const { ctx } = harness(fail);
    const dispose = mountSeat(ctx, seatOf('shell.leading'), {}, Inner);
    expect(entryIssues().map((one) => one.label)).toEqual(['shell.leading']);
    expect(() => dispose()).not.toThrow();
  });
});

describe('mountColumn：面板列与座位表共用一层槽位 adapter', () => {
  it('★ 右栏座位取表里的槽名 / priority / locale，extra 只补 inject，组件包进以槽名为标签的边界', () => {
    const { ctx, order, registered, disposed } = harness();
    const dispose = mountColumn(ctx, seatOf('rightbar'), () => ({ rightbar: { id: 'controller' } }), Inner);
    expect(order).toEqual(['inject:rightbar', 'register:rightbar']);
    expect(registered).toHaveLength(1);
    const { config, component } = registered[0]!;
    expect(config).toMatchObject({ name: 'rightbar', priority: -1, locale: 'workbench' });
    expect((config.inject as () => unknown)()).toEqual({ rightbar: { id: 'controller' } });
    const element = (component as (props: object) => unknown)({}) as { readonly props?: Record<string, unknown> };
    expect(element.props?.label).toBe('rightbar');
    dispose();
    expect(disposed).toEqual(['seat:rightbar']);
  });
});
