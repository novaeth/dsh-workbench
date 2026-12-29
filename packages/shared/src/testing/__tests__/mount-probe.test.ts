import { describe, expect, it } from 'vitest';
import type { UnitManifest } from '../../contract/unit.js';
import type { ToolDefinition, ToolRegistry } from '../../contract/unit/module-context.js';
import type { UnitModuleFace, UnitMountDeps } from '../../host/unit/face/unit-face.js';
import { UNIT_MOUNT_DEP_NAMES } from '../../host/unit/face/unit-mount-deps.js';
import { probeUnitMount } from '../mount-probe.js';

function manifestOf(overrides: Partial<UnitManifest> = {}): UnitManifest {
  return {
    id: 'demo',
    title: { zh: '演示', en: 'Demo' },
    titleKey: 'dsh-workbench.unit.demo.title',
    card: null,
    tools: [],
    host: { inject: [] },
    ...overrides,
  };
}

function toolOf(name: string): ToolDefinition {
  return {
    name,
    description: 'probe',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'object' }, render: () => [] },
    execute: async () => null,
  };
}

function capture(manifest: UnitManifest = manifestOf()): {
  readonly probe: ReturnType<typeof probeUnitMount>;
  readonly deps: () => UnitMountDeps;
} {
  let seen: UnitMountDeps | undefined;
  const probe = probeUnitMount(
    {
      unit: 'demo',
      mount: (deps) => {
        seen = deps;
        return { routes: {}, registerTools: () => [] };
      },
    },
    manifest,
  );
  return {
    probe,
    deps: () => {
      if (seen === undefined) throw new Error('mount 没被调用');
      return seen;
    },
  };
}

describe('挂载探针：完整 UnitMountDeps', () => {
  it('交给 mount 的 deps 键集与 UNIT_MOUNT_DEP_NAMES 逐项一致', () => {
    const { probe, deps } = capture();
    expect(Object.keys(deps()).sort()).toEqual([...UNIT_MOUNT_DEP_NAMES].sort());
    expect(deps().manifest.id).toBe('demo');
    probe.dispose();
  });

  it('data 六法齐全，plan / submitPlan 按步骤名给出失败结果', async () => {
    const { probe, deps } = capture();
    const data = deps().data;
    for (const name of ['read', 'request', 'requestMany', 'plan', 'submitPlan', 'submit'] as const) {
      expect(typeof data[name], name).toBe('function');
    }
    const plan = {
      steps: [
        { name: 'one', request: { method: 'GET' as const, path: '/one' } },
        { name: 'two', request: { method: 'GET' as const, path: '/two' } },
      ],
    };
    const readPlan = await data.plan(plan);
    expect(Object.keys(readPlan).sort()).toEqual(['one', 'two']);
    expect(readPlan['one']?.ok).toBe(false);
    expect(readPlan['two']?.ok).toBe(false);
    const writePlan = await data.submitPlan(plan, { idempotencyKey: 'probe', confirm: () => true });
    expect(Object.keys(writePlan).sort()).toEqual(['one', 'two']);
    expect(writePlan['one']?.ok).toBe(false);
    expect(writePlan['two']?.ok).toBe(false);
    const many = await data.requestMany({ request: { method: 'GET', path: '/x' } }, { a: {}, b: {} });
    expect(many['a']?.ok).toBe(false);
    expect(many['b']?.ok).toBe(false);
    expect((await data.read({ kind: 'http', url: 'https://example.com/x' })).ok).toBe(false);
    probe.dispose();
  });

  it('workspaceRootOf 无会话回 null；env 按清单 needs 的 env 项取值', async () => {
    const key = 'WB_MOUNT_PROBE_ENV';
    const before = process.env[key];
    process.env[key] = 'secret';
    try {
      const { probe, deps } = capture(
        manifestOf({ needs: [{ kind: 'env', name: key, purpose: '探针环境变量' }] }),
      );
      expect(await deps().workspaceRootOf(undefined)).toBeNull();
      expect(deps().env?.[key]).toBe('secret');
      probe.dispose();
    } finally {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    }
  });

  it('默认 DataReader 走共享假端口基础：未注入时六法都给同一份失败', async () => {
    const { probe, deps } = capture();
    const expected = {
      ok: false,
      error: {
        code: 'invalid-request',
        message: 'gate: 没有注入 DataReader（模块只能通过 deps.data 读取数据）',
      },
    };
    expect(await deps().data.read({ kind: 'http', url: 'https://example.com/x' })).toEqual(expected);
    expect(await deps().data.request({ origin: 'https://example.com', request: { method: 'GET', path: '/x' } })).toEqual(expected);
    expect(await deps().data.submit({ origin: 'https://example.com', request: { method: 'POST', path: '/x' } })).toEqual(expected);
    probe.dispose();
  });

  it('清单没声明 host.writes 时 seam 为 undefined；声明时给出执行缝门面', () => {
    const plain = capture();
    expect(plain.deps().seam).toBeUndefined();
    plain.probe.dispose();
    const writer = capture(manifestOf({ host: { inject: [], writes: ['unit'] } }));
    expect(writer.deps().seam).toBeDefined();
    expect(typeof writer.deps().seam?.run).toBe('function');
    writer.probe.dispose();
  });

  it('按清单 origins 包装 data：未声明站点直接拒绝，声明站点才交给读取器', async () => {
    const { probe, deps } = capture(manifestOf({ host: { inject: [], origins: ['https://example.com'] } }));
    const denied = await deps().data.read({ kind: 'http', url: 'https://other.example/x' });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.pageCode).toBe('origin-not-declared');
    const allowed = await deps().data.read({ kind: 'http', url: 'https://example.com/x' });
    expect(allowed.ok).toBe(false);
    if (!allowed.ok) expect(allowed.error.message).toContain('没有注入 DataReader');
    probe.dispose();
  });

  it('longTasks.define 捕获定义并给出 LongTaskHost 形状', () => {
    const { probe, deps } = capture();
    const host = deps().longTasks;
    expect(host).toBeDefined();
    const registry = host?.define({ key: 'watch', stoppable: true, stages: [] });
    expect(registry?.key).toBe('watch');
    expect(registry?.stoppable).toBe(true);
    expect(probe.longTasks).toHaveLength(1);
    expect((probe.longTasks[0] as { readonly key?: unknown }).key).toBe('watch');
    expect(host?.treeSnapshots()).toEqual([]);
    expect(host?.runs().recent()).toEqual([]);
    probe.dispose();
  });

  it('store 是内存存储，读写跨 store 视图共享且不落盘', () => {
    const { probe, deps } = capture();
    const store = deps().store;
    const one = store.for('demo', '/w/repo');
    one.write('state.json', { count: 1 });
    expect(one.read('state.json')).toEqual({ count: 1 });
    expect(store.machine('demo').read('state.json')).toEqual({ count: 1 });
    expect(one.list()).toEqual(['state.json']);
    one.remove('state.json');
    expect(store.machine('demo').read('state.json')).toBeNull();
    probe.dispose();
  });
});

