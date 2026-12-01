import { describe, expect, it } from 'vitest';
import { mountUnits } from '@/kernel/host/mount-units';
import type { LongTaskBase, LongTaskRegistry } from '@dsh-workbench/shared/host';
import type { HostUnit } from '@/kernel/host/unit-registry';
import { ctxWith, face, hostOf, manifest } from './unit-face-helpers';

describe('mountUnits：长任务的停止（外壳按单元自动挂那条动作）', () => {
  const pending = (): Promise<never> => new Promise<never>(() => {});

  function stopFace(
    unit: string,
    run: () => Promise<unknown> = pending,
  ): {
    host: HostUnit;
    start: () => string;
    statusOf: (id: string) => string | undefined;
  } {
    const box: { start?: () => string; status?: (id: string) => string | undefined } = {};
    const host = hostOf(manifest(unit, { inject: [] }), (deps) => {
      const runs = deps.longTasks?.create({
        key: 'release',
        stoppable: true,
        run,
        view: (snapshot: { id: string; workspace: string; target: string; status: string }) => ({
          id: snapshot.id,
          env: snapshot.target,
          status: snapshot.status,
        }),
      });
      if (runs !== undefined) {
        box.start = () => runs.start({ workspace: '/w/a', target: 'test' }).id;
        box.status = (id: string) => runs.snapshot(id)?.status;
      }
      return {
        routes: {},
        registerTools: () => [],
        actions: [{ resource: `${unit}/release`, handle: () => ({ ok: true, own: true }) }],
        ...(runs === undefined ? {} : { longTasks: runs }),
      };
    });
    return { host, start: () => box.start?.() ?? '', statusOf: (id) => box.status?.(id) };
  }

  function mountStopFace(options: { readonly unit?: string; readonly run?: (() => Promise<unknown>) | undefined } = {}) {
    const unit = options.unit ?? 'demo';
    const stopped = stopFace(unit, options.run);
    const plan = mountUnits([stopped.host], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks: { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} },
    });
    const stop = plan.actions.find((item) => item.resource === `${unit}/runs/stop`);
    const routes = plan.routes as Record<string, (search: URLSearchParams) => unknown>;
    return { face: stopped, plan, stop, routes };
  }

  it('★ 交回长任务表 → 这条停止动作挂在单元的动作表上，模块自己那条照在', () => {
    const { plan, stop } = mountStopFace();

    expect(plan.actions.map((item) => item.resource).sort()).toEqual([
      'demo/release',
      'demo/runs/answer',
      'demo/runs/recheck',
      'demo/runs/seen',
      'demo/runs/stop',
    ]);
    expect(stop?.unit).toBe('demo');
  });

  it('★ `{ id }` 对 → `{ ok: true, stopped: true }`，读路由那条随之变 `stopping`；再按一下回那句"已经在停"', () => {
    const { face: stopped, stop, routes } = mountStopFace();
    const id = stopped.start();
    expect(stopped.statusOf(id)).toBe('running');

    expect(stop?.handle({ id })).toEqual({ ok: true, stopped: true });

    expect(stopped.statusOf(id)).toBe('stopping');
    expect(routes['demo/runs']?.(new URLSearchParams('path=/w/a'))).toEqual({
      ok: true,
      runs: [expect.objectContaining({ id, status: 'stopping' })],
    });

    expect(stop?.handle({ id })).toEqual({ ok: false, text: '已经在停，等模块收尾。' });
  });

  it('★ 认识这个 id 但已经不在跑（已收尾）→ `{ ok: false }` 带那句"不用停"（按晚了不算错）', async () => {
    const { face: stopped, stop } = mountStopFace({ run: () => Promise.resolve({}) });
    const id = stopped.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(stopped.statusOf(id)).toBe('ok');

    expect(stop?.handle({ id })).toEqual({ ok: false, text: '这一趟已经不在运行，不用停。' });
    expect(stopped.statusOf(id)).toBe('ok');
  });

  it('★★ 模块没声明 stoppable（安装那类停不下来）→ 拒，状态不动', () => {
    const box: { start?: () => string; status?: (id: string) => string | undefined } = {};
    const host = hostOf(manifest('demo', { inject: [] }), (deps) => {
      const runs = deps.longTasks?.create({
        key: 'install',
        run: () => new Promise<never>(() => {}),
        view: (snapshot: { id: string; status: string }) => ({ id: snapshot.id, status: snapshot.status }),
      });
      if (runs !== undefined) {
        box.start = () => runs.start({ workspace: '/w/a', target: 'test' }).id;
        box.status = (id: string) => runs.snapshot(id)?.status;
      }
      return { routes: {}, registerTools: () => [], ...(runs === undefined ? {} : { longTasks: runs }) };
    });
    const plan = mountUnits([host], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks: { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} },
    });
    const stop = plan.actions.find((item) => item.resource === 'demo/runs/stop');
    const id = box.start?.() ?? '';

    expect(stop?.handle({ id })).toEqual({ ok: false, text: '这一趟停不了：模块没有接中断信号。' });
    expect(box.status?.(id)).toBe('running');
  });

  it('★ `{}` / 空 id / 不认识的 id → `{ ok: false, … }`，什么都不变', () => {
    const { face: stopped, stop, routes } = mountStopFace();
    const id = stopped.start();

    expect(stop?.handle({})).toEqual({ ok: false, text: expect.any(String) });
    expect(stop?.handle({ id: '' })).toMatchObject({ ok: false });
    expect(stop?.handle({ id: '不认识的-id' })).toMatchObject({ ok: false });

    expect(stopped.statusOf(id)).toBe('running');
    expect(routes['demo/runs']?.(new URLSearchParams('path=/w/a'))).toEqual({
      ok: true,
      runs: [expect.objectContaining({ id, status: 'running' })],
    });
  });

  it('没交长任务表 → 不挂这条停止动作（套件按"没接编排"降级）', () => {
    const plan = mountUnits([face(manifest('demo', { inject: [] }))], { ctx: ctxWith([]), manifests: () => [] });

    expect(plan.actions).toEqual([]);
  });

  it('★ 上一版那份注册表（热重载里还没有 `stop`）→ 动作照挂，按下去回 `{ok:false}` 带"重起工作台"那句', () => {
    const legacy = {
      start: () => ({}) as never,
      snapshot: () => null,
      active: () => null,
      current: () => [],
      onChange: () => () => {},
    } as unknown as LongTaskRegistry<LongTaskBase>;
    const spy = hostOf(manifest('demo', { inject: [] }), () => ({
      routes: {},
      registerTools: () => [],
      longTasks: legacy,
    }));

    const plan = mountUnits([spy], { ctx: ctxWith([]), manifests: () => [] });
    const stop = plan.actions.find((item) => item.resource === 'demo/runs/stop');

    expect(Object.keys(plan.routes)).toEqual(['demo/runs']);
    expect(plan.actions.map((item) => item.resource)).toEqual([
      'demo/runs/stop',
      'demo/runs/seen',
      'demo/runs/recheck',
      'demo/runs/answer',
    ]);
    expect(stop?.handle({})).toEqual({
      ok: false,
      text: '这一份工作台仍是上一版的注册表，无法停止；重新启动工作台后即可停止。',
    });
  });
});

