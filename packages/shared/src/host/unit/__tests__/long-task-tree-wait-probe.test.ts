import { describe, expect, it, vi } from 'vitest';
import type {
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageContext,
  LongTaskStageWait,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '../../../contract/long-task/tree.js';
import { longTaskStageById } from '../../../contract/long-task/tree.js';
import type { HumanWaitOptions, HumanWaitPort, HumanWaitResult } from '../../../contract/long-task/wait.js';
import { HumanWaitTimeoutError } from '../../../contract/long-task/wait.js';
import { createLongTaskTreeRegistry } from '../long-task-tree.js';
import { TreeEngine } from '../long-task-tree/engine.js';
import { abortError, findNode } from '../long-task-tree/types.js';

type Stages = LongTaskTreeDefinition<unknown>['stages'];

const NO_STATS = {
  autoEntries: 0,
  probes: 0,
  rechecks: 0,
  probeResumes: 0,
  userResumes: 0,
  answerResumes: 0,
  errorDegrades: 0,
  deadlineDegrades: 0,
  idleDegrades: 0,
};

interface Timeline {
  readonly clock: () => number;
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly slept: number[];
  waiting(): number;
  elapsed(): number;
  step(count?: number): Promise<void>;
}

function timelineOf(start = '2026-12-01T02:00:00.000Z'): Timeline {
  let at = Date.parse(start);
  const slept: number[] = [];
  const pending: Array<() => void> = [];
  const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(abortError());
        return;
      }
      let done = false;
      const go = (): void => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          reject(abortError());
          return;
        }
        at += ms;
        slept.push(ms);
        resolve();
      };
      const onAbort = (): void => {
        if (done) return;
        done = true;
        const index = pending.indexOf(go);
        if (index >= 0) pending.splice(index, 1);
        reject(abortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      pending.push(go);
    });
  return {
    clock: () => at,
    sleep,
    slept,
    waiting: () => pending.length,
    elapsed: () => at - Date.parse(start),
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

class ProbeTree<S> extends TreeEngine<S> {
  probeAt(id: string, stageId: string): string | Promise<string> {
    const run = this.runs.get(id);
    const node = run === undefined ? undefined : findNode(run.stages, stageId);
    if (run === undefined || node === undefined) return 'unknown';
    return this.probeWait(run, node);
  }

  confirmAt(id: string, stageId: string): boolean {
    const run = this.runs.get(id);
    const node = run === undefined ? undefined : findNode(run.stages, stageId);
    const handler = node?.handlers?.confirm;
    if (handler === undefined) return false;
    handler();
    return true;
  }
}

function engineOf(
  stages: Stages,
  timeline: Timeline,
  over: Partial<LongTaskTreeDefinition<unknown>> = {},
): ProbeTree<unknown> {
  let seq = 0;
  return new ProbeTree<unknown>(
    { key: 'release', stoppable: true, stages, ...over },
    {
      clock: timeline.clock,
      sleep: timeline.sleep,
      nextId: () => {
        seq += 1;
        return 'run-' + String(seq);
      },
    },
  );
}

function humanOf(ctx: LongTaskStageContext<unknown>): HumanWaitPort {
  if (ctx.human === undefined) throw new Error('阶段没有等待端口');
  return ctx.human;
}

function asking(options: HumanWaitOptions): (ctx: LongTaskStageContext<unknown>) => Promise<HumanWaitResult> {
  return (ctx) => humanOf(ctx).wait({ title: '确认发布', hint: '灰度 10%' }, options);
}

function stageOf(runs: LongTaskTreeRegistry, id: string, stageId = 'gray'): LongTaskStage | undefined {
  const snapshot = runs.snapshot(id);
  if (snapshot === null) return undefined;
  return longTaskStageById(snapshot.stages, stageId) ?? undefined;
}

function waitOf(runs: LongTaskTreeRegistry, id: string, stageId = 'gray'): LongTaskStageWait | undefined {
  return stageOf(runs, id, stageId)?.wait;
}

function settleOf(runs: {
  onChange(listener: (change: LongTaskTreeChange) => void): () => void;
}): Promise<LongTaskSnapshot> {
  return new Promise((resolve) => {
    const off = runs.onChange((change) => {
      if (change.kind !== 'settle') return;
      off();
      resolve(change.snapshot);
    });
  });
}

async function drainUntil(ready: () => boolean, limit = 800): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    if (ready()) return;
    await Promise.resolve();
  }
  throw new Error('条件没有在预定步数内成立');
}

