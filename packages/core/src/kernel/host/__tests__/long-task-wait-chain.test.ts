import { describe, expect, it } from 'vitest';
import {
  longTaskStageById,
  recheckRouteOf,
  runsRouteOf,
  stopRouteOf,
  waitForHuman,
} from '@dsh-workbench/shared/host-internal/base';
import { createLongTaskHost } from '@dsh-workbench/shared/host-internal/unit';
import type {
  HumanWaitPort,
  HumanWaitResult,
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageContext,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import type { UnitMountResult } from '@dsh-workbench/shared/host-internal/unit';
import { withRunsRoute } from '../unit-runs';

type Stages = LongTaskTreeDefinition<unknown>['stages'];

const UNIT = 'demo';
const WORKSPACE = '/w/a';

interface Timeline {
  readonly clock: () => number;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  waiting(): number;
  step(count?: number): Promise<void>;
}

function abortErrorOf(): Error {
  const error = new Error('等待已结束');
  error.name = 'AbortError';
  return error;
}

function timelineOf(start = '2026-12-01T02:00:00.000Z'): Timeline {
  let at = Date.parse(start);
  const pending: Array<() => void> = [];
  const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(abortErrorOf());
        return;
      }
      let done = false;
      const go = (): void => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          reject(abortErrorOf());
          return;
        }
        at += ms;
        resolve();
      };
      const onAbort = (): void => {
        if (done) return;
        done = true;
        const index = pending.indexOf(go);
        if (index >= 0) pending.splice(index, 1);
        reject(abortErrorOf());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      pending.push(go);
    });
  return {
    clock: () => at,
    sleep,
    waiting: () => pending.length,
    step: async (count = 1): Promise<void> => {
      for (let index = 0; index < count; index += 1) {
        const go = pending.shift();
        if (go === undefined) throw new Error('没有可推进的 sleep');
        go();
        for (let tick = 0; tick < 60; tick += 1) await Promise.resolve();
      }
    },
  };
}

interface Transport {
  post(resource: string, payload: unknown): Promise<unknown>;
  get(resource: string, query?: Readonly<Record<string, string>>): unknown;
}

interface RunsPage {
  readonly runs: readonly LongTaskSnapshot[];
}

interface Chain {
  readonly timeline: Timeline;
  readonly registry: LongTaskTreeRegistry<unknown>;
  readonly bumps: Array<readonly string[]>;
  readonly changes: LongTaskTreeChange[];
  readonly transport: Transport;
  dispose(): void;
}

function mountResult(): UnitMountResult {
  return { routes: { [runsRouteOf(UNIT)]: () => ({ ok: true, runs: [] }) }, registerTools: () => [] };
}

function transportOf(mounted: UnitMountResult): Transport {
  const actionOf = (resource: string): ((payload: unknown) => unknown) => {
    const action = (mounted.actions ?? []).find((item) => item.resource === resource);
    if (action === undefined) throw new Error('没有 ' + resource + ' 这条动作');
    return action.handle;
  };
  return {
    post: async (resource, payload) =>
      await actionOf(resource)(JSON.parse(JSON.stringify(payload)) as unknown),
    get: (resource, query = {}) => {
      const handler = mounted.routes[resource];
      if (handler === undefined) throw new Error('没有 ' + resource + ' 这条路由');
      return handler(new URLSearchParams(query));
    },
  };
}

function chainOf(stages: Stages): Chain {
  const timeline = timelineOf();
  const bumps: Array<readonly string[]> = [];
  const changes: LongTaskTreeChange[] = [];
  let seq = 0;
  const box = createLongTaskHost({
    unit: UNIT,
    bump: (facts) => bumps.push([...facts]),
    notifyTree: (change) => changes.push(change),
    tree: {
      clock: timeline.clock,
      sleep: timeline.sleep,
      nextId: () => {
        seq += 1;
        return 'run-' + String(seq);
      },
    },
  });
  const registry = box.host.define({ key: 'release', stoppable: true, stages });
  const mounted = withRunsRoute(mountResult(), UNIT, box.host.runs());
  return {
    timeline,
    registry,
    bumps,
    changes,
    transport: transportOf(mounted),
    dispose: () => box.dispose(),
  };
}