describe('mountUnits：长任务的重查（外壳按单元自动挂「我处理完了」那条动作）', () => {
  const pending = (): Promise<never> => new Promise<never>(() => {});

  function recheckFace(
    options: { readonly unit?: string; readonly recheck?: ((current: LongTaskBase) => void) | undefined } = {},
  ): {
    plan: ReturnType<typeof mountUnits>;
    recheck: { handle(payload: unknown): unknown } | undefined;
    start: () => string;
    statusOf: (id: string) => string | undefined;
    runs: (path: string) => unknown;
  } {
    const unit = options.unit ?? 'demo';
    const box: { start?: () => string; status?: (id: string) => string | undefined } = {};
    const host = hostOf(manifest(unit, { inject: [] }), (deps) => {
      const runs = deps.longTasks?.create({
        key: 'release',
        run: pending,
        ...(options.recheck === undefined ? {} : { recheck: options.recheck }),
        view: (snapshot: { id: string; workspace: string; target: string; status: string }) => ({
          id: snapshot.id,
          env: snapshot.target,
          status: snapshot.status,
        }),
      });
      if (runs !== undefined) {
        box.start = () => runs.start({ workspace: '/w/a', target: 'test' }).id;
        box.status = (id: string) => runs.snapshot(id)?.status;
      }
      return { routes: {}, registerTools: () => [], ...(runs === undefined ? {} : { longTasks: runs }) };
    });
    const plan = mountUnits([host], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks: { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} },
    });
    const routes = plan.routes as Record<string, (search: URLSearchParams) => unknown>;
    return {
      plan,
      recheck: plan.actions.find((item) => item.resource === `${unit}/runs/recheck`),
      start: () => box.start?.() ?? '',
      statusOf: (id) => box.status?.(id),
      runs: (path) => routes[`${unit}/runs`]?.(new URLSearchParams(`path=${path}`)),
    };
  }

  it('★★ 模块给了 recheck → 这条动作挂上；按下转给 handler、回 `{ ok:true, rechecked:true }`，状态一个都不动', () => {
    const seen: string[] = [];
    const face = recheckFace({ recheck: (current) => seen.push(current.id) });
    const id = face.start();
    expect(face.statusOf(id)).toBe('running');

    expect(face.plan.actions.map((item) => item.resource).sort()).toEqual([
      'demo/runs/answer',
      'demo/runs/recheck',
      'demo/runs/seen',
      'demo/runs/stop',
    ]);
    expect(face.recheck?.handle({ id })).toEqual({ ok: true, rechecked: true });

    expect(seen).toEqual([id]);
    expect(face.statusOf(id)).toBe('running');
    expect(face.runs('/w/a')).toEqual({ ok: true, runs: [expect.objectContaining({ id, resumable: true })] });
  });

  it('★★ 模块没给重查处理 → 动作照挂，按下去回「模块没给重查处理」那句；投影行不带 `resumable`', () => {
    const face = recheckFace();
    const id = face.start();

    expect(face.recheck?.handle({ id })).toEqual({
      ok: false,
      text: '这一趟没有可重查的入口，模块没有提供重查处理。',
    });
    expect(face.statusOf(id)).toBe('running');
    expect(face.runs('/w/a')).toEqual({ ok: true, runs: [expect.objectContaining({ id })] });
    const rows = (face.runs('/w/a') as { runs: readonly unknown[] }).runs;
    expect(rows[0]).not.toHaveProperty('resumable');
  });

  it('★★ 空 id / 不认识的 id → 各回一句人话，handler 一次没调', () => {
    const seen: string[] = [];
    const face = recheckFace({ recheck: (current) => seen.push(current.id) });
    const id = face.start();

    expect(face.recheck?.handle({})).toEqual({ ok: false, text: '没有指明要重查哪一趟，请重试。' });
    expect(face.recheck?.handle({ id: '' })).toMatchObject({ ok: false });
    expect(face.recheck?.handle({ id: '不认识的-id' })).toEqual({
      ok: false,
      text: '没有这一趟，列表可能已经变化。请重新打开面板。',
    });

    expect(seen).toEqual([]);
    expect(face.statusOf(id)).toBe('running');
  });

  it('★ 上一版那份注册表（没有 `recheck`）→ 动作照挂，按下去回「重起工作台」那句', () => {
    const legacy = {
      start: () => ({}) as never,
      snapshot: () => null,
      active: () => null,
      current: () => [],
      onChange: () => () => {},
    } as unknown as LongTaskRegistry<LongTaskBase>;
    const spy = hostOf(manifest('demo', { inject: [] }), () => ({
      routes: {},
      registerTools: () => [],
      longTasks: legacy,
    }));

    const plan = mountUnits([spy], { ctx: ctxWith([]), manifests: () => [] });
    const recheck = plan.actions.find((item) => item.resource === 'demo/runs/recheck');

    expect(plan.actions.map((item) => item.resource)).toEqual([
      'demo/runs/stop',
      'demo/runs/seen',
      'demo/runs/recheck',
      'demo/runs/answer',
    ]);
    expect(recheck?.handle({ id: 'any' })).toEqual({
      ok: false,
      text: '这一份工作台仍是上一版的注册表，无法重查；重新启动工作台后即可重查。',
    });
  });
});

