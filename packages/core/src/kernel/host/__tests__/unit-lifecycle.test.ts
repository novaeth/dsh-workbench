import { describe, expect, it, vi } from 'vitest';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { ContextRenderer, UnitMountResult } from '@dsh-workbench/shared/host-internal/unit';
import type { MountedUnit, UnitsPlan } from '../mount-units';
import type { HostUnit } from '../unit-registry';
import { createUnitLifecycle, type PostChannelSource } from '../unit-lifecycle';

function hostOf(unit: string): HostUnit {
  return { unit, manifest: { id: unit }, face: {} } as unknown as HostUnit;
}

interface PlanInput {
  readonly routes?: RouteTable;
  readonly registerTools?: () => Array<() => void>;
  readonly rollbackTools?: () => void;
  readonly gate?: UnitMountResult['gate'];
  readonly prefs?: UnitMountResult['prefs'];
  readonly actions?: UnitMountResult['actions'];
  readonly provision?: UnitMountResult['provision'];
  readonly context?: UnitMountResult['context'];
  readonly factsOf?: UnitMountResult['factsOf'];
  readonly warmReads?: UnitMountResult['warmReads'];
  readonly declaredNotes?: ReadonlySet<string>;
  readonly disposeLongTasks?: () => void;
}

function resultOf(input: PlanInput = {}): UnitMountResult {
  return {
    routes: input.routes ?? {},
    registerTools: input.registerTools ?? (() => []),
    ...(input.gate === undefined ? {} : { gate: input.gate }),
    ...(input.prefs === undefined ? {} : { prefs: input.prefs }),
    ...(input.actions === undefined ? {} : { actions: input.actions }),
    ...(input.provision === undefined ? {} : { provision: input.provision }),
    ...(input.context === undefined ? {} : { context: input.context }),
    ...(input.factsOf === undefined ? {} : { factsOf: input.factsOf }),
    ...(input.warmReads === undefined ? {} : { warmReads: input.warmReads }),
  };
}

function mountedOf(host: HostUnit, input: PlanInput = {}): MountedUnit {
  return {
    host,
    result: resultOf(input),
    readiness: { canMount: true, missingHard: [], missingSoft: [] },
    declaredNotes: input.declaredNotes ?? new Set(),
    rollbackTools: input.rollbackTools ?? (() => {}),
    disposeLongTasks: input.disposeLongTasks ?? (() => {}),
  };
}

function planOf(host: HostUnit, input: PlanInput = {}): UnitsPlan {
  return { mounted: [mountedOf(host, input)], skipped: [], failed: [] };
}

