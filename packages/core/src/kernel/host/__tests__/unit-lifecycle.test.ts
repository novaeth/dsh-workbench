import { describe, expect, it, vi } from 'vitest';
import type { ContextRenderer, RouteTable } from '@dsh-workbench/shared/host';
import type { UnitsPlan } from '../mount-units';
import type { HostUnit } from '../unit-registry';
import { createUnitLifecycle } from '../unit-lifecycle';

function hostOf(unit: string): HostUnit {
  return { unit, manifest: { id: unit }, face: {} } as unknown as HostUnit;
}

interface PlanInput {
  readonly routes?: RouteTable;
  readonly registerTools?: () => Array<() => void>;
  readonly rollbackTools?: () => void;
  readonly gate?: {
    deniedTools(context: { workspace: string | null; preset: string | null; session: string | null }): readonly string[];
    subscribe(listener: () => void): () => void;
  };
  readonly contextRenderers?: readonly (readonly [string, ContextRenderer])[];
  readonly owners?: readonly (readonly [string, string])[];
  readonly routesOfUnit?: readonly (readonly [string, readonly string[]])[];
  readonly factsOf?: readonly (readonly [string, (call: { source: string; args: Readonly<Record<string, unknown>>; result: unknown }) => readonly string[] | undefined])[];
  readonly disposeLongTasks?: () => void;
}

function planOf(host: HostUnit, input: PlanInput = {}): UnitsPlan {
  const routes = input.routes ?? {};
  const result = {
    routes,
    registerTools: input.registerTools ?? (() => []),
    ...(input.gate === undefined ? {} : { gate: input.gate }),
  } as UnitsPlan['mounted'][number]['result'];
  return {
    mounted: [
      {
        host,
        result,
        readiness: { canMount: true, missingHard: [], missingSoft: [] },
        rollbackTools: input.rollbackTools ?? (() => {}),
      },
    ],
    routes,
    gate: input.gate,
    prefs: [],
    actions: [],
    provision: undefined,
    contextRenderers: new Map(input.contextRenderers ?? []),
    owners: new Map(input.owners ?? []),
    routesOfUnit: new Map(input.routesOfUnit ?? []),
    factsOf: new Map(input.factsOf ?? []),
    skipped: [],
    failed: [],
    warmReads: () => [],
    declaredNotes: new Set(),
    disposeLongTasks: input.disposeLongTasks ?? (() => {}),
  } as UnitsPlan;
}