describe('mountUnits：长任务的回执（answer 动作连同 redact 一起挂上）', () => {
  function answerFace(): {
    plan: ReturnType<typeof mountUnits>;
    seen: Array<[string, Readonly<Record<string, string>>]>;
    start: () => string;
    runs: (path: string) => unknown;
  } {
    const seen: Array<[string, Readonly<Record<string, string>>]> = [];
    const box: { start?: () => string } = {};
    const host = hostOf(manifest('demo', { inject: [] }), (deps) => {
      const runs = deps.longTasks?.create({
        key: 'release',
        run: async ({ onStep, signal }) => {
          onStep({
            kind: 'info',
            text: '等回执',
            intervention: {
              title: '填回执',
              fields: [{ key: 'operator', label: '操作人', required: true }],
            },
          });
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true });
          });
          return 'ok';
        },
        answer: (current, values) => {
          seen.push([current.id, values]);
        },
        view: (snapshot: { id: string; workspace: string; target: string; status: string }) => ({
          id: snapshot.id,
          env: snapshot.target,
          status: snapshot.status,
        }),
      });
      if (runs !== undefined) box.start = () => runs.start({ workspace: '/w/a', target: 'test' }).id;
      return { routes: {}, registerTools: () => [], ...(runs === undefined ? {} : { longTasks: runs }) };
    });
    const plan = mountUnits([host], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks: { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} },
    });
    const routes = plan.routes as Record<string, (search: URLSearchParams) => unknown>;
    return {
      plan,
      seen,
      start: () => box.start?.() ?? '',
      runs: (path) => routes['demo/runs']?.(new URLSearchParams(`path=${path}`)),
    };
  }

  it('★★ 动作挂上且带 `redact: true`（回执值不进 facts）；按下转给 handler、读路由投影带 answerable', () => {
    const face = answerFace();
    const id = face.start();
    const actions = face.plan.actions as ReadonlyArray<{
      readonly resource: string;
      readonly redact?: boolean | undefined;
      handle(payload: unknown): unknown;
    }>;
    const answer = actions.find((item) => item.resource === 'demo/runs/answer');

    expect(answer?.redact).toBe(true);
    expect(actions.find((item) => item.resource === 'demo/runs/stop')?.redact).toBeUndefined();
    expect(actions.find((item) => item.resource === 'demo/runs/recheck')?.redact).toBeUndefined();

    expect(answer?.handle({ id, values: { operator: '甲' } })).toEqual({ ok: true, answered: true });
    expect(face.seen).toEqual([[id, { operator: '甲' }]]);
    expect(face.runs('/w/a')).toEqual({
      ok: true,
      runs: [expect.objectContaining({ id, answerable: true })],
    });
  });
});