describe('单元生命周期 module', () => {
  it('sync 挂载单元并把 routes / renderer / facts / owner 汇总到外面', () => {
    const host = hostOf('a');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const route = (): Record<string, unknown> => ({ ok: true });
    const plan = planOf(host, {
      routes: { a: route, 'a/one': () => ({ ok: true }) },
      prefs: { resource: 'res', handle: () => ({ ok: true }) },
      context: { kinds: ['ref'], render: () => 'x' },
      factsOf: () => ['declared'],
      warmReads: () => [['warm']],
      declaredNotes: new Set(['note']),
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
    expect(Object.keys(routes).sort()).toEqual(['a', 'a/one']);
    expect(renderers.get('ref')?.({ kind: 'ref', parts: [] })).toBe('x');
    expect(lifecycle.mountedOf('a')?.result).toBe(plan.mounted[0]?.result);
    expect(lifecycle.ownerOf('res')).toBe('a');
    expect(lifecycle.factsOf('a', { source: 'x', args: {}, result: null })).toEqual(['declared']);
    expect(lifecycle.factsOfUnit('a')).toEqual(['a', 'a/one', 'capability']);
    expect(lifecycle.factsOf('b', { source: 'x', args: {}, result: null })).toEqual(['capability']);
    expect(lifecycle.declaredNotes()).toEqual(new Set(['note']));
    expect(lifecycle.warmReads()).toEqual([['warm']]);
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
    expect(lifecycle.mountedOf('a')).toBeUndefined();

    lifecycle.sync([first]);
    expect(mount).toHaveBeenCalledTimes(1);

    lifecycle.sync([second]);
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('失败落账顺序：先写 failureOf、再 onFailure、最后 warn', () => {
    const host = hostOf('a');
    const events: string[] = [];
    const ref: { current: ReturnType<typeof createUnitLifecycle> | undefined } = { current: undefined };
    const lifecycle = createUnitLifecycle({
      mount: () => {
        throw new Error('boom');
      },
      routes: {},
      renderers: new Map(),
      onFailure: () => {
        events.push(`failure=${ref.current?.failureOf('a')?.reason ?? ''}`);
      },
      onRecovered: () => {},
      warn: (message) => {
        events.push(`warn=${message}`);
      },
    });
    ref.current = lifecycle;

    lifecycle.sync([host]);

    expect(events).toEqual(['failure=boom', 'warn=[dsh-workbench] a 模块启动失败（初始化阶段）：boom']);
  });

  it('计划里初始化失败的单元：先走释放再记 failure', () => {
    const host = hostOf('a');
    const release = vi.fn();
    const onFailure = vi.fn();
    const warn = vi.fn();
    const lifecycle = createUnitLifecycle({
      mount: () => ({
        mounted: [],
        skipped: [],
        failed: [{ id: 'a', reason: 'mount 失败', host, release }],
      }),
      routes: {},
      renderers: new Map(),
      onFailure,
      onRecovered: () => {},
      warn,
    });

    lifecycle.sync([host]);

    expect(release).toHaveBeenCalledTimes(1);
    expect(lifecycle.failureOf('a')?.reason).toBe('mount 失败');
    expect(onFailure).toHaveBeenCalledWith('a', 'mount 失败');
    expect(warn).toHaveBeenCalledWith('[dsh-workbench] a 模块启动失败（冲突，已移除这一份）：mount 失败');
  });

  it('注册工具抛错：撤回工具、路由、renderer、facts、owner 与长任务', () => {
    const host = hostOf('a');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const rollbackTools = vi.fn();
    const disposeLongTasks = vi.fn();
    const onFailure = vi.fn();
    const warn = vi.fn();
    const plan = planOf(host, {
      routes: { a: () => ({ ok: true }) },
      registerTools: () => {
        throw new Error('reg');
      },
      rollbackTools,
      context: { kinds: ['k'], render: () => '' },
      factsOf: () => [],
      prefs: { resource: 'r', handle: () => ({}) },
      disposeLongTasks,
    });
    const lifecycle = createUnitLifecycle({
      mount: () => plan,
      routes,
      renderers,
      onFailure,
      onRecovered: () => {},
      warn,
    });

    lifecycle.sync([host]);

    expect(routes).toEqual({});
    expect(renderers.size).toBe(0);
    expect(lifecycle.mountedOf('a')).toBeUndefined();
    expect(lifecycle.declaredFactsOf('a', { source: 'x', args: {}, result: null })).toBeUndefined();
    expect(lifecycle.ownerOf('r')).toBeUndefined();
    expect(rollbackTools).toHaveBeenCalledTimes(1);
    expect(disposeLongTasks).toHaveBeenCalledTimes(1);
    expect(onFailure).toHaveBeenCalledWith('a', 'reg');
    expect(lifecycle.failureOf('a')?.reason).toBe('reg');
    expect(warn).toHaveBeenCalledWith('[dsh-workbench] a 模块启动失败（注册阶段）：reg');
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
    expect(lifecycle.mountedOf('a')).toBeUndefined();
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
      context: { kinds: ['k'], render: () => '' },
      factsOf: () => [],
      prefs: { resource: 'r', handle: () => ({}) },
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
    expect(lifecycle.mountedOf('a')).toBeUndefined();
    expect(routes).toEqual({});
    expect(renderers.size).toBe(0);
    expect(lifecycle.declaredFactsOf('a', { source: 'x', args: {}, result: null })).toBeUndefined();
    expect(lifecycle.ownerOf('r')).toBeUndefined();
    expect(lifecycle.gates()).toEqual([]);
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
    expect(lifecycle.mountedOf('a')).toBeDefined();
    expect(lifecycle.mountedOf('b')).toBeDefined();

    lifecycle.dispose();

    expect(lifecycle.mountedOf('a')).toBeUndefined();
    expect(lifecycle.mountedOf('b')).toBeUndefined();
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(disposeB).toHaveBeenCalledTimes(1);
  });

  it('冲突拒绝：路由名越出命名空间 → 只废它自己，兄弟面照常', () => {
    const bad = hostOf('a');
    const good = hostOf('b');
    const routes: RouteTable = {};
    const rollbackTools = vi.fn();
    const disposeLongTasks = vi.fn();
    const lifecycle = createUnitLifecycle({
      mount: (host) =>
        host.unit === 'a'
          ? planOf(host, { routes: { issues: () => ({ ok: true }) }, rollbackTools, disposeLongTasks })
          : planOf(host, { routes: { 'b/list': () => ({ ok: true }) } }),
      routes,
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([bad, good]);

    expect(Object.keys(routes)).toEqual(['b/list']);
    expect(lifecycle.mountedOf('a')).toBeUndefined();
    expect(lifecycle.failureOf('a')?.reason).toMatch(/命名空间/);
    expect(lifecycle.mountedOf('b')).toBeDefined();
    expect(rollbackTools).toHaveBeenCalledTimes(1);
    expect(disposeLongTasks).toHaveBeenCalledTimes(1);
  });

  it('冲突拒绝：偏好资源、动作资源、引用 kind、闸门与机器供给都先挂的胜出', () => {
    const gate = { deniedTools: () => [], subscribe: () => () => {} };
    const provision = { handle: () => ({ ok: true, action: 'install', module: {} } as const), affectedUnits: () => [] };
    const first = hostOf('a');
    const second = hostOf('b');
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const lifecycle = createUnitLifecycle({
      mount: (host) =>
        planOf(host, {
          routes: {},
          prefs: { resource: 'shared', handle: () => ({ ok: true }) },
          actions: [{ resource: 'act', handle: () => ({ ok: true }) }],
          context: { kinds: ['issue'], render: () => host.unit },
          gate,
          provision,
        }),
      routes,
      renderers,
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([first]);
    lifecycle.sync([first, second]);

    expect(lifecycle.mountedOf('a')).toBeDefined();
    expect(lifecycle.mountedOf('b')).toBeUndefined();
    expect(lifecycle.failureOf('b')?.reason).toBe('偏好资源名冲突：shared 由模块 a 与 b 同时声明');
    expect(lifecycle.ownerOf('shared')).toBe('a');
    expect(lifecycle.ownerOf('act')).toBe('a');
    expect(renderers.get('issue')?.({ kind: 'issue', parts: [] })).toBe('a');
    expect(lifecycle.gates()).toEqual([gate]);
  });

  it('冲突拒绝：动作、kind、闸门、供给分别冲突也拒后挂的那份', () => {
    const gate = { deniedTools: () => [], subscribe: () => () => {} };
    const provision = { handle: () => ({ ok: true, action: 'install', module: {} } as const), affectedUnits: () => [] };
    const routes: RouteTable = {};
    const renderers = new Map<string, ContextRenderer>();
    const cases: Array<[string, PlanInput]> = [
      ['动作', { actions: [{ resource: 'same', handle: () => ({}) }] }],
      ['kind', { context: { kinds: ['same'], render: () => '' } }],
      ['闸门', { gate }],
      ['供给', { provision }],
    ];
    for (const [index, [label, input]] of cases.entries()) {
      const a = hostOf(`a${index}`);
      const b = hostOf(`b${index}`);
      const lifecycle = createUnitLifecycle({
        mount: (host) => planOf(host, input),
        routes,
        renderers,
        onFailure: () => {},
        onRecovered: () => {},
        warn: () => {},
      });
      lifecycle.sync([a]);
      lifecycle.sync([a, b]);
      expect(lifecycle.failureOf(b.unit)?.reason).toContain(label);
      expect(lifecycle.mountedOf(a.unit)).toBeDefined();
      expect(lifecycle.mountedOf(b.unit)).toBeUndefined();
    }
  });

  it('认领关系按 kind 建表：各归各家，与挂载顺序无关', () => {
    const first = hostOf('a');
    const second = hostOf('b');
    const renderers = new Map<string, ContextRenderer>();
    const lifecycle = createUnitLifecycle({
      mount: (host) =>
        planOf(host, {
          context: {
            kinds: [host.unit === 'a' ? 'issue' : 'commit'],
            render: () => host.unit,
          },
        }),
      routes: {},
      renderers,
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
    });

    lifecycle.sync([first, second]);

    expect([...renderers.keys()].sort()).toEqual(['commit', 'issue']);
    expect(renderers.get('issue')?.({ kind: 'issue', parts: [] })).toBe('a');
    expect(renderers.get('commit')?.({ kind: 'commit', parts: [] })).toBe('b');
  });

  it('挂载计划整份归生命周期：写通道随已挂资源重绑，dispose 一起释放', () => {
    const host = hostOf('a');
    const dispose = vi.fn();
    const register = vi.fn(() => dispose);
    const bindings = vi.fn(() => [{ label: 'p', register }]);
    const source: PostChannelSource = { bindings };
    const lifecycle = createUnitLifecycle({
      mount: () =>
        planOf(host, {
          prefs: { resource: 'pref', handle: () => ({}) },
          actions: [{ resource: 'act', handle: () => ({}) }],
          provision: { handle: () => ({ ok: true, action: 'install', module: {} } as const), affectedUnits: () => [] },
        }),
      routes: {},
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn: () => {},
      postChannels: source,
    });

    lifecycle.sync([host]);
    expect(register).toHaveBeenCalledTimes(1);
    expect(bindings).toHaveBeenLastCalledWith(
      {
        prefs: [expect.objectContaining({ resource: 'pref', unit: 'a' })],
        actions: [expect.objectContaining({ resource: 'act', unit: 'a' })],
        provision: expect.objectContaining({ handle: expect.any(Function) }),
      },
      undefined,
    );

    lifecycle.sync([host]);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledTimes(2);

    lifecycle.dispose();
    expect(dispose).toHaveBeenCalledTimes(2);
  });

  it('写通道某条前缀撞车只点名，后面的照样接上', () => {
    const warn = vi.fn();
    const registerGood = vi.fn(() => () => {});
    const source: PostChannelSource = {
      bindings: () => [
        {
          label: 'POST /x',
          register: () => {
            throw new Error('duplicate route');
          },
        },
        { label: 'POST /y', register: registerGood },
      ],
    };
    const lifecycle = createUnitLifecycle({
      mount: () => ({ mounted: [], skipped: [], failed: [] }),
      routes: {},
      renderers: new Map(),
      onFailure: () => {},
      onRecovered: () => {},
      warn,
      postChannels: source,
    });

    lifecycle.sync([]);

    expect(warn).toHaveBeenCalledWith('[dsh-workbench] POST /x 这条写通道没接上：duplicate route');
    expect(registerGood).toHaveBeenCalledTimes(1);
  });
});
