import { describe, expect, it } from 'vitest';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { unitCatalogWiring } from '../model/unit/unit-catalog';

function fakeCtx(options: { readonly units?: boolean; readonly emit?: boolean } = {}) {
  const events: Array<{ readonly event: string; readonly payload: unknown }> = [];
  const listeners = new Set<() => void>();
  const ctx = {
    get: (name: string) =>
      name === UNITS_SERVICE && options.units !== false
        ? {
            subscribe: (listener: () => void) => {
              listeners.add(listener);
              return () => { listeners.delete(listener); };
            },
          }
        : undefined,
    ...(options.emit === false
      ? {}
      : {
          emit: (event: string, payload: unknown) => {
            events.push({ event, payload });
          },
        }),
  } as unknown as DshHostContext;
  return {
    ctx,
    events,
    fire: () => {
      for (const listener of [...listeners]) listener();
    },
  };
}

describe('unitCatalogWiring', () => {
  it('★ 目录失效时广播 plugin-manager/changed，让浏览器丢掉 / 的会话级缓存', () => {
    const { ctx, events } = fakeCtx();

    unitCatalogWiring(ctx).announceCatalog?.();

    expect(events).toEqual([{ event: 'plugin-manager/changed', payload: { reason: 'bundle' } }]);
  });

  it('把单元花名册的订阅原样接出去，注销后不再回调', () => {
    const { ctx, fire } = fakeCtx();
    let calls = 0;

    const off = unitCatalogWiring(ctx).subscribeUnits?.(() => {
      calls += 1;
    });
    fire();
    expect(calls).toBe(1);
    off?.();
    fire();
    expect(calls).toBe(1);
  });

  it('没有花名册服务：给一个可调用的空订阅', () => {
    const { ctx } = fakeCtx({ units: false });

    const off = unitCatalogWiring(ctx).subscribeUnits?.(() => {});

    expect(typeof off).toBe('function');
    off?.();
  });

  it('宿主没有 emit：广播安静跳过，不炸', () => {
    const { ctx } = fakeCtx({ emit: false });

    expect(() => unitCatalogWiring(ctx).announceCatalog?.()).not.toThrow();
  });
});