describe('mountUnits：长任务的「看过」（收尾后清掉未看提示）', () => {
  function seenFace(run: () => Promise<unknown> = () => new Promise<never>(() => {})): {
    plan: ReturnType<typeof mountUnits>;
    seen: { handle(payload: unknown): unknown } | undefined;
    start: () => string;
    statusOf: (id: string) => string | undefined;
    snapshotOf: (id: string) => LongTaskBase | null | undefined;
  } {
    const box: {
      start?: () => string;
      status?: (id: string) => string | undefined;
      snapshot?: (id: string) => LongTaskBase | null;
    } = {};
    const host = hostOf(manifest('demo', { inject: [] }), (deps) => {
      const runs = deps.longTasks?.create({
        key: 'release',
        stoppable: true,
        run,
        view: (snapshot: { id: string; workspace: string; target: string; status: string }) => ({
          id: snapshot.id,
          env: snapshot.target,
          status: snapshot.status,
        }),
      });
      if (runs !== undefined) {
        box.start = () => runs.start({ workspace: '/w/a', target: 'test' }).id;
        box.status = (id: string) => runs.snapshot(id)?.status;
        box.snapshot = (id: string) => runs.snapshot(id);
      }
      return { routes: {}, registerTools: () => [], ...(runs === undefined ? {} : { longTasks: runs }) };
    });
    const plan = mountUnits([host], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks: { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} },
    });
    return {
      plan,
      seen: plan.actions.find((item) => item.resource === 'demo/runs/seen'),
      start: () => box.start?.() ?? '',
      statusOf: (id) => box.status?.(id),
      snapshotOf: (id) => box.snapshot?.(id),
    };
  }

  it('★ 这一趟还在运行 → 回「结束后才能标记」那句，状态一个都不动', () => {
    const face = seenFace();
    const id = face.start();

    expect(face.seen?.handle({ id })).toEqual({
      ok: false,
      text: '这一趟还在运行，结束后才能标记为已查看。',
    });
    expect(face.snapshotOf(id)?.seen).toBe(false);
  });

  it('★★ 收尾后 → ok 且快照 seen；再按一下还是 ok（幂等）', async () => {
    const face = seenFace(() => Promise.resolve({}));
    const id = face.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(face.statusOf(id)).toBe('ok');

    expect(face.seen?.handle({ id })).toEqual({ ok: true, seen: true });
    expect(face.snapshotOf(id)?.seen).toBe(true);
    expect(face.seen?.handle({ id })).toEqual({ ok: true, seen: true });
  });

  it('★ 空 id / 不认识的 id → 各回一句人话', () => {
    const face = seenFace();
    const id = face.start();

    expect(face.seen?.handle({})).toEqual({ ok: false, text: '没有指明要标记哪一趟，请重试。' });
    expect(face.seen?.handle({ id: '' })).toMatchObject({ ok: false });
    expect(face.seen?.handle({ id: '不认识的-id' })).toEqual({
      ok: false,
      text: '没有这一趟，列表可能已经变化。请重新打开面板。',
    });
    expect(face.snapshotOf(id)?.seen).toBe(false);
  });
});