describe('单元生命周期 module', () => {
  it('sync 挂载单元并把 routes / renderer / facts / owner 汇总到外面', () => {
    const host = hostOf('a');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const route = (): Record<string, unknown> => ({ ok: true });
    const plan = planOf(host, {
      routes: { a: route },
      contextRenderers: [['ref', () => 'x']],
      factsOf: [['a', () => ['declared']]],
      routesOfUnit: [['a', ['a/one']]],
      owners: [['res', 'a']],
    });
    const lifecycle = createUnitLifecycle({
      mount: () => plan,
      routes,
      renderers,
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([host]);

    expect(routes['a']).toBe(route);
    expect(renderers.get('ref')?.({ kind: 'ref', parts: [] })).toBe('x');
    expect(lifecycle.mountedOf('a')?.plan).toBe(plan);
    expect(lifecycle.ownerOf('res')).toBe('a');
    expect(lifecycle.factsOf('a', { source: 'x', args: {}, result: null })).toEqual(['declared']);
    expect(lifecycle.factsOfUnit('a')).toEqual(['a/one', 'capability']);
    expect(lifecycle.factsOf('b', { source: 'x', args: {}, result: null })).toEqual(['capability']);
  });

  it('初始化抛错记 failure；同一 host 对象不重试，换一个对象才重试', () => {
    const first = hostOf('a');
    const second = hostOf('a');
    const onFailure = vi.fn();
    const mount = vi.fn(() => {
      throw new Error('boom');
    });
    const lifecycle = createUnitLifecycle({
      mount,
      routes: {},
      renderers: new Map(),
      onFailure,
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([first]);
    expect(lifecycle.failureOf('a')?.reason).toBe('boom');
    expect(onFailure).toHaveBeenCalledWith('a', 'boom');
    expect(lifecycle.mountedPlans()).toHaveLength(0);

    lifecycle.sync([first]);
    expect(mount).toHaveBeenCalledTimes(1);

    lifecycle.sync([second]);
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('注册工具抛错：撤回工具、路由、renderer、facts、owner 与长任务', () => {
    const host = hostOf('a');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const rollbackTools = vi.fn();
    const disposeLongTasks = vi.fn();
    const onFailure = vi.fn();
    const plan = planOf(host, {
      routes: { a: () => ({ ok: true }) },
      registerTools: () => {
        throw new Error('reg');
      },
      rollbackTools,
      contextRenderers: [['k', () => '']],
      factsOf: [['a', () => []]],
      routesOfUnit: [['a', []]],
      owners: [['r', 'a']],
      disposeLongTasks,
    });
    const lifecycle = createUnitLifecycle({
      mount: () => plan,
      routes,
      renderers,
      onFailure,
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([host]);

    expect(routes).toEqual({});
    expect(renderers.size).toBe(0);
    expect(lifecycle.mountedPlans()).toHaveLength(0);
    expect(lifecycle.declaredFactsOf('a', { source: 'x', args: {}, result: null })).toBeUndefined();
    expect(lifecycle.ownerOf('r')).toBeUndefined();
    expect(rollbackTools).toHaveBeenCalledTimes(1);
    expect(disposeLongTasks).toHaveBeenCalledTimes(1);
    expect(onFailure).toHaveBeenCalledWith('a', 'reg');
    expect(lifecycle.failureOf('a')?.reason).toBe('reg');
  });

  it('注册成功后 gate 订阅抛错：工具只撤一次，rollbackTools 管全部', () => {
    const host = hostOf('a');
    const dispose = vi.fn();
    const rollbackTools = vi.fn(() => {
      dispose();
    });
    const plan = planOf(host, {
      registerTools: () => [dispose],
      rollbackTools,
      gate: {
        deniedTools: () => [],
        subscribe: () => {
          throw new Error('gate');
        },
      },
    });
    const lifecycle = createUnitLifecycle({
      mount: () => plan,
      routes: {},
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([host]);

    expect(rollbackTools).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(lifecycle.mountedPlans()).toHaveLength(0);
  });

  it('卸载清干净：工具 disposer、gate、长任务、路由、renderer、facts、owner，并通知 recovered', () => {
    const host = hostOf('a');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const dispose = vi.fn();
    const gateOff = vi.fn();
    const disposeLongTasks = vi.fn();
    const onRecovered = vi.fn();
    const onGateChange = vi.fn();
    let gateListener: (() => void) | undefined;
    const gate = {
      deniedTools: () => [],
      subscribe: (listener: () => void) => {
        gateListener = listener;
        return gateOff;
      },
    };
    const plan = planOf(host, {
      routes: { a: () => ({ ok: true }) },
      registerTools: () => [dispose],
      gate,
      contextRenderers: [['k', () => '']],
      factsOf: [['a', () => []]],
      routesOfUnit: [['a', []]],
      owners: [['r', 'a']],
      disposeLongTasks,
    });
    const lifecycle = createUnitLifecycle({
      mount: () => plan,
      routes,
      renderers,
      onFailure: () => {},
      onRecovered,
      onGateChange,
      warn: () => {},
    });

    lifecycle.sync([host]);
    gateListener?.();
    expect(onGateChange).toHaveBeenCalledTimes(1);

    lifecycle.sync([]);

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(gateOff).toHaveBeenCalledTimes(1);
    expect(disposeLongTasks).toHaveBeenCalledTimes(1);
    expect(onRecovered).toHaveBeenCalledWith('a');
    expect(lifecycle.mountedPlans()).toHaveLength(0);
    expect(routes).toEqual({});
    expect(renderers.size).toBe(0);
    expect(lifecycle.declaredFactsOf('a', { source: 'x', args: {}, result: null })).toBeUndefined();
    expect(lifecycle.ownerOf('r')).toBeUndefined();
  });

  it('dispose 摘掉全部已挂单元', () => {
    const first = hostOf('a');
    const second = hostOf('b');
    const disposeA = vi.fn();
    const disposeB = vi.fn();
    const lifecycle = createUnitLifecycle({
      mount: (host) =>
        planOf(host, {
          registerTools: () => [host.unit === 'a' ? disposeA : disposeB],
        }),
      routes: {},
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([first, second]);
    expect(lifecycle.mountedPlans()).toHaveLength(2);

    lifecycle.dispose();

    expect(lifecycle.mountedPlans()).toHaveLength(0);
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(disposeB).toHaveBeenCalledTimes(1);
  });
});
