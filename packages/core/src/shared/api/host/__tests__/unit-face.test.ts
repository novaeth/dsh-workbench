import { describe, expect, it, vi } from 'vitest';
import { createDraftStore } from '@dsh-workbench/shared/host-internal/drafts';
import type { DshToolDefinition, DshToolRegistry } from '@dsh-workbench/shared/host-internal/base';
import { mountUnits } from '@/kernel/host/mount-units';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import { ctxWith, face, hostOf, manifest } from './unit-face-helpers';

const rootOf = async (): Promise<null> => null;

function mount(
  units: Parameters<typeof mountUnits>[0],
  deps: Omit<Parameters<typeof mountUnits>[1], 'workspaceRootOf'> & {
    readonly workspaceRootOf?: Parameters<typeof mountUnits>[1]['workspaceRootOf'];
  },
): ReturnType<typeof mountUnits> {
  return mountUnits(units, { workspaceRootOf: rootOf, ...deps });
}

describe('mountUnits', () => {
  it('mount 拿到宿主 flow kit：createActions / check / run', async () => {
    let seen: UnitMountDeps | undefined;
    const unit = hostOf(manifest('flow', { inject: [] }), (deps) => {
      seen = deps;
      return { routes: {}, registerTools: () => [] };
    });
    const plan = mount([unit], { ctx: ctxWith([]), manifests: () => [unit.manifest] });

    expect(plan.mounted).toHaveLength(1);
    if (seen === undefined) throw new Error('没有拿到宿主 kit');
    const flowKit = seen.flow;
    expect(typeof seen.sessionIdOf).toBe('function');
    expect(typeof seen.sessionWorkspace).toBe('function');
    expect(typeof seen.libInstallCommand).toBe('function');
    const actions = flowKit.createActions();
    actions.register('read', async () => 'ok');
    const flow = { id: 'f', title: 'F', steps: [{ id: 'read', action: 'read' }] } as const;

    expect(flowKit.check(flow, actions)).toEqual({ ok: true, problems: [] });
    const result = await flowKit.run({
      flow,
      input: {},
      actions,
      signal: new AbortController().signal,
      runId: 'run-1',
      workspace: '/w',
      onStep: () => {},
    });
    expect(result.status).toBe('ok');
  });

  it('drafts 从装配点原样交给模块 kit', () => {
    const drafts = createDraftStore();
    let seen: UnitMountDeps | undefined;
    const unit = hostOf(manifest('drafts', { inject: [] }), (deps) => {
      seen = deps;
      return { routes: {}, registerTools: () => [] };
    });
    mount([unit], {
      ctx: ctxWith([]),
      manifests: () => [unit.manifest],
      drafts,
    });
    expect(seen?.drafts).toBe(drafts);
    drafts.dispose();
  });

  it('workspaceRootOf 从装配点原样交给模块 kit', async () => {
    const rootOf = vi.fn(async () => '/root');
    let seen: UnitMountDeps | undefined;
    const unit = hostOf(manifest('root', { inject: [] }), (deps) => {
      seen = deps;
      return { routes: {}, registerTools: () => [] };
    });
    mount([unit], { ctx: ctxWith([]), manifests: () => [unit.manifest], workspaceRootOf: rootOf });
    expect(seen?.workspaceRootOf).toBe(rootOf);
    expect(await seen?.workspaceRootOf(undefined)).toBe('/root');
  });

  it('硬依赖缺 → 跳过并记下缺哪个（不半挂）', () => {
    const plan = mount([face(manifest('a', { inject: ['webServer'] }))], {
      ctx: ctxWith([]),
      manifests: () => [],
    });

    expect(plan.mounted).toHaveLength(0);
    expect(plan.skipped).toEqual([{ id: 'a', missing: ['webServer'] }]);
  });

  it('软依赖缺 → 照挂，并在 readiness 里记下降级', () => {
    const plan = mount([face(manifest('a', { inject: [], optional: ['shell'] }))], {
      ctx: ctxWith([]),
      manifests: () => [],
    });

    expect(plan.mounted).toHaveLength(1);
    expect(plan.mounted[0]?.readiness.missingSoft).toEqual(['shell']);
  });

  it('模块的 data 按 host.origins 收口', async () => {
    let seen: UnitMountDeps | undefined;
    const unit = hostOf(manifest('scoped', { inject: [], origins: ['https://a.example.com'] }), (deps) => {
      seen = deps;
      return { routes: {}, registerTools: () => [] };
    });
    const plan = mount([unit], {
      ctx: ctxWith([]),
      manifests: () => [unit.manifest],
      data: {
        read: async () => ({ ok: true, data: null }),
        request: async () => ({ ok: true, data: null }),
        requestMany: async (_recipe: unknown, calls: Record<string, unknown>) =>
          Object.fromEntries(Object.keys(calls).map((name) => [name, { ok: true, data: null }])),
        submit: async () => ({ ok: true, data: null }),
        plan: async (request: { readonly steps: readonly { readonly name: string }[] }) =>
          Object.fromEntries(request.steps.map((step) => [step.name, { ok: true, data: 'real' }])),
        submitPlan: async (request: { readonly steps: readonly { readonly name: string }[] }) =>
          Object.fromEntries(request.steps.map((step) => [step.name, { ok: true, data: 'real' }])),
      } as never,
    });
    expect(plan.mounted).toHaveLength(1);
    if (seen === undefined) throw new Error('没有拿到宿主 kit');
    const denied = await seen.data.plan({
      origin: 'https://b.example.com',
      steps: [{ name: 'x', request: { method: 'GET', path: '/x' } }],
    });
    expect(denied['x']).toMatchObject({
      ok: false,
      error: { code: 'invalid-request', pageCode: 'origin-not-declared' },
    });
    const allowed = await seen.data.plan({
      origin: 'https://a.example.com',
      steps: [{ name: 'x', request: { method: 'GET', path: '/x' } }],
    });
    expect(allowed['x']).toMatchObject({ ok: true, data: 'real' });
  });

  it('没注入 DataReader 时每一步都回 invalid-request，不抛', async () => {
    let seen: UnitMountDeps | undefined;
    const unit = hostOf(manifest('no-data', { inject: [] }), (deps) => {
      seen = deps;
      return { routes: {}, registerTools: () => [] };
    });
    mount([unit], { ctx: ctxWith([]), manifests: () => [unit.manifest] });
    if (seen === undefined) throw new Error('没有拿到宿主 kit');
    const out = await seen.data.plan({
      origin: 'https://a.example.com',
      steps: [{ name: 'constructor', request: { method: 'GET', path: '/x' } }],
    });
    expect(out['constructor']).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
    expect(Object.getPrototypeOf(out)).toBe(null);
  });

  it('软依赖的降级会留给外壳记日志（readiness 带出去）', () => {
    const warn = vi.fn();
    const plan = mount([face(manifest('a', { inject: [], optional: ['tools'] }))], {
      ctx: ctxWith([]),
      manifests: () => [],
    });

    expect(plan.mounted[0]?.readiness.missingSoft).toEqual(['tools']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('★ 一个面的 mount() 抛错 → 只废掉它自己，别的面照挂（不是整插件挂）', () => {
    const broken = hostOf(manifest('boom', { inject: [] }), () => {
      throw new Error('模块自己的 bug');
    });
    const plan = mount([broken, face(manifest('ok', { inject: [] }), { routes: ['ok'] })], {
      ctx: ctxWith([]),
      manifests: () => [],
    });

    expect(plan.failed.map((one) => ({ id: one.id, reason: one.reason }))).toEqual([
      { id: 'boom', reason: '模块自己的 bug' },
    ]);
    expect(plan.mounted.map((item) => item.host.manifest.id)).toEqual(['ok']);
    expect(Object.keys(plan.mounted[0]?.result.routes ?? {})).toEqual(['ok']);
  });

  it('没人提供机器供给 → `undefined`（外壳据此**不注册**那条路由）', () => {
    const plan = mount([face(manifest('a', { inject: [] }))], { ctx: ctxWith([]), manifests: () => [] });

    expect(plan.mounted[0]?.result.provision).toBeUndefined();
  });

  it('机器供给原样透传', () => {
    const plan = mount([face(manifest('a', { inject: [] }), { provision: true })], {
      ctx: ctxWith([]),
      manifests: () => [],
    });

    expect(typeof plan.mounted[0]?.result.provision?.handle).toBe('function');
  });

  it('宿主已建好的能力探测**原样下发**给模块（同一进程，不必绕 HTTP 拿同一份事实）', () => {
    const probe = vi.fn(async () => undefined);
    const received: Array<UnitMountDeps['probe']> = [];
    const spy = hostOf(manifest('a', { inject: [] }), (deps) => {
      received.push(deps.probe);
      return { routes: {}, registerTools: () => [] };
    });

    mount([spy], { ctx: ctxWith([]), manifests: () => [], probe });

    expect(received).toEqual([probe]);
  });

  it('外壳没有探测能力时就不给这个字段（模块按 undefined 自己降级，而不是拿到一个假的）', () => {
    const received: Array<UnitMountDeps['probe']> = [];
    const spy = hostOf(manifest('a', { inject: [] }), (deps) => {
      received.push(deps.probe);
      return { routes: {}, registerTools: () => [] };
    });

    mount([spy], { ctx: ctxWith([]), manifests: () => [] });

    expect(received).toEqual([undefined]);
  });

  it('★ 外壳自己的单元集合原样交给面（豁免认的是 registerOwned 那条路，不是 id / 名字）', () => {
    const received: Array<() => readonly string[]> = [];
    const spy = hostOf(manifest('demo', { inject: [] }), (deps) => {
      received.push(deps.ownedUnits);
      return { routes: {}, registerTools: () => [] };
    });

    mount([spy], { ctx: ctxWith([]), manifests: () => [], ownedUnits: () => ['panels'] });

    expect(received[0]?.()).toEqual(['panels']);
  });

  it('没给这个集合时是一份空集（不会把任何单元当成外壳自己的）', () => {
    const received: Array<() => readonly string[]> = [];
    const spy = hostOf(manifest('demo', { inject: [] }), (deps) => {
      received.push(deps.ownedUnits);
      return { routes: {}, registerTools: () => [] };
    });

    mount([spy], { ctx: ctxWith([]), manifests: () => [] });

    expect(received[0]?.()).toEqual([]);
  });
});

describe('★ 注册期抛了：已经注册进去的那些要撤回（不留"模块判失败、工具还挂着"的半状态）', () => {
  function journalRegistry() {
    const live = new Set<string>();
    const registry = {
      register: (definition: DshToolDefinition) => {
        live.add(definition.name);
        return () => void live.delete(definition.name);
      },
    } as unknown as DshToolRegistry;
    return { live, registry };
  }

  it('★ registerTools 抛在中途 ⇒ rollbackTools() 把注册过的全撤掉（调用点在 app/host.ts 注册期那个 catch）', () => {
    const { live, registry } = journalRegistry();
    const ctx = { get: (name: string) => (name === 'tools' ? registry : {}) } as never;
    const unit = hostOf(manifest('a', { inject: [] }), (deps) => ({
      routes: { a: () => ({ ok: true }) },
      registerTools: () => {
        const tools = (deps.ctx.get('tools') as DshToolRegistry | undefined);
        tools?.register({ name: 'a_one' } as DshToolDefinition);
        tools?.register({ name: 'a_two' } as DshToolDefinition);
        throw new Error('OUTPUT is not defined');
      },
    }));

    const plan = mount([unit], { ctx, manifests: () => [] });
    const slot = plan.mounted[0];

    expect(slot).toBeDefined();
    expect(() => slot?.result.registerTools()).toThrow('OUTPUT is not defined');
    expect([...live].sort()).toEqual(['a_one', 'a_two']);
    slot?.rollbackTools();
    expect([...live]).toEqual([]);
    slot?.rollbackTools();
    expect([...live]).toEqual([]);
  });

  it('注册全绿的那条路：撤回是给失败路径的，工具照留在注册表里', () => {
    const { live, registry } = journalRegistry();
    const ctx = { get: (name: string) => (name === 'tools' ? registry : {}) } as never;
    const unit = hostOf(manifest('a', { inject: [] }), (deps) => ({
      routes: { a: () => ({ ok: true }) },
      registerTools: () => {
        const tools = (deps.ctx.get('tools') as DshToolRegistry | undefined);
        tools?.register({ name: 'a_one' } as DshToolDefinition);
        return [];
      },
    }));

    const plan = mount([unit], { ctx, manifests: () => [] });
    plan.mounted[0]?.result.registerTools();

    expect([...live]).toEqual(['a_one']);
  });
});