describe('mountUnits：longTaskRuns 取值器（外壳把那袋注册表交给面）', () => {
  type Table = () => ReadonlyMap<string, LongTaskRegistry<LongTaskBase>> | undefined;

  function capture(
    unit: string,
    seen: Table[],
    extraRoutes: Record<string, () => { ok: boolean }> = {},
  ): HostUnit {
    return hostOf(manifest(unit, { inject: [] }), (deps) => {
      if (deps.longTaskRuns !== undefined) seen.push(deps.longTaskRuns);
      const runs = deps.longTasks?.create({
        key: 'release',
        run: () => new Promise<never>(() => {}),
        view: (snapshot: { id: string; status: string }) => ({ id: snapshot.id, status: snapshot.status }),
      });
      return {
        routes: extraRoutes,
        registerTools: () => [],
        ...(runs === undefined ? {} : { longTasks: runs }),
      };
    });
  }

  const longTasks = { scope: `test-${String(Date.now())}-${Math.random()}`, bump: () => {} };

  it('★ 挂上就拿得到：每个单元那把注册表都在，`stop` 是函数', () => {
    const seen: Table[] = [];
    const plan = mountUnits([capture('demo', seen), capture('other', seen)], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks,
    });

    expect(plan.failed).toEqual([]);
    const table = seen[0]?.();
    expect([...(table?.keys() ?? [])].sort()).toEqual(['demo', 'other']);
    expect(typeof table?.get('demo')?.stop).toBe('function');
  });

  it('★ 单元被摘掉（路由不在自己命名空间里）→ 那张表里不再有它', () => {
    const seen: Table[] = [];
    const plan = mountUnits([capture('demo', seen), capture('gone', [], { 'elsewhere/x': () => ({ ok: true }) })], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks,
    });

    expect(plan.failed.map((item) => item.id)).toEqual(['gone']);
    const table = seen[0]?.();
    expect([...(table?.keys() ?? [])]).toEqual(['demo']);
  });

  it('★ 整批卸载（`disposeLongTasks`）之后那张表是空的', () => {
    const seen: Table[] = [];
    const plan = mountUnits([capture('demo', seen)], { ctx: ctxWith([]), manifests: () => [], longTasks });
    const table = seen[0]?.();
    expect([...(table?.keys() ?? [])]).toEqual(['demo']);

    plan.disposeLongTasks();

    expect([...(table?.keys() ?? [])]).toEqual([]);
  });

  it('★ 表由调用方持有：先后两次 `mountUnits` 共用一张表 —— 先挂的面看得见后挂的单元，卸载只删自己那笔', () => {
    const shared = new Map<string, LongTaskRegistry<LongTaskBase>>();
    const seen: Table[] = [];
    const first = mountUnits([capture('demo', seen)], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks,
      longTaskRuns: shared,
    });
    const getter = seen[0];
    expect([...(getter?.()?.keys() ?? [])]).toEqual(['demo']);

    const second = mountUnits([capture('other', [])], {
      ctx: ctxWith([]),
      manifests: () => [],
      longTasks,
      longTaskRuns: shared,
    });
    expect([...(getter?.()?.keys() ?? [])].sort()).toEqual(['demo', 'other']);

    second.disposeLongTasks();
    expect([...(getter?.()?.keys() ?? [])]).toEqual(['demo']);

    first.disposeLongTasks();
    expect([...(getter?.()?.keys() ?? [])]).toEqual([]);
  });
});