function portOf(ctx: LongTaskStageContext<unknown>): HumanWaitPort {
  const port = ctx.human;
  if (port === undefined) throw new Error('阶段没有等待端口');
  return port;
}

function runOf(transport: Transport, workspace = WORKSPACE): LongTaskSnapshot {
  const page = transport.get(runsRouteOf(UNIT), { path: workspace }) as RunsPage;
  const run = page.runs[0];
  if (run === undefined) throw new Error('读路由没有带回这一趟');
  return run;
}

function stageOf(run: LongTaskSnapshot, stageId = 'gray'): LongTaskStage {
  const stage = longTaskStageById(run.stages, stageId);
  if (stage === null) throw new Error('没有这一步：' + stageId);
  return stage;
}

function settleOf(registry: LongTaskTreeRegistry<unknown>): Promise<LongTaskSnapshot> {
  return new Promise((resolve) => {
    const off = registry.onChange((change) => {
      if (change.kind !== 'settle') return;
      off();
      resolve(change.snapshot);
    });
  });
}

async function within(settled: Promise<LongTaskSnapshot>, why: string): Promise<LongTaskSnapshot> {
  const budget = (async (): Promise<'timeout'> => {
    for (let step = 0; step < 4000; step += 1) await Promise.resolve();
    return 'timeout';
  })();
  const winner = await Promise.race([settled, budget]);
  if (winner === 'timeout') throw new Error(why);
  return winner;
}

async function drainUntil(ready: () => boolean, limit = 800): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error('条件没有在预定步数内成立');
}

function untilAbort(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : String(error);
}

