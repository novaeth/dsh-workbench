import { describe, expect, it } from 'vitest';
import type {
  LongTaskSnapshot,
  LongTaskStageContext,
  LongTaskTreeRegistry,
} from '../../../contract/long-task/tree.js';
import type { HumanWaitPort, HumanWaitResult } from '../../../contract/long-task/wait.js';
import { HumanWaitUnavailableError } from '../../../contract/long-task/wait.js';
import { createLongTaskTreeRegistry } from '../long-task-tree.js';

const flush = async (): Promise<void> => {
  for (let step = 0; step < 8; step += 1) await Promise.resolve();
};

function clockOf(start = '2026-12-01T02:00:00.000Z'): { now: () => string } {
  let at = Date.parse(start);
  return {
    now: () => {
      const value = new Date(at).toISOString();
      at += 1000;
      return value;
    },
  };
}

function idsOf(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return 'run-' + String(n);
  };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function settleOf(runs: LongTaskTreeRegistry): Promise<LongTaskSnapshot> {
  return new Promise((resolve) => {
    const off = runs.onChange((change) => {
      if (change.kind !== 'settle') return;
      off();
      resolve(change.snapshot);
    });
  });
}

function engineOf(
  stages: Parameters<typeof createLongTaskTreeRegistry>[0]['stages'],
  over: Partial<Parameters<typeof createLongTaskTreeRegistry>[0]> = {},
): { runs: LongTaskTreeRegistry } {
  const runs = createLongTaskTreeRegistry(
    { key: 'release', stoppable: true, stages, ...over },
    { now: clockOf().now, nextId: idsOf() },
  );
  return { runs };
}

function humanOf(ctx: LongTaskStageContext): HumanWaitPort {
  if (ctx.human === undefined) throw new Error('阶段没有等待端口');
  return ctx.human;
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : String(error);
}