describe('挂载探针：工具注册、effect 清理与失败回滚', () => {
  it('registerTools 注册工具并返回当前工具名；dispose 执行工具 disposer 与 effect 清理且幂等', () => {
    let cleaned = 0;
    const probe = probeUnitMount(
      {
        unit: 'demo',
        mount: (deps) => {
          deps.ctx.effect(() => () => {
            cleaned += 1;
          });
          const registry = deps.ctx.get<ToolRegistry>('tools');
          if (registry === undefined) throw new Error('没有 tools');
          return {
            routes: {},
            registerTools: () => [registry.register(toolOf('probe_one')), registry.register(toolOf('probe_two'))],
          };
        },
      },
      manifestOf(),
    );
    probe.registerTools();
    expect(probe.toolNames()).toEqual(['probe_one', 'probe_two']);
    expect(probe.toolDefinitions()).toHaveLength(2);
    expect((probe.toolDefinitions()[0] as { readonly name?: unknown }).name).toBe('probe_one');
    probe.registerTools();
    expect(probe.toolNames()).toEqual(['probe_one', 'probe_two']);
    probe.dispose();
    expect(probe.toolNames()).toEqual([]);
    expect(probe.toolDefinitions()).toEqual([]);
    expect(cleaned).toBe(1);
    probe.dispose();
    expect(cleaned).toBe(1);
  });

  it('registerTools 抛错时回滚已注册工具并清理 effect；dispose 再调不重复清理', () => {
    let cleaned = 0;
    const probe = probeUnitMount(
      {
        unit: 'demo',
        mount: (deps) => {
          deps.ctx.effect(() => () => {
            cleaned += 1;
          });
          const registry = deps.ctx.get<ToolRegistry>('tools');
          if (registry === undefined) throw new Error('没有 tools');
          return {
            routes: {},
            registerTools: () => {
              registry.register(toolOf('probe_one'));
              throw new Error('register boom');
            },
          };
        },
      },
      manifestOf(),
    );
    expect(() => probe.registerTools()).toThrow('register boom');
    expect(probe.toolNames()).toEqual([]);
    expect(cleaned).toBe(1);
    probe.dispose();
    expect(cleaned).toBe(1);
  });

  it('挂载抛错时回 error、保留已捕获的 longTasks 定义并清理 effect', () => {
    let cleaned = 0;
    const probe = probeUnitMount(
      {
        unit: 'demo',
        mount: (deps) => {
          deps.longTasks?.define({ key: 'watch', stoppable: false, stages: [] });
          deps.ctx.effect(() => () => {
            cleaned += 1;
          });
          throw new Error('mount boom');
        },
      },
      manifestOf(),
    );
    expect(probe.result).toBeUndefined();
    expect(probe.error).toBe('mount boom');
    expect(probe.longTasks).toHaveLength(1);
    expect(cleaned).toBe(1);
    probe.dispose();
    expect(cleaned).toBe(1);
  });

  it('宿主面没有 mount(deps) 时回固定错误', () => {
    const probe = probeUnitMount({ unit: 'demo' } as unknown as UnitModuleFace, manifestOf());
    expect(probe.result).toBeUndefined();
    expect(probe.error).toBe('宿主面没有 mount(deps)');
    expect(probe.longTasks).toEqual([]);
    expect(probe.toolNames()).toEqual([]);
    probe.registerTools();
    probe.dispose();
  });
});