describe('宿主整链：模块等待 → 路由 → 引擎 → 阶段收尾', () => {
  it('★★ 整链 1：模块 waitForHuman 之后，读路由快照是 needs-human 且阶段带 wait', async () => {
    const chain = chainOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await waitForHuman(ctx, { title: '确认发布', hint: '灰度 10%' }, { everyMs: 1000, check: () => false });
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => stageOf(runOf(chain.transport)).state === 'waiting');
      const run = runOf(chain.transport);
      expect(run.id).toBe(started.id);
      expect(run.status).toBe('needs-human');
      const stage = stageOf(run);
      expect(stage.wait).toMatchObject({
        mode: 'auto',
        timedOut: false,
        checking: false,
        checks: 0,
        timeoutMs: 10000,
      });
      expect(stage.wait?.since).toEqual(expect.any(String));
      expect(stage.waitSeq).toBe(1);
      expect(stage.intervention?.hint).toBe('灰度 10%');
      expect(stage.resumable).toBe(true);
      expect(run.waitStats).toMatchObject({ autoEntries: 1 });
      expect(chain.bumps.length).toBeGreaterThan(0);
      expect(chain.bumps.at(-1)).toEqual([runsRouteOf(UNIT)]);
      chain.registry.stop(started.id);
      await settle;
    } finally {
      chain.dispose();
    }
  });

  it('★★ 整链 2：自动拍 checks 增长但 facts 不动；POST check 探针为假回 no', async () => {
    const chain = chainOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await waitForHuman(ctx, { title: '确认发布', hint: '灰度 10%' }, { everyMs: 1000, check: () => false });
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => stageOf(runOf(chain.transport)).state === 'waiting');
      const enteredAt = runOf(chain.transport).at;
      const enteredChanges = chain.changes.length;
      const enteredBumps = chain.bumps.length;
      await chain.timeline.step(2);
      const ticked = runOf(chain.transport);
      expect(stageOf(ticked).wait).toMatchObject({ mode: 'auto', checks: 2, checking: false });
      expect(ticked.waitStats?.probes).toBe(2);
      expect(ticked.at).toBe(enteredAt);
      expect(chain.changes.length).toBe(enteredChanges);
      expect(chain.bumps.length).toBe(enteredBumps);
      const answered = await chain.transport.post(recheckRouteOf(UNIT), {
        id: started.id,
        stageId: 'gray',
        intent: 'check',
      });
      expect(answered).toEqual({ ok: true, result: 'no' });
      const after = runOf(chain.transport);
      expect(after.status).toBe('needs-human');
      expect(stageOf(after).wait).toMatchObject({ mode: 'auto', checks: 2, lastCheckResult: 'no' });
      expect(stageOf(after).wait?.degradeReason).toBeUndefined();
      expect(after.waitStats).toMatchObject({ probes: 2, rechecks: 1 });
      expect(after.at).not.toBe(enteredAt);
      expect(chain.changes.length).toBe(enteredChanges + 2);
      chain.registry.stop(started.id);
      await settle;
      expect(chain.timeline.waiting()).toBe(0);
    } finally {
      chain.dispose();
    }
  });

  it('★★ 整链 3：探针改为真后 POST check 回 resumed，模块 await 拿到 probe 并收尾', async () => {
    let resumed: HumanWaitResult | undefined;
    let ready = false;
    const chain = chainOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          resumed = await waitForHuman(
            ctx,
            { title: '确认发布', hint: '灰度 10%' },
            { everyMs: 3000, check: () => ready },
          );
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => stageOf(runOf(chain.transport)).state === 'waiting');
      ready = true;
      const answered = await chain.transport.post(recheckRouteOf(UNIT), {
        id: started.id,
        stageId: 'gray',
        intent: 'check',
      });
      expect(answered).toEqual({ ok: true, result: 'resumed' });
      const done = await settle;
      expect(resumed).toEqual({ resumed: 'probe' });
      expect(done.status).toBe('ok');
      expect(stageOf(done).state).toBe('done');
      expect(stageOf(done).wait).toBeUndefined();
      expect(stageOf(done).waitSeq).toBe(1);
      expect(done.waitStats).toMatchObject({ autoEntries: 1, rechecks: 1, probeResumes: 1 });
      expect(runOf(chain.transport).status).toBe('ok');
      expect(chain.changes.at(-1)?.kind).toBe('settle');
      expect(chain.timeline.waiting()).toBe(0);
    } finally {
      chain.dispose();
    }
  });

  it('★★ 整链 4：纯手动等待 POST confirm 回 resumed user，阶段 done（点了有反应）', async () => {
    let resumed: HumanWaitResult | undefined;
    const chain = chainOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          resumed = await waitForHuman(ctx, { title: '确认发布', hint: '灰度 10%' }, {});
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => stageOf(runOf(chain.transport)).state === 'waiting');
      const before = runOf(chain.transport);
      expect(before.status).toBe('needs-human');
      expect(stageOf(before).wait).toMatchObject({ mode: 'manual', checks: 0 });
      expect(stageOf(before).resumable).toBe(true);
      expect(stageOf(before).intervention?.title).toBe('确认发布');
      const answered = await chain.transport.post(recheckRouteOf(UNIT), {
        id: started.id,
        stageId: 'gray',
        intent: 'confirm',
      });
      expect(answered).toEqual({ ok: true, resumed: true });
      const done = await settle;
      expect(resumed).toEqual({ resumed: 'user' });
      expect(done.status).toBe('ok');
      expect(stageOf(done).state).toBe('done');
      expect(stageOf(done).wait).toBeUndefined();
      expect(stageOf(done).waitSeq).toBe(1);
      expect(done.waitStats).toMatchObject({ autoEntries: 0, rechecks: 0, userResumes: 1 });
      expect(runOf(chain.transport).status).toBe('ok');
    } finally {
      chain.dispose();
    }
  });

  it('★★ 整链 5：等待中 POST stop，waitForHuman 收到 AbortError，整趟 stopped 不卡在 stopping', async () => {
    let caught: unknown;
    let aborted = false;
    const chain = chainOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          try {
            await waitForHuman(ctx, { title: '确认发布', hint: '灰度 10%' }, { everyMs: 1000, check: () => false });
          } catch (error) {
            caught = error;
          }
          await untilAbort(ctx.signal);
          aborted = true;
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => stageOf(runOf(chain.transport)).state === 'waiting');
      expect(runOf(chain.transport).status).toBe('needs-human');
      expect(chain.timeline.waiting()).toBe(1);
      const ack = chain.transport.post(stopRouteOf(UNIT), { id: started.id, workspace: WORKSPACE });
      expect(runOf(chain.transport).status).toBe('stopping');
      expect(await ack).toEqual({ ok: true, stopped: true });
      const done = await within(settle, '停止后没有收尾，卡在 stopping');
      expect(done.status).toBe('stopped');
      expect(runOf(chain.transport).status).toBe('stopped');
      expect(stageOf(done).state).toBe('stopped');
      expect(stageOf(done).wait).toBeUndefined();
      expect(stageOf(done).waitSeq).toBe(1);
      expect(nameOf(caught)).toBe('AbortError');
      expect(aborted).toBe(true);
      expect(chain.timeline.waiting()).toBe(0);
      expect(chain.changes.some((change) => change.kind === 'stop' && change.snapshot.status === 'stopping')).toBe(true);
      expect(chain.changes.at(-1)?.kind).toBe('settle');
    } finally {
      chain.dispose();
    }
  });

  it('★★ 整链 6：一个 run 两个等待节点，confirm 只结束被点那个', async () => {
    const chain = chainOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const first = ctx.child('a', '甲');
          const second = ctx.child('b', '乙');
          first.enter();
          second.enter();
          const port = portOf(ctx);
          await Promise.all([
            waitForHuman({ human: port.bind('a') }, { title: '甲', hint: '等甲' }, {}).then(() => {
              first.done();
            }),
            waitForHuman({ human: port.bind('b') }, { title: '乙', hint: '等乙' }, {}).then(() => {
              second.done();
            }),
          ]);
        },
      },
    ]);
    try {
      const settle = settleOf(chain.registry);
      const started = chain.registry.start({ workspace: WORKSPACE, target: 'release' });
      await drainUntil(() => {
        const children = runOf(chain.transport).stages[0]?.children ?? [];
        return children.length === 2 && children.every((child) => child.state === 'waiting');
      });
      const both = runOf(chain.transport);
      expect(both.status).toBe('needs-human');
      expect(stageOf(both, 'release.a').waitSeq).toBe(1);
      expect(stageOf(both, 'release.b').waitSeq).toBe(1);
      const one = await chain.transport.post(recheckRouteOf(UNIT), {
        id: started.id,
        stageId: 'release.a',
        intent: 'confirm',
      });
      expect(one).toEqual({ ok: true, resumed: true });
      await drainUntil(() => stageOf(runOf(chain.transport), 'release.a').state === 'done');
      const between = runOf(chain.transport);
      expect(between.status).toBe('needs-human');
      expect(stageOf(between, 'release.a').state).toBe('done');
      expect(stageOf(between, 'release.b').state).toBe('waiting');
      expect(stageOf(between, 'release.b').wait?.mode).toBe('manual');
      const two = await chain.transport.post(recheckRouteOf(UNIT), {
        id: started.id,
        stageId: 'release.b',
        intent: 'confirm',
      });
      expect(two).toEqual({ ok: true, resumed: true });
      const done = await settle;
      expect(done.status).toBe('ok');
      expect(stageOf(done, 'release.a').state).toBe('done');
      expect(stageOf(done, 'release.b').state).toBe('done');
      expect(done.waitStats).toMatchObject({ autoEntries: 0, rechecks: 0, userResumes: 2 });
    } finally {
      chain.dispose();
    }
  });
});