function reasonOf(error: unknown): string | undefined {
  return error instanceof HumanWaitUnavailableError ? error.reason : undefined;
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

describe('长任务阶段树：等待状态机', () => {
  it('★★ 进入等待：own = waiting，快照带 wait 与 waitSeq，干预与重查入口都在', async () => {
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('waiting');
    expect(stage?.waitSeq).toBe(1);
    expect(stage?.wait).toEqual({
      mode: 'manual',
      timedOut: false,
      checking: false,
      checks: 0,
      since: expect.any(String),
      idleSince: expect.any(String),
      timeoutMs: 10000,
    });
    expect(stage?.intervention?.hint).toBe('灰度 10%');
    expect(stage?.resumable).toBe(true);
    runs.stop(started.id);
    const done = await settled;
    expect(done.status).toBe('stopped');
  });

  it('★★ 停止：等待立刻以 AbortError 结束，不卡在 stopping', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          try {
            await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          } catch (error) {
            caught = error;
          }
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    expect(runs.snapshot(started.id)?.status).toBe('needs-human');
    expect(runs.stop(started.id)).toBe(true);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
    const done = await settled;
    expect(done.status).toBe('stopped');
    expect(done.stages[0]?.state).toBe('stopped');
    expect(done.stages[0]?.wait).toBeUndefined();
    expect(done.stages[0]?.waitSeq).toBe(1);
    expect(nameOf(caught)).toBe('AbortError');
  });

  it('★★ 停止后再进等待：AbortError', async () => {
    let port: HumanWaitPort | undefined;
    const gate = deferred();
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          port = humanOf(ctx);
          await gate.promise;
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    runs.stop(started.id);
    gate.resolve();
    await settled;
    let caught: unknown;
    try {
      await port?.wait({ title: '确认发布', hint: '灰度 10%' }, {});
    } catch (error) {
      caught = error;
    }
    expect(nameOf(caught)).toBe('AbortError');
  });

  it('★★ settled 后再进等待：unknown-step', async () => {
    let port: HumanWaitPort | undefined;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          port = humanOf(ctx);
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    await settled;
    let caught: unknown;
    try {
      await port?.wait({ title: '确认发布', hint: '灰度 10%' }, {});
    } catch (error) {
      caught = error;
    }
    expect(reasonOf(caught)).toBe('unknown-step');
  });

  it('★★ 同一个节点不能同时有两条等待：第二条 unknown-step', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          const first: Promise<HumanWaitResult> = humanOf(ctx).wait({ title: '确认发布', hint: '第一次' }, {});
          first.catch(() => undefined);
          try {
            await humanOf(ctx).wait({ title: '确认发布', hint: '第二次' }, {});
          } catch (error) {
            caught = error;
          }
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    expect(reasonOf(caught)).toBe('unknown-step');
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('waiting');
    expect(stage?.waitSeq).toBe(1);
    runs.stop(started.id);
    await settled;
  });

  it('★★ title-only 的等待入口直接拒绝：至少要 hint / actions / fields 之一', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          try {
            await humanOf(ctx).wait({ title: '确认发布' }, {});
          } catch (error) {
            caught = error;
          }
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(caught instanceof Error && caught.message.includes('hint')).toBe(true);
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.wait).toBeUndefined();
    expect(stage?.waitSeq).toBeUndefined();
  });

  it('★★ bind 到 pending 兄弟与不存在的路径：都 unknown-step', async () => {
    let caught: unknown;
    let missing: unknown;
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          ctx.child('one', '一');
          ctx.child('two', '二');
          try {
            await humanOf(ctx).bind('two').wait({ title: '确认', hint: '还在排队' }, {});
          } catch (error) {
            caught = error;
          }
          try {
            await humanOf(ctx).bind('nope').wait({ title: '确认', hint: '没有这一步' }, {});
          } catch (error) {
            missing = error;
          }
          ctx.skip('不跑了');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(reasonOf(caught)).toBe('unknown-step');
    expect(reasonOf(missing)).toBe('unknown-step');
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.state).toBe('skipped');
    expect(done.stages[0]?.children.map((one) => one.state)).toEqual(['skipped', 'skipped']);
  });

  it('★★ childHandle.done：先清掉子阶段身上的等待再收尾', async () => {
    let caught: unknown;
    let doneCaught: unknown;
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const child = ctx.child('build', '构建');
          child.enter();
          const pending = humanOf(ctx).bind('build').wait({ title: '确认', hint: '构建还在等' }, {});
          pending.catch((error) => {
            caught = error;
          });
          child.done();
          try {
            await humanOf(ctx).bind('build').wait({ title: '确认', hint: '已经收尾了' }, {});
          } catch (error) {
            doneCaught = error;
          }
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('ok');
    const child = done.stages[0]?.children[0];
    expect(child?.state).toBe('done');
    expect(child?.wait).toBeUndefined();
    expect(child?.waitSeq).toBe(1);
    expect(nameOf(caught)).toBe('AbortError');
    expect(reasonOf(doneCaught)).toBe('unknown-step');
  });

  it('★★ attempt 重试：丢弃子树前先清掉子层等待', async () => {
    let calls = 0;
    const caught: unknown[] = [];
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        attempts: 2,
        run: async (ctx) => {
          calls += 1;
          if (calls === 2) return;
          const child = ctx.child('build', '构建');
          child.enter();
          const pending = humanOf(ctx).bind('build').wait({ title: '确认', hint: '构建还在等' }, {});
          pending.catch((error) => {
            caught.push(error);
          });
          throw new Error('flaky');
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('ok');
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.attempt).toBe(2);
    expect(stage?.children).toHaveLength(0);
    expect(caught).toHaveLength(1);
    expect(nameOf(caught[0])).toBe('AbortError');
  });

  it('★★ attempt 重试后再进等待：waitSeq 单调递增、旧 deferred 已消费', async () => {
    let calls = 0;
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        attempts: 2,
        run: async (ctx) => {
          calls += 1;
          if (calls === 1) {
            const pending = humanOf(ctx).wait({ title: '确认', hint: '第一次' }, {});
            pending.catch((error) => {
              caught = error;
            });
            throw new Error('flaky');
          }
          await humanOf(ctx).wait({ title: '确认', hint: '第二次' }, {});
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.attempt).toBe(2);
    expect(stage?.state).toBe('waiting');
    expect(stage?.waitSeq).toBe(2);
    expect(stage?.wait?.checks).toBe(0);
    expect(nameOf(caught)).toBe('AbortError');
    runs.stop(started.id);
    const done = await settled;
    expect(done.status).toBe('stopped');
    expect(done.stages[0]?.wait).toBeUndefined();
    expect(done.stages[0]?.waitSeq).toBe(2);
  });

  it('★★ 成功收尾：wait 清空、waitSeq 保留、旧等待以 AbortError 结束', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          const pending = humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          pending.catch((error) => {
            caught = error;
          });
          ctx.log('不用等了');
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('ok');
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('done');
    expect(stage?.wait).toBeUndefined();
    expect(stage?.waitSeq).toBe(1);
    expect(nameOf(caught)).toBe('AbortError');
  });

  it('★★ 失败收尾：wait 清空、waitSeq 保留', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          const pending = humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          pending.catch((error) => {
            caught = error;
          });
          throw new Error('boom');
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('failed');
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('failed');
    expect(stage?.wait).toBeUndefined();
    expect(stage?.waitSeq).toBe(1);
    expect(nameOf(caught)).toBe('AbortError');
  });

  it('★★ 外部结束：执行体返回时子阶段还在等，收尾也要清掉它的等待', async () => {
    let caught: unknown;
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const child = ctx.child('build', '构建');
          child.enter();
          const pending = humanOf(ctx).bind('build').wait({ title: '确认', hint: '构建还在等' }, {});
          pending.catch((error) => {
            caught = error;
          });
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('failed');
    expect(done.stages[0]?.why).toContain('子阶段还没结束');
    expect(done.stages[0]?.children[0]?.wait).toBeUndefined();
    expect(done.stages[0]?.children[0]?.waitSeq).toBe(1);
    expect(nameOf(caught)).toBe('AbortError');
    expect(runs.snapshot(started.id)?.stages[0]?.children[0]?.state).toBe('waiting');
  });

  it('★★ 等待中 log：只追加事件，own 不回 running，干预与 handlers 不清', async () => {
    let captured: LongTaskStageContext | undefined;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          captured = ctx;
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const holder = captured;
    if (holder === undefined) throw new Error('没有拿到阶段上下文');
    holder.log('还在等');
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('waiting');
    expect(stage?.intervention?.title).toBe('确认发布');
    expect(stage?.resumable).toBe(true);
    expect(stage?.events.at(-1)?.text).toBe('还在等');
    runs.stop(started.id);
    await settled;
  });

  it('★★ 非等待节点 log：仍回 running 并清掉 handlers（旧行为）', async () => {
    const gate = deferred();
    let rechecked = 0;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          ctx.need({ title: '确认发布', hint: '灰度 10%' }, { recheck: () => { rechecked += 1; } });
          ctx.log('继续了');
          await gate.promise;
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('running');
    expect(stage?.intervention).toBeUndefined();
    expect(stage?.resumable).toBeUndefined();
    expect(stage?.events.at(-1)?.text).toBe('继续了');
    expect(runs.recheck(started.id, 'gray')).toBe(false);
    expect(rechecked).toBe(0);
    gate.resolve();
    await settled;
  });

  it('★★ 等待中禁止 need / child / skip，子阶段 enter 与 retry 是 no-op', async () => {
    let captured: LongTaskStageContext | undefined;
    const errors: unknown[] = [];
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          captured = ctx;
          const child = ctx.child('build', '构建');
          child.enter();
          const childWait = humanOf(ctx).bind('build').wait({ title: '确认', hint: '构建还在等' }, {});
          childWait.catch(() => undefined);
          child.enter();
          child.retry();
          const ownWait = humanOf(ctx).wait({ title: '确认', hint: '父阶段也在等' }, {});
          ownWait.catch(() => undefined);
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const holder = captured;
    if (holder === undefined) throw new Error('没有拿到阶段上下文');
    for (const write of [
      () => holder.need({ title: '再来一次', hint: 'x' }),
      () => holder.child('again', '再来'),
      () => holder.skip('不想做了'),
    ]) {
      try {
        write();
      } catch (error) {
        errors.push(error);
      }
    }
    expect(errors).toHaveLength(3);
    const stage = runs.snapshot(started.id)?.stages[0];
    expect(stage?.state).toBe('waiting');
    const child = stage?.children[0];
    expect(child?.state).toBe('waiting');
    expect(child?.attempt).toBe(1);
    expect(child?.waitSeq).toBe(1);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 快照按值复制 wait：两次快照不共享对象，改旧快照不影响节点', async () => {
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          await humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, {});
          await untilAbort(ctx.signal);
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const one = runs.snapshot(started.id)?.stages[0]?.wait;
    const two = runs.snapshot(started.id)?.stages[0]?.wait;
    expect(one).toEqual(two);
    expect(one).not.toBe(two);
    if (one === undefined) throw new Error('没有等待状态');
    Object.assign(one, { checks: 99 });
    expect(runs.snapshot(started.id)?.stages[0]?.wait?.checks).toBe(0);
    expect(two?.checks).toBe(0);
    runs.stop(started.id);
    await settled;
  });
});