async function flush(times = 30): Promise<void> {
  for (let step = 0; step < times; step += 1) await Promise.resolve();
}

function nameOf(error: unknown): string {
  return error instanceof Error ? error.name : String(error);
}

describe('长任务阶段树：探测循环', () => {
  it('★★ 预检为真：直接 resumed(probe)，不进入等待', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let result: HumanWaitResult | undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            result = await humanOf(ctx).wait(
              { title: '确认发布', hint: '灰度 10%' },
              {
                check: () => {
                  calls += 1;
                  return true;
                },
              },
            );
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(result).toEqual({ resumed: 'probe' });
    expect(calls).toBe(1);
    expect(done.status).toBe('ok');
    const stage = longTaskStageById(done.stages, 'gray');
    expect(stage?.state).toBe('done');
    expect(stage?.wait).toBeUndefined();
    expect(stage?.waitSeq).toBeUndefined();
    expect(done.waitStats).toBeUndefined();
    expect(timeline.waiting()).toBe(0);
  });

  it('★★ 预检为假：进入等待，autoEntries 记一次', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checks: 0, checking: false, timeoutMs: 10000 });
    expect(runs.snapshot(started.id)?.waitStats).toEqual({ ...NO_STATS, autoEntries: 1 });
    expect(timeline.waiting()).toBe(1);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 预检抛错：先记一次 error，再错一次就降级', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let error: unknown;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            try {
              await asking({
                everyMs: 1000,
                errorsBeforeManual: 2,
                check: () => {
                  calls += 1;
                  throw new Error('boom');
                },
              })(ctx);
            } catch (caught) {
              error = caught;
            }
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(calls).toBe(1);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checks: 0 });
    await timeline.step();
    expect(waitOf(runs, started.id)).toMatchObject({
      mode: 'manual',
      checks: 1,
      degradeReason: 'errors',
      lastCheckResult: 'error',
    });
    expect(runs.snapshot(started.id)?.waitStats?.errorDegrades).toBe(1);
    expect(timeline.waiting()).toBe(0);
    runs.stop(started.id);
    await settled;
    expect(nameOf(error)).toBe('AbortError');
  });

  it('★★ 预检与 signal race：停止立刻 AbortError，不等 checkTimeoutMs', async () => {
    const timeline = timelineOf();
    let error: unknown;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            try {
              await asking({ check: () => new Promise<boolean>(() => undefined) })(ctx);
            } catch (caught) {
              error = caught;
            }
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => timeline.waiting() === 1);
    expect(stageOf(runs, started.id)?.state).toBe('running');
    runs.stop(started.id);
    const done = await settled;
    expect(nameOf(error)).toBe('AbortError');
    expect(done.status).toBe('stopped');
    expect(timeline.waiting()).toBe(0);
  });

  it('★★ 预检超时：记一次 error 后照常进入等待', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let error: unknown;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            try {
              await asking({
                everyMs: 1000,
                errorsBeforeManual: 2,
                check: () => {
                  calls += 1;
                  return new Promise<boolean>(() => undefined);
                },
              })(ctx);
            } catch (caught) {
              error = caught;
            }
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => timeline.waiting() === 1);
    expect(stageOf(runs, started.id)?.state).toBe('running');
    await timeline.step();
    expect(timeline.slept).toEqual([10000]);
    expect(calls).toBe(1);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checks: 0 });
    await timeline.step(2);
    expect(timeline.slept).toEqual([10000, 1000, 10000]);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'manual', degradeReason: 'errors', checks: 1 });
    expect(runs.snapshot(started.id)?.waitStats?.errorDegrades).toBe(1);
    runs.stop(started.id);
    await settled;
    expect(nameOf(error)).toBe('AbortError');
  });

  it('★★ 退避（常量式）：1000 → 2000 → 4000 → 8000', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 1000, check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(4);
    expect(timeline.slept).toEqual([1000, 2000, 4000, 8000]);
    expect(waitOf(runs, started.id)?.checks).toBe(4);
    expect(waitOf(runs, started.id)?.mode).toBe('auto');
    expect(runs.snapshot(started.id)?.waitStats?.probes).toBe(4);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 退避（函数式）：直接取 f(n) 并钳到 250..60000，不翻倍', async () => {
    const timeline = timelineOf();
    const seen: number[] = [];
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: (n) => {
              seen.push(n);
              return n === 1 ? 100 : 90000;
            },
            check: () => false,
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(4);
    expect(seen.slice(0, 4)).toEqual([1, 2, 3, 4]);
    expect(timeline.slept).toEqual([250, 60000, 60000, 60000]);
    expect(waitOf(runs, started.id)?.checks).toBe(4);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 错误与返回假共用同一条间隔序列', async () => {
    const timeline = timelineOf();
    let calls = 0;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: 1000,
            check: () => {
              calls += 1;
              if (calls === 1) return false;
              throw new Error('boom');
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(4);
    expect(timeline.slept).toEqual([1000, 2000, 4000, 8000]);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checks: 4, lastCheckResult: 'error' });
    runs.stop(started.id);
    await settled;
  });

  it('★★ 探测超时：摘除在飞、error+1、checking=false，迟到结果丢弃', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let release: (value: boolean) => void = () => undefined;
    let seen: AbortSignal | undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: 1000,
            checkTimeoutMs: 1500,
            check: (signal) => {
              calls += 1;
              if (calls === 1) return false;
              seen = signal;
              return new Promise<boolean>((resolve) => {
                release = resolve;
              });
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step();
    expect(waitOf(runs, started.id)?.checking).toBe(true);
    expect(runs.probeAt(started.id, 'gray')).toBe('checking');
    await timeline.step();
    expect(timeline.slept).toEqual([1000, 1500]);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checking: false, checks: 1, lastCheckResult: 'error' });
    expect(seen?.aborted).toBe(true);
    expect(runs.snapshot(started.id)?.waitStats?.probes).toBe(1);
    release(true);
    await flush();
    expect(stageOf(runs, started.id)?.state).toBe('waiting');
    expect(waitOf(runs, started.id)).toMatchObject({ checks: 1, checking: false });
    runs.stop(started.id);
    await settled;
  });

  it('★★ 纯手动等待没有 check：probe 返回 unavailable', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({}) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(await runs.probeAt(started.id, 'gray')).toBe('unavailable');
    expect(timeline.waiting()).toBe(0);
    expect(runs.snapshot(started.id)?.waitStats).toEqual(NO_STATS);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 人工复查为真：auto 下 resumed(probe)，不计 checks', async () => {
    const timeline = timelineOf();
    let calls = 0;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            check: () => {
              calls += 1;
              return calls > 1;
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(await runs.probeAt(started.id, 'gray')).toBe('resumed');
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.waitStats).toEqual({ ...NO_STATS, autoEntries: 1, rechecks: 1, probeResumes: 1 });
    expect(timeline.waiting()).toBe(0);
  });

  it('★★ 人工复查不推进节奏、不计 checks：开始与结束各 changed 一次', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 1000, check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step();
    let changes = 0;
    runs.onChange(() => {
      changes += 1;
    });
    expect(await runs.probeAt(started.id, 'gray')).toBe('no');
    expect(changes).toBe(2);
    expect(waitOf(runs, started.id)).toMatchObject({ checks: 1, lastCheckResult: 'no' });
    expect(runs.snapshot(started.id)?.waitStats?.rechecks).toBe(1);
    await timeline.step();
    expect(timeline.slept).toEqual([1000, 2000]);
    expect(waitOf(runs, started.id)?.checks).toBe(2);
    runs.stop(started.id);
    await settled;
  });

  it('★★ manual 下 probe 为真只更新 lastCheckResult 并返回 ready', async () => {
    const timeline = timelineOf();
    let result: HumanWaitResult | undefined;
    let answered: Readonly<Record<string, string>> | undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            result = await humanOf(ctx).wait(
              { title: '确认发布', hint: '等回执', fields: [{ key: 'code', label: '验证码' }] },
              {
                check: () => true,
                answer: (values) => {
                  answered = values;
                },
              },
            );
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(waitOf(runs, started.id)?.mode).toBe('manual');
    expect(await runs.probeAt(started.id, 'gray')).toBe('ready');
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'manual', checks: 0, lastCheckResult: 'ok' });
    expect(waitOf(runs, started.id)?.lastCheckAt).toEqual(expect.any(String));
    expect(runs.answer(started.id, 'gray', { code: '123456' })).toBe(true);
    const done = await settled;
    expect(result).toEqual({ resumed: 'answer', values: { code: '123456' } });
    expect(answered).toEqual({ code: '123456' });
    expect(done.waitStats).toEqual({ ...NO_STATS, rechecks: 1, answerResumes: 1 });
  });

  it('★★ 连续 5 次错误降级：保留 handlers，确认还能恢复', async () => {
    const timeline = timelineOf();
    let calls = 0;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: 1000,
            check: () => {
              calls += 1;
              if (calls === 1) return false;
              throw new Error('boom');
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(5);
    expect(timeline.slept).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'manual', checks: 5, degradeReason: 'errors', checking: false });
    expect(timeline.waiting()).toBe(0);
    expect(runs.confirmAt(started.id, 'gray')).toBe(true);
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.waitStats).toEqual({ ...NO_STATS, autoEntries: 1, probes: 5, errorDegrades: 1, userResumes: 1 });
  });

  it('★★ maxMs 到期（默认 manual）：写 timedOut 与 degradeReason，保留 handlers', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 3000, maxMs: 5000, check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(2);
    expect(timeline.slept).toEqual([3000, 2000]);
    expect(waitOf(runs, started.id)).toMatchObject({
      mode: 'manual',
      timedOut: true,
      degradeReason: 'deadline',
      checking: false,
      checks: 1,
    });
    expect(timeline.waiting()).toBe(0);
    expect(runs.snapshot(started.id)?.waitStats?.deadlineDegrades).toBe(1);
    expect(runs.confirmAt(started.id, 'gray')).toBe(true);
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.waitStats).toEqual({ ...NO_STATS, autoEntries: 1, probes: 1, userResumes: 1, deadlineDegrades: 1 });
  });

  it('★★ maxMs 到期 onTimeout=return：走 finishWait 后返回 expired', async () => {
    const timeline = timelineOf();
    let result: HumanWaitResult | undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            result = await asking({ everyMs: 3000, maxMs: 5000, onTimeout: 'return', check: () => false })(ctx);
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(2);
    const done = await settled;
    expect(result).toEqual({ expired: true });
    expect(done.status).toBe('ok');
    const stage = longTaskStageById(done.stages, 'gray');
    expect(stage?.state).toBe('done');
    expect(stage?.wait).toBeUndefined();
    expect(stage?.waitSeq).toBe(1);
    expect(done.waitStats).toEqual({ ...NO_STATS, autoEntries: 1, probes: 1 });
    expect(timeline.waiting()).toBe(0);
  });

  it('★★ maxMs 到期 onTimeout=fail：wait 抛 HumanWaitTimeoutError', async () => {
    const timeline = timelineOf();
    let error: unknown;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: async (ctx) => {
            try {
              await asking({ everyMs: 3000, maxMs: 5000, onTimeout: 'fail', check: () => false })(ctx);
            } catch (caught) {
              error = caught;
            }
          },
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(2);
    const done = await settled;
    expect(error).toBeInstanceOf(HumanWaitTimeoutError);
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.wait).toBeUndefined();
    expect(done.waitStats).toEqual({ ...NO_STATS, autoEntries: 1, probes: 1 });
  });

  it('★★ maxMs 只对 auto：纯手动等待没有定时器、也不按时间降级', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ maxMs: 1000 }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    expect(waitOf(runs, started.id)?.mode).toBe('manual');
    expect(timeline.waiting()).toBe(0);
    expect(timeline.slept).toEqual([]);
    await flush();
    expect(waitOf(runs, started.id)?.timedOut).toBe(false);
    runs.stop(started.id);
    await settled;
  });

  it('★★ idleStopMs 默认关闭：连探 4 次也不降级', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(4);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'auto', checks: 4 });
    expect(waitOf(runs, started.id)?.degradeReason).toBeUndefined();
    expect(runs.snapshot(started.id)?.waitStats?.idleDegrades).toBe(0);
    runs.stop(started.id);
    await settled;
  });

  it('★★ idleStopMs 开启：按 idleSince 降级为 manual', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 3000, idleStopMs: 5000, check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step(2);
    expect(timeline.slept).toEqual([3000, 2000]);
    expect(timeline.elapsed()).toBe(5000);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'manual', degradeReason: 'idle', timedOut: false, checking: false });
    expect(runs.snapshot(started.id)?.waitStats?.idleDegrades).toBe(1);
    expect(timeline.waiting()).toBe(0);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 人工复查刷新 idleSince：空闲兜底被推后', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 3000, idleStopMs: 5000, check: () => false }) }], timeline);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step();
    expect(timeline.elapsed()).toBe(3000);
    expect(await runs.probeAt(started.id, 'gray')).toBe('no');
    await timeline.step(2);
    expect(timeline.elapsed()).toBe(8000);
    expect(timeline.slept).toEqual([3000, 2000, 3000]);
    expect(waitOf(runs, started.id)).toMatchObject({ mode: 'manual', degradeReason: 'idle', checks: 2 });
    expect(runs.snapshot(started.id)?.waitStats?.rechecks).toBe(1);
    expect(runs.snapshot(started.id)?.waitStats?.idleDegrades).toBe(1);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 降级时探针在飞：checking=false 且探针 signal 被 abort', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let seen: AbortSignal | undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: 250,
            maxMs: 1000,
            checkTimeoutMs: 10000,
            check: (signal) => {
              calls += 1;
              if (calls === 1) return false;
              seen = signal;
              return new Promise<boolean>(() => undefined);
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    await timeline.step();
    expect(waitOf(runs, started.id)?.checking).toBe(true);
    expect(seen?.aborted).toBe(false);
    await timeline.step();
    expect(timeline.slept).toEqual([250, 750]);
    expect(waitOf(runs, started.id)).toMatchObject({
      mode: 'manual',
      degradeReason: 'deadline',
      checking: false,
      timedOut: true,
    });
    expect(seen?.aborted).toBe(true);
    expect(timeline.waiting()).toBe(0);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 自动拍不 bump：changed 次数与 run.at 都不变', async () => {
    const timeline = timelineOf();
    const runs = engineOf([{ id: 'gray', title: '灰度', run: asking({ everyMs: 1000, check: () => false }) }], timeline);
    let changes = 0;
    runs.onChange(() => {
      changes += 1;
    });
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    const enteredAt = runs.snapshot(started.id)?.at;
    const enteredChanges = changes;
    expect(enteredChanges).toBeGreaterThan(0);
    await timeline.step(3);
    expect(waitOf(runs, started.id)?.checks).toBe(3);
    expect(runs.snapshot(started.id)?.waitStats?.probes).toBe(3);
    expect(changes).toBe(enteredChanges);
    expect(runs.snapshot(started.id)?.at).toBe(enteredAt);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 单飞：人工复查在飞时自动拍跳过，不推进 checks', async () => {
    const timeline = timelineOf();
    let calls = 0;
    let release: (value: boolean) => void = () => undefined;
    const runs = engineOf(
      [
        {
          id: 'gray',
          title: '灰度',
          run: asking({
            everyMs: 1000,
            check: () => {
              calls += 1;
              if (calls === 1) return false;
              if (calls === 2) {
                return new Promise<boolean>((resolve) => {
                  release = resolve;
                });
              }
              return false;
            },
          }),
        },
      ],
      timeline,
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(runs, started.id)?.state === 'waiting');
    const pendingProbe = runs.probeAt(started.id, 'gray');
    expect(waitOf(runs, started.id)?.checking).toBe(true);
    await timeline.step();
    expect(timeline.slept).toEqual([1000]);
    expect(waitOf(runs, started.id)?.checks).toBe(0);
    expect(runs.snapshot(started.id)?.waitStats?.probes).toBe(0);
    release(false);
    expect(await pendingProbe).toBe('no');
    await flush();
    await timeline.step();
    expect(timeline.slept).toEqual([1000, 1000]);
    expect(waitOf(runs, started.id)?.checks).toBe(1);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 时源：显式 clock 优先，忽略 now', async () => {
    const start = '2026-12-01T02:00:00.000Z';
    const runs = new ProbeTree<unknown>(
      { key: 'clock', stoppable: true, stages: [{ id: 'gray', title: '灰度', run: asking({}) }] },
      {
        clock: () => Date.parse(start),
        now: () => '1999-01-01T00:00:00.000Z',
        nextId: () => 'run-1',
      },
    );
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    expect(started.at).toBe(start);
    expect(started.startedAt).toBe(start);
    expect(waitOf(runs, started.id)?.since).toBe(start);
    expect(waitOf(runs, started.id)?.idleSince).toBe(start);
    runs.stop(started.id);
    await settled;
  });

  it('★★ 选项钳制：everyMs 250..60000、checkTimeoutMs 1000..60000', async () => {
    const lower = timelineOf();
    const lowRuns = engineOf(
      [{ id: 'gray', title: '灰度', run: asking({ everyMs: 10, checkTimeoutMs: 10, check: () => false }) }],
      lower,
    );
    const lowSettled = settleOf(lowRuns);
    const lowStarted = lowRuns.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(lowRuns, lowStarted.id)?.state === 'waiting');
    expect(waitOf(lowRuns, lowStarted.id)?.timeoutMs).toBe(1000);
    await lower.step();
    expect(lower.slept).toEqual([250]);
    lowRuns.stop(lowStarted.id);
    await lowSettled;
    const upper = timelineOf();
    const highRuns = engineOf(
      [{ id: 'gray', title: '灰度', run: asking({ everyMs: 120000, checkTimeoutMs: 999999, check: () => false }) }],
      upper,
    );
    const highSettled = settleOf(highRuns);
    const highStarted = highRuns.start({ workspace: '/w/a', target: 'release' });
    await drainUntil(() => stageOf(highRuns, highStarted.id)?.state === 'waiting');
    expect(waitOf(highRuns, highStarted.id)?.timeoutMs).toBe(60000);
    await upper.step();
    expect(upper.slept).toEqual([60000]);
    highRuns.stop(highStarted.id);
    await highSettled;
  });

  it('★★ 停止：定时器全部清空，之后不再探测', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const runs = createLongTaskTreeRegistry<unknown>(
        {
          key: 'leak',
          stoppable: true,
          stages: [
            {
              id: 'gray',
              title: '灰度',
              run: asking({
                check: () => {
                  calls += 1;
                  return false;
                },
              }),
            },
          ],
        },
        { nextId: () => 'run-1' },
      );
      const settled = settleOf(runs);
      const started = runs.start({ workspace: '/w/a', target: 'release' });
      await vi.advanceTimersByTimeAsync(10);
      expect(calls).toBe(1);
      expect(stageOf(runs, started.id)?.state).toBe('waiting');
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(3000);
      expect(calls).toBe(2);
      expect(vi.getTimerCount()).toBe(1);
      runs.stop(started.id);
      const done = await settled;
      expect(done.status).toBe('stopped');
      expect(vi.getTimerCount()).toBe(0);
      const before = calls;
      await vi.advanceTimersByTimeAsync(120000);
      expect(calls).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});
