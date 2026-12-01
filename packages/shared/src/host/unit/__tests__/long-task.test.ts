import { describe, expect, it } from 'vitest';
import type { LongTaskIntervention, LongTaskStep } from '../../../contract/long-task.js';
import { longTaskRowsCollapsed } from '../../../contract/long-task.js';
import {
  createLongTaskRegistry,
  longTaskRowBase,
  withInterventionRetry,
  type LongTaskBase,
  type LongTaskDeps,
} from '../long-task.js';
import { createLongTaskHost, sharedLongTaskRegistry } from '../long-task-host.js';

interface Probe extends LongTaskBase {
  readonly note?: string | undefined;
}

function harness(over: Partial<LongTaskDeps<Probe>> = {}) {
  let signal: AbortSignal | undefined;
  let step: ((step: LongTaskStep) => void) | undefined;
  let settle: ((result: unknown) => void) | undefined;
  let fail: ((error: unknown) => void) | undefined;
  const base: LongTaskDeps<Probe> = {
    stoppable: true,
    now: () => '2026-10-21T02:00:00.000Z',
    run: (options) =>
      new Promise((resolve, reject) => {
        signal = options.signal;
        step = options.onStep;
        settle = resolve as (result: unknown) => void;
        fail = reject as (error: unknown) => void;
      }),
    view: (snapshot) => ({ target: snapshot.target, status: snapshot.status, note: snapshot.note }),
  };
  return {
    deps: { ...base, ...over },
    signal: () => signal,
    step: (one: LongTaskStep) => step?.(one),
    done: (result: unknown) => settle?.(result),
    boom: (error: unknown) => fail?.(error),
  };
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};


describe('长任务计划（plan）：外壳自己数步数，模块不报数字', () => {
  it('★★ 起手就是 0/N；步骤事件按 stepId 去重累计；ok 铺满', async () => {
    const h = harness({
      plan: { steps: [{ id: 'a', title: '合并' }, { id: 'b', title: '构建' }, { id: 'c', title: '发布' }] },
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 0, total: 3 });
    expect(runs.snapshot(started.id)?.plan?.map((one) => one.id)).toEqual(['a', 'b', 'c']);

    h.step({ kind: 'succeed', text: '合并', stepId: 'a' });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 1, total: 3 });

    h.step({ kind: 'succeed', text: '合并（重试成功）', stepId: 'a' });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 1, total: 3 });

    h.step({ kind: 'info', text: '构建（跳过）', stepId: 'b' });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 2, total: 3 });

    h.step({ kind: 'start', text: '发布', stepId: 'c' });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 2, total: 3 });

    h.done({});
    await flush();
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 3, total: 3 });
  });

  it('★★ 计划外的事件不计数；只给个数时只认成功；超了夹到 total', async () => {
    const only = harness({ plan: { total: 2 } });
    const counted = createLongTaskRegistry(only.deps);
    const one = counted.start({ workspace: '/w/a', target: 'release' });

    only.step({ kind: 'info', text: '等一下', stepId: 'x' });
    expect(counted.snapshot(one.id)?.progress).toEqual({ done: 0, total: 2 });

    only.step({ kind: 'succeed', text: 'A', stepId: 'x' });
    only.step({ kind: 'succeed', text: 'B', stepId: 'y' });
    only.step({ kind: 'succeed', text: 'C', stepId: 'z' });
    expect(counted.snapshot(one.id)?.progress).toEqual({ done: 2, total: 2 });

    const planned = harness({ plan: { steps: [{ id: 'a' }] } });
    const strict = createLongTaskRegistry(planned.deps);
    const two = strict.start({ workspace: '/w/a', target: 'release' });
    planned.step({ kind: 'succeed', text: '别的步', stepId: 'zzz' });
    expect(strict.snapshot(two.id)?.progress).toEqual({ done: 0, total: 1 });
  });


  it('★ 报了 3 个步骤却没有计划：开发期只告警一次，不影响快照', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const calls: unknown[][] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => void calls.push(args);
    try {
      for (const id of ['a', 'b', 'c', 'd']) {
        h.step({ kind: 'succeed', text: id, stepId: id });
      }
    } finally {
      console.warn = original;
    }

    expect(calls).toHaveLength(1);
    expect(String(calls[0]?.[0])).toContain('没有计划');
    expect(runs.snapshot(started.id)?.progress).toBeUndefined();
  });

  it('★★ 模块自己 onProgress 时报的优先：plan 不再覆盖它；没 plan 就不落这个键', async () => {
    let report: ((next: { done: number; total: number }) => void) | undefined;
    const h = harness({
      plan: { total: 6 },
      run: (options) =>
        new Promise(() => {
          report = options.onProgress;
        }),
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    report?.({ done: 2, total: 100 });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 2, total: 100 });

    h.step({ kind: 'succeed', text: '一步', stepId: 'a' });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 2, total: 100 });

    const plain = harness();
    const bare = createLongTaskRegistry(plain.deps);
    const none = bare.start({ workspace: '/w/a', target: 'release' });
    plain.step({ kind: 'succeed', text: '一步', stepId: 'a' });
    expect('progress' in (bare.snapshot(none.id) ?? {})).toBe(false);
  });
});

describe('longTaskRowsCollapsed（外壳读口与夹具共用的「同 target 只留一趟」）', () => {
  const row = (
    id: string,
    patch: {
      readonly unit?: string;
      readonly workspace?: string;
      readonly target?: string;
      readonly status?: 'running' | 'stopping' | 'needs-human' | 'needs-login' | 'stopped' | 'ok' | 'failed';
      readonly at?: string;
    } = {},
  ) => ({
    unit: patch.unit ?? 'fixture',
    workspace: patch.workspace ?? '/repo',
    target: patch.target ?? 'release',
    status: patch.status ?? ('running' as const),
    id,
    at: patch.at ?? '2026-11-30T06:00:00.000Z',
  });

  it('★★ 同一 (unit, workspace, target) 只留一趟：活着的优先，否则 at 最新的', () => {
    const rows = longTaskRowsCollapsed([
      row('old-ok', { status: 'ok', at: '2026-11-30T05:00:00.000Z' }),
      row('new-failed', { status: 'failed', at: '2026-11-30T06:00:00.000Z' }),
      row('live', { status: 'running', at: '2026-11-30T04:00:00.000Z' }),
    ]);
    expect(rows.map((one) => one.id)).toEqual(['live']);
  });

  it('★★ 停止中也算活着（能压过更新的收尾行）；两趟都死时按 at 取最新', () => {
    expect(
      longTaskRowsCollapsed([
        row('stopping', { status: 'stopping', at: '2026-11-30T05:00:00.000Z' }),
        row('ok-newer', { status: 'ok', at: '2026-11-30T06:00:00.000Z' }),
      ]).map((one) => one.id),
    ).toEqual(['stopping']);
    expect(
      longTaskRowsCollapsed([
        row('older', { status: 'failed', at: '2026-11-30T05:00:00.000Z' }),
        row('newer', { status: 'ok', at: '2026-11-30T06:00:00.000Z' }),
      ]).map((one) => one.id),
    ).toEqual(['newer']);
  });

  it('★★ 不同 target / 不同工作区 / 不同单元都不折；顺序按第一次出现', () => {
    const rows = longTaskRowsCollapsed([
      row('a', { target: 'release' }),
      row('b', { target: 'deploy' }),
      row('c', { workspace: '/other' }),
      row('d', { unit: 'other' }),
      row('e', { target: 'release', status: 'ok' }),
    ]);
    expect(rows.map((one) => one.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('★ 没有 at 时退回 startedAt；两个都缺就保留先到的', () => {
    expect(
      longTaskRowsCollapsed([
        { unit: 'u', workspace: 'w', target: 't', status: 'ok', id: 'first', startedAt: '2026-11-30T05:00:00.000Z' },
        { unit: 'u', workspace: 'w', target: 't', status: 'ok', id: 'second', startedAt: '2026-11-30T06:00:00.000Z' },
      ]).map((one) => one.id),
    ).toEqual(['second']);
    expect(
      longTaskRowsCollapsed([
        { unit: 'u', workspace: 'w', target: 't', status: 'ok', id: 'first' },
        { unit: 'u', workspace: 'w', target: 't', status: 'ok', id: 'second' },
      ]).map((one) => one.id),
    ).toEqual(['first']);
  });
});

describe('createLongTaskRegistry.stop（先声明 stoppable，请求后进 stopping）', () => {
  it('★★ 没声明 stoppable：stop 回 false，signal 不 abort，状态不动，投影不带这个键', () => {
    const h = harness({ stoppable: false });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(h.signal()?.aborted).toBe(false);
    expect(runs.stoppable).toBe(false);
    expect(runs.stop(started.id)).toBe(false);
    expect(h.signal()?.aborted).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('running');
    expect(runs.current('/w/a')[0]).not.toHaveProperty('stoppable');
  });

  it('★★ 声明了：stop 回 true、进 stopping、signal abort；再按回 false', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(runs.stoppable).toBe(true);
    expect(runs.current('/w/a')[0]?.['stoppable']).toBe(true);
    expect(h.signal()?.aborted).toBe(false);
    expect(runs.stop(started.id)).toBe(true);
    expect(h.signal()?.aborted).toBe(true);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
    expect(runs.stop(started.id)).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
  });

  it('★★ 结算首胜：停过之后 run resolve 结算成 stopped（不是 ok），走 deps.stopped', async () => {
    const h = harness({ stopped: () => ({ note: '用户按停的' }) });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    runs.stop(started.id);
    expect(runs.snapshot(started.id)?.note).toBeUndefined();
    h.done({ anything: true });
    await flush();

    expect(runs.snapshot(started.id)?.status).toBe('stopped');
    expect(runs.snapshot(started.id)?.note).toBe('用户按停的');
  });

  it('★★ 被 abort 的 run 常常 reject（AbortError）：那一趟也不许变成 failed', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    runs.stop(started.id);
    h.boom(new Error('This operation was aborted'));
    await flush();

    expect(runs.snapshot(started.id)?.status).toBe('stopped');
    expect(runs.snapshot(started.id)?.why).toBeUndefined();
  });

  it('★★ 不是活的：已收尾 / 不认识的 id ⇒ 回 false，什么都没变', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.done({});
    await flush();

    expect(runs.stop(started.id)).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('ok');
    expect(runs.stop('run-nope')).toBe(false);
    expect(runs.current('/w/a')).toHaveLength(1);
  });

  it('★ 等你登录时也能停：地址跟着清掉，收尾后才是 stopped', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'start', text: '未登录', loginUrl: 'https://x/login' });
    expect(runs.snapshot(started.id)?.status).toBe('needs-login');

    expect(runs.stop(started.id)).toBe(true);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
    expect(runs.snapshot(started.id)?.loginUrl).toBeUndefined();

    h.done({});
    await flush();
    expect(runs.snapshot(started.id)?.status).toBe('stopped');
  });

  it('★ 停过之后迟到的步骤也不进这一趟', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    runs.stop(started.id);
    h.step({ kind: 'info', text: '迟到一步' });

    expect(runs.snapshot(started.id)?.steps).toEqual([]);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
  });

  it('★★ stopping 仍是活的：live / recent / active 都算；start 越过它再起新的', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const first = runs.start({ workspace: '/w/a', target: 'release' });

    runs.stop(first.id);
    expect(runs.live().map((one) => one.id)).toEqual([first.id]);
    expect(runs.recent().map((one) => one.id)).toEqual([first.id]);
    expect(runs.active('/w/a', 'release')?.status).toBe('stopping');
    expect(runs.current('/w/a')[0]?.['status']).toBe('stopping');

    const second = runs.start({ workspace: '/w/a', target: 'release' });
    expect(second.id).not.toBe(first.id);
    expect(runs.snapshot(first.id)?.status).toBe('stopped');
    expect(second.status).toBe('running');
  });

  it('★★ 步骤另攒一份结构化的 history：kind / text / links，与 steps 同源', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'start', text: '拉取 main' });
    h.step({
      kind: 'fail',
      text: '推送 tag 失败',
      links: [{ href: 'https://example.test/pipeline/1', text: '打开流水线' }],
    });

    expect(runs.snapshot(started.id)?.history).toEqual([
      { kind: 'start', text: '拉取 main', at: '2026-10-21T02:00:00.000Z' },
      {
        kind: 'fail',
        text: '推送 tag 失败',
        at: '2026-10-21T02:00:00.000Z',
        links: [{ href: 'https://example.test/pipeline/1', text: '打开流水线' }],
      },
    ]);
    expect(runs.snapshot(started.id)?.steps).toEqual(['拉取 main', '✗ 推送 tag 失败']);
  });

  it('★ history 与 steps 一起只留最近 20 条；每一步最多留 3 条链接', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    for (let index = 0; index < 25; index += 1) {
      h.step({ kind: 'info', text: '第 ' + String(index) + ' 步' });
    }
    h.step({
      kind: 'info',
      text: '四颗链接',
      links: [
        { href: 'https://a.test/1', text: '一' },
        { href: 'https://a.test/2', text: '二' },
        { href: 'https://a.test/3', text: '三' },
        { href: 'https://a.test/4', text: '四' },
      ],
    });

    const history = runs.snapshot(started.id)?.history ?? [];
    expect(history).toHaveLength(20);
    expect(history[history.length - 1]?.text).toBe('四颗链接');
    expect(history[history.length - 1]?.links).toHaveLength(3);
    expect(runs.snapshot(started.id)?.steps).toHaveLength(20);
  });

  it('★★ current() 每条都带 id（浏览器按 id 点那颗钮），view 覆盖不了', () => {
    const h = harness({ view: (snapshot) => ({ id: 'spoofed', status: snapshot.status }) });
    const runs = createLongTaskRegistry({ ...h.deps, nextId: () => 'run-1' });
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    const [row] = runs.current('/w/a');

    expect(started.id).toBe('run-1');
    expect(row?.['id']).toBe('run-1');
  });
});

describe('createLongTaskRegistry 的人工干预节点（needs-human）', () => {
  const need: LongTaskIntervention = {
    title: '要登录腾讯云',
    hint: '凭证过期了',
    actions: [
      { kind: 'open-url', url: 'https://example.com/login', label: '去登录' },
      { kind: 'copy', text: 'token-123' },
    ],
  };

  it('★★ 步骤带 intervention：进 needs-human、存载荷、步骤文案照旧进快照', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'start', text: '发布停在第 2 步', intervention: need });

    const snapshot = runs.snapshot(started.id);
    expect(snapshot?.status).toBe('needs-human');
    expect(snapshot?.intervention).toEqual(need);
    expect(snapshot?.step).toBe('发布停在第 2 步');
    expect(snapshot?.loginUrl).toBeUndefined();
  });

  it('同一步反复报同一个干预：只留一行，不刷掉进度', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    for (let at = 0; at < 5; at += 1) h.step({ kind: 'info', text: '第 rows 跳没成（auth）：需要登录', intervention: need });

    expect(runs.snapshot(started.id)?.steps).toHaveLength(1);
  });

  it('★★ 下一条不带干预的步骤：退回 running，载荷清掉', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'start', text: '等人', intervention: need });
    h.step({ kind: 'info', text: '人处理完了，继续' });

    expect(runs.snapshot(started.id)?.status).toBe('running');
    expect(runs.snapshot(started.id)?.intervention).toBeUndefined();
  });

  it('★★ 从旧的 needs-login 进新干预：loginUrl 清掉，状态换成 needs-human', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'info', text: '未登录', loginUrl: 'https://example.com/login' });
    expect(runs.snapshot(started.id)?.status).toBe('needs-login');

    h.step({ kind: 'info', text: '换人工确认', intervention: need });

    expect(runs.snapshot(started.id)?.status).toBe('needs-human');
    expect(runs.snapshot(started.id)?.loginUrl).toBeUndefined();
  });

  it('★ 空 loginUrl 不算登录（不再画出点不动的「去登录」）', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'info', text: '未登录', loginUrl: '' });

    expect(runs.snapshot(started.id)?.status).toBe('running');
    expect(runs.snapshot(started.id)?.loginUrl).toBeUndefined();
  });

  it('★★ 结算三态都清载荷：ok / failed / stopping→stopped', async () => {
    const okHarness = harness();
    const okRuns = createLongTaskRegistry(okHarness.deps);
    const okStarted = okRuns.start({ workspace: '/w/a', target: 'release' });
    okHarness.step({ kind: 'info', text: '等人', intervention: need });
    okHarness.done({});
    await flush();
    expect(okRuns.snapshot(okStarted.id)?.status).toBe('ok');
    expect(okRuns.snapshot(okStarted.id)?.intervention).toBeUndefined();

    const failedHarness = harness();
    const failedRuns = createLongTaskRegistry(failedHarness.deps);
    const failedStarted = failedRuns.start({ workspace: '/w/a', target: 'release' });
    failedHarness.step({ kind: 'info', text: '等人', intervention: need });
    failedHarness.boom(new Error('炸了'));
    await flush();
    expect(failedRuns.snapshot(failedStarted.id)?.status).toBe('failed');
    expect(failedRuns.snapshot(failedStarted.id)?.intervention).toBeUndefined();

    const stoppedHarness = harness();
    const stoppedRuns = createLongTaskRegistry(stoppedHarness.deps);
    const stoppedStarted = stoppedRuns.start({ workspace: '/w/a', target: 'release' });
    stoppedHarness.step({ kind: 'info', text: '等人', intervention: need });
    expect(stoppedRuns.stop(stoppedStarted.id)).toBe(true);
    expect(stoppedRuns.snapshot(stoppedStarted.id)?.status).toBe('stopping');
    expect(stoppedRuns.snapshot(stoppedStarted.id)?.intervention).toBeUndefined();
    stoppedHarness.done({});
    await flush();
    expect(stoppedRuns.snapshot(stoppedStarted.id)?.status).toBe('stopped');
  });

  it('★★ live / current / active 三处都认 needs-human', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'info', text: '等人', intervention: need });

    expect(runs.live().map((one) => one.id)).toEqual([started.id]);
    expect(runs.live()[0]?.status).toBe('needs-human');
    expect(runs.current('/w/a')).toHaveLength(1);
    expect(runs.current('/w/a')[0]?.['status']).toBe('needs-human');
    expect(runs.active('/w/a', 'release')?.status).toBe('needs-human');
  });

  it('★★ recent()：活着的都在；收尾的在 recentMs 内还在、超出就掉', async () => {
    let clock = '2026-10-21T02:00:00.000Z';
    const h = harness({ now: () => clock, recentMs: 60_000 });
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'live' });
    const settled = runs.start({ workspace: '/w/a', target: 'settled' });

    h.done({});
    await flush();
    expect(settled.status).toBe('running');
    expect(runs.recent().map((one) => one.target).sort()).toEqual(['live', 'settled']);

    clock = '2026-10-21T02:01:01.000Z';
    expect(runs.recent().map((one) => one.target)).toEqual(['live']);
    expect(runs.live().map((one) => one.target)).toEqual(['live']);
  });

  it('★★ seen(id)：只认已收尾的；标过不再通知，at 不动', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(runs.seen(started.id)).toBe(false);
    expect(runs.snapshot(started.id)?.seen).toBe(false);

    h.done({});
    await flush();
    const at = runs.snapshot(started.id)?.at;
    const kinds: string[] = [];
    runs.onChange((change) => kinds.push(change.kind));

    expect(runs.seen(started.id)).toBe(true);
    expect(runs.snapshot(started.id)?.seen).toBe(true);
    expect(runs.snapshot(started.id)?.at).toBe(at);
    expect(kinds).toEqual(['seen']);
    expect(runs.seen(started.id)).toBe(true);
    expect(kinds).toEqual(['seen']);
    expect(runs.seen('run-nope')).toBe(false);
  });


  it('★★ 进度只增不减：回退的 done 被忽略；结算时补齐到 total', async () => {
    let progress: ((next: { done: number; total: number }) => void) | undefined;
    let settle: ((result: unknown) => void) | undefined;
    const h = harness({
      run: (options) =>
        new Promise((resolve) => {
          progress = options.onProgress;
          settle = resolve as (result: unknown) => void;
        }),
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    progress?.({ done: 3, total: 7 });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 3, total: 7 });

    progress?.({ done: 1, total: 7 });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 3, total: 7 });

    progress?.({ done: 5, total: 7 });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 5, total: 7 });

    settle?.({});
    await flush();
    expect(runs.snapshot(started.id)?.status).toBe('ok');
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 7, total: 7 });
  });

  it('★★ 非法进度当作没有：清掉这个键；不动 at；变更事件各一次', async () => {
    let progress: ((next: { done: number; total: number }) => void) | undefined;
    const h = harness({
      run: (options) =>
        new Promise(() => {
          progress = options.onProgress;
        }),
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const at = runs.snapshot(started.id)?.at;
    const kinds: string[] = [];
    runs.onChange((change) => kinds.push(change.kind));

    progress?.({ done: 2, total: 5 });
    expect(runs.snapshot(started.id)?.progress).toEqual({ done: 2, total: 5 });
    expect(runs.snapshot(started.id)?.at).toBe(at);

    progress?.({ done: 0, total: 0 });
    expect(runs.snapshot(started.id)?.progress).toBeUndefined();
    expect('progress' in (runs.snapshot(started.id) ?? {})).toBe(false);
    expect(kinds).toEqual(['progress', 'progress']);
  });

  it('★ 没报过进度就不落这个键（旧快照不多一个空键）', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect('progress' in (runs.snapshot(started.id) ?? {})).toBe(false);
  });

  it('★ 等人那一趟能停，载荷跟着清掉，收尾后才是 stopped', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'info', text: '等人', intervention: need });

    expect(runs.stop(started.id)).toBe(true);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
    expect(runs.snapshot(started.id)?.intervention).toBeUndefined();

    h.done({});
    await flush();
    expect(runs.snapshot(started.id)?.status).toBe('stopped');
  });
});

describe('createLongTaskRegistry.recheck（「我处理完了」只请模块再看一眼）', () => {
  const need: LongTaskIntervention = { title: '要登录腾讯云' };

  it('★★ 给了 deps.recheck：resumable 为真，recheck 调到 handler 且不改状态', () => {
    const seen: string[] = [];
    const h = harness({
      recheck: (current) => {
        seen.push(current.id);
      },
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'info', text: '等人', intervention: need });

    expect(runs.resumable).toBe(true);
    expect(runs.recheck(started.id)).toBe(true);
    expect(seen).toEqual([started.id]);
    expect(runs.snapshot(started.id)?.status).toBe('needs-human');
  });

  it('★★ 没给 handler：resumable 为假、recheck 回 false、什么都不做', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'info', text: '等人', intervention: need });

    expect(runs.resumable).toBe(false);
    expect(runs.recheck(started.id)).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('needs-human');
  });

  it('★ 不在跑的那一趟：recheck 回 false（收尾后没有可重查的口）', async () => {
    const h = harness({ recheck: () => undefined });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    h.done({});
    await flush();

    expect(runs.recheck(started.id)).toBe(false);
  });

  it('★★ current() 的投影在 resumable 时带上这个键（浏览器据此画「我处理完了」）', () => {
    const open = harness({ recheck: () => undefined });
    const openRuns = createLongTaskRegistry(open.deps);
    openRuns.start({ workspace: '/w/a', target: 'release' });
    expect(openRuns.current('/w/a')[0]?.['resumable']).toBe(true);

    const closed = harness();
    const closedRuns = createLongTaskRegistry(closed.deps);
    closedRuns.start({ workspace: '/w/a', target: 'release' });
    expect('resumable' in (closedRuns.current('/w/a')[0] ?? {})).toBe(false);
  });
});

describe('createLongTaskRegistry.answer（结构化回执：值只回给模块）', () => {
  const need: LongTaskIntervention = {
    title: '要连数据库',
    fields: [
      { key: 'host', label: '主机', required: true },
      { key: 'token', label: '口令', kind: 'secret', required: true },
      { key: 'note', label: '备注' },
    ],
    submitLabel: '提交',
  };

  function answering(runs = harness()) {
    const seen: Array<Readonly<Record<string, string>>> = [];
    const deps = {
      ...runs.deps,
      answer: (_current: Probe, values: Readonly<Record<string, string>>) => {
        seen.push({ ...values });
      },
    };
    const registry = createLongTaskRegistry({ ...deps, nextId: () => 'run-1' });
    const started = registry.start({ workspace: '/w/a', target: 'release' });
    runs.step({ kind: 'info', text: '等人填回执', intervention: need });
    return { seen, registry, started, ...runs };
  }

  it('★★ 给了 deps.answer：answerable 为真；按声明字段收 key、trim 后交 handler，状态不动', () => {
    const h = answering();

    expect(h.registry.answerable).toBe(true);
    expect(h.registry.answer(h.started.id, { host: ' db.internal ', token: ' s3cret ', note: '   ' })).toBe(true);
    expect(h.seen).toEqual([{ host: 'db.internal', token: 's3cret' }]);
    expect(h.registry.snapshot(h.started.id)?.status).toBe('needs-human');
    expect(h.registry.snapshot(h.started.id)?.intervention).toEqual(need);
  });

  it('★★ 未知键丢掉：只收声明字段（回执不是随便塞的口子）', () => {
    const h = answering();

    expect(h.registry.answer(h.started.id, { host: 'h', token: 't', extra: 'x', '': 'y' })).toBe(true);
    expect(h.seen).toEqual([{ host: 'h', token: 't' }]);
  });

  it('★★ 必填缺失（没给 / 空串 / 全空白）⇒ false，handler 一次没调', () => {
    const h = answering();

    expect(h.registry.answer(h.started.id, { token: 't' })).toBe(false);
    expect(h.registry.answer(h.started.id, { host: 'h', token: '   ' })).toBe(false);
    expect(h.registry.answer(h.started.id, { host: '', token: 't' })).toBe(false);
    expect(h.seen).toEqual([]);
  });

  it('★★ 没给 handler：answerable 为假、answer 回 false、什么都不做', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'info', text: '等人填回执', intervention: need });

    expect(runs.answerable).toBe(false);
    expect(runs.answer(started.id, { host: 'h', token: 't' })).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('needs-human');
  });

  it('★★ 不在跑 / 没有 intervention / intervention 没有 fields ⇒ false（三处都不给口子）', async () => {
    const h = answering();
    expect(h.registry.answer(h.started.id, { host: 'h', token: 't' })).toBe(true);

    const plain = answering();
    plain.step({ kind: 'info', text: '继续跑' });
    expect(plain.registry.answer(plain.started.id, { host: 'h', token: 't' })).toBe(false);

    const bare = answering();
    bare.step({ kind: 'info', text: '只说不填', intervention: { title: '看一眼' } });
    expect(bare.registry.answer(bare.started.id, { host: 'h', token: 't' })).toBe(false);

    const empty = answering();
    empty.step({ kind: 'info', text: '空字段', intervention: { title: '看一眼', fields: [] } });
    expect(empty.registry.answer(empty.started.id, { host: 'h', token: 't' })).toBe(false);

    const done = answering();
    done.done({});
    await flush();
    expect(done.registry.answer(done.started.id, { host: 'h', token: 't' })).toBe(false);
  });

  it('★★ 回执值不落快照、不进变更通知（值只走 handler，不进任何 agent 可读处）', () => {
    const secret = 'SECRET-TOKEN-123';
    let changes = 0;
    const h = harness({
      answer: () => {},
    });
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'info', text: '等人填回执', intervention: need });
    runs.onChange(() => {
      changes += 1;
    });

    expect(runs.answer(started.id, { host: 'h', token: secret })).toBe(true);

    expect(JSON.stringify(runs.snapshot(started.id))).not.toContain(secret);
    expect(JSON.stringify(runs.current('/w/a'))).not.toContain(secret);
    expect(changes).toBe(0);
  });

  it('★★ current() 的投影在 answerable 时带上这个键（浏览器据此画表单）', () => {
    const open = answering();
    expect(open.registry.current('/w/a')[0]?.['answerable']).toBe(true);

    const closed = harness();
    const closedRuns = createLongTaskRegistry(closed.deps);
    closedRuns.start({ workspace: '/w/a', target: 'release' });
    expect('answerable' in (closedRuns.current('/w/a')[0] ?? {})).toBe(false);
  });
});

describe('withInterventionRetry（看一眼没接上就有界地再试，永不抛错）', () => {
  const current = (id = 'run-1'): Probe => ({
    id,
    workspace: '/w/a',
    target: 'release',
    status: 'needs-human',
    step: '',
    steps: [],
    startedAt: '2026-10-21T02:00:00.000Z',
    at: '2026-10-21T02:00:00.000Z',
  });

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  };

  function fakeSleep() {
    const waits: number[] = [];
    return {
      waits,
      sleep: (ms: number): Promise<void> => {
        waits.push(ms);
        return Promise.resolve();
      },
    };
  }

  it('★★ 最多 attempts 次；第一轮立刻试、之后每轮先睡 delayMs；用尽就清单飞', async () => {
    const clock = fakeSleep();
    let calls = 0;
    const handler = withInterventionRetry(
      () => {
        calls += 1;
        return false;
      },
      { attempts: 3, delayMs: 7, sleep: clock.sleep },
    );

    handler(current());
    await settle();

    expect(calls).toBe(3);
    expect(clock.waits).toEqual([7, 7]);

    handler(current());
    await settle();
    expect(calls).toBe(6);
  });

  it('★★ check 返回 true = 已经接上，不用再试', async () => {
    const clock = fakeSleep();
    let calls = 0;
    const handler = withInterventionRetry(
      () => {
        calls += 1;
        return calls === 2;
      },
      { attempts: 5, delayMs: 1, sleep: clock.sleep },
    );

    handler(current());
    await settle();

    expect(calls).toBe(2);
    expect(clock.waits).toEqual([1]);
  });

  it('★★ delayMs 可给函数（按第几次等待算，从 1 开始）', async () => {
    const clock = fakeSleep();
    const handler = withInterventionRetry(() => false, {
      attempts: 3,
      delayMs: (attempt) => attempt * 10,
      sleep: clock.sleep,
    });

    handler(current());
    await settle();

    expect(clock.waits).toEqual([10, 20]);
  });

  it('★★ 单飞：同一 id 在飞时再按直接忽略（不会并发放大 check）', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let waits = 0;
    let calls = 0;
    const handler = withInterventionRetry(
      () => {
        calls += 1;
        return false;
      },
      {
        attempts: 2,
        delayMs: 1,
        sleep: async () => {
          waits += 1;
          await gate;
        },
      },
    );

    handler(current());
    handler(current());
    for (let i = 0; i < 3; i += 1) await Promise.resolve();

    expect(waits).toBe(1);
    expect(calls).toBe(1);

    release?.();
    await settle();

    expect(waits).toBe(1);
    expect(calls).toBe(2);
  });

  it('★★ check 抛错继续下一轮，不往外抛', async () => {
    const clock = fakeSleep();
    let calls = 0;
    const handler = withInterventionRetry(
      () => {
        calls += 1;
        if (calls < 3) throw new Error(`第 ${calls} 轮没接上`);
        return true;
      },
      { attempts: 5, delayMs: 1, sleep: clock.sleep },
    );

    expect(() => handler(current())).not.toThrow();
    await settle();

    expect(calls).toBe(3);
    expect(clock.waits).toHaveLength(2);
  });

  it('★★ 连 sleep 都不许把错抛出去（fire-and-forget 的路由可不听拒绝）', async () => {
    const handler = withInterventionRetry(() => false, {
      attempts: 2,
      delayMs: 1,
      sleep: () => Promise.reject(new Error('等不下去了')),
    });

    expect(() => handler(current())).not.toThrow();
    await settle();
  });
});

describe('createLongTaskRegistry.live（外壳侧栏那颗 loading 点读的：不分工作区，只给活着的）', () => {
  it('★★ 两个工作区各一趟在跑 ⇒ 两趟都在；收尾的不在，停止中还在', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const a = runs.start({ workspace: '/w/a', target: 'release', session: 's-1' });
    const b = runs.start({ workspace: '/w/b', target: 'board' });

    expect(runs.live().map((one) => one.id)).toEqual([a.id, b.id]);
    expect(runs.live().map((one) => one.session)).toEqual(['s-1', undefined]);

    h.done({});
    await flush();
    expect(runs.live().map((one) => one.id)).toEqual([a.id]);

    runs.stop(a.id);
    expect(runs.live().map((one) => one.id)).toEqual([a.id]);
    expect(runs.live()[0]?.status).toBe('stopping');
  });

  it('★ 要登录那种也算活着（与 longTaskDot 同一口径）', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'release' });

    h.step({ kind: 'start', text: '未登录', loginUrl: 'https://x/login' });

    expect(runs.live().map((one) => one.status)).toEqual(['needs-login']);
  });

  it('★★ 交回的是 base 快照（工作区 / 目标 / 来源会话都在），模块那层 view 投影不参与', () => {
    const h = harness({ view: () => ({ hidden: true }) });
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'release', session: 's-1' });

    expect(runs.live()[0]).toMatchObject({
      workspace: '/w/a',
      target: 'release',
      session: 's-1',
      status: 'running',
    });
  });
});

describe('sharedLongTaskRegistry（那一份跨热重载存活）', () => {
  it('★★ 槽里那份**上一版的注册表**（四个方法、没有 stop）仍被认回：升级那次重载不重建空表', () => {
    const scope = `test-${String(Date.now())}-${Math.random()}`;
    const slot = Symbol.for(`dsh-workbench:long-task:${scope}:demo`);
    const stale = {
      start: () => undefined,
      snapshot: () => null,
      active: () => null,
      current: () => [],
      onChange: () => () => {},
    };
    (globalThis as unknown as Record<symbol, unknown>)[slot] = stale;

    const again = sharedLongTaskRegistry(scope, 'demo', harness().deps);

    expect(again).toBe(stale);
    expect(Object.hasOwn(again, 'stop')).toBe(false);
  });

  it('★ 认不出（热重载换了接口）⇒ 重造，槽里换成新表', () => {
    const scope = `test-${String(Date.now())}-${Math.random()}`;
    const slot = Symbol.for(`dsh-workbench:long-task:${scope}:demo`);
    const stale = {
      start: () => undefined,
      snapshot: () => null,
      active: () => null,
    };
    (globalThis as unknown as Record<symbol, unknown>)[slot] = stale;

    const fresh = sharedLongTaskRegistry(scope, 'demo', harness().deps);

    expect(fresh).not.toBe(stale);
    expect((globalThis as unknown as Record<symbol, unknown>)[slot]).toBe(fresh);
    expect(typeof fresh.stop).toBe('function');
  });
});

describe('来源会话（谁的这一趟，决定停它要不要审批）', () => {
  it('★★ start 把来源会话记进快照', () => {
    const h = harness();
    const runs = createLongTaskRegistry({ ...h.deps, nextId: () => 'run-1' });
    const started = runs.start({ workspace: '/w/a', target: 'release', session: 's-1' });

    expect(started.session).toBe('s-1');
    expect(runs.snapshot('run-1')?.session).toBe('s-1');
  });

  it('★★ 不给来源 ⇒ 快照里连 session 这个键都没有（别把 undefined 塞进去）', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(started.session).toBeUndefined();
    expect(Object.keys(runs.snapshot(started.id) ?? {})).not.toContain('session');
  });

  it('★★ stop(id, by)：谁按的落在那条 stop 通知上；收尾另发一条 settle', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    const seen: Array<{ kind: string; by: string | undefined; status: string }> = [];
    runs.onChange((change) => {
      seen.push({ kind: change.kind, by: change.by, status: change.snapshot.status });
    });
    const started = runs.start({ workspace: '/w/a', target: 'release', session: 's-1' });

    expect(runs.stop(started.id, 's-2')).toBe(true);
    expect(seen).toEqual([
      { kind: 'start', by: undefined, status: 'running' },
      { kind: 'stop', by: 's-2', status: 'stopping' },
    ]);

    h.done({});
    await flush();
    expect(seen.at(-1)).toEqual({ kind: 'settle', by: undefined, status: 'stopped' });
  });

  it('★★ stop(id) 不给 by ⇒ 通知里的 by 是 undefined（界面上按的用户）', () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    let stopBy: string | undefined = 'sentinel';
    runs.onChange((change) => {
      if (change.kind === 'stop') stopBy = change.by;
    });
    const started = runs.start({ workspace: '/w/a', target: 'release' });

    expect(runs.stop(started.id)).toBe(true);
    expect(stopBy).toBeUndefined();
  });
});

describe('createLongTaskHost 的 notify（每次变更都叫一下，bump 那半照旧）', () => {
  it('★★ 起 / 走一步 / 被停 三次都叫 notify；停那笔带着谁按的', () => {
    const bumps: string[][] = [];
    const seen: string[] = [];
    const box = createLongTaskHost({
      scope: `test-${String(Date.now())}-${Math.random()}`,
      unit: 'demo',
      bump: (facts) => bumps.push([...facts]),
      notify: (change) => seen.push(`${change.kind}:${change.snapshot.status}:${change.by ?? '-'}`),
    });
    const h = harness();
    const runs = box.host.create({ key: 'release', ...h.deps, nextId: () => 'run-1' });

    runs.start({ workspace: '/w/a', target: 'release', session: 's-1' });
    h.step({ kind: 'start', text: '走一步' });

    expect(runs.stop('run-1', 's-1')).toBe(true);
    expect(seen).toEqual(['start:running:-', 'step:running:-', 'stop:stopping:s-1']);
    expect(bumps).toEqual([['demo/runs'], ['demo/runs'], ['demo/runs']]);
  });

  it('★ 没给 notify 也照常跑（老调用点不受影响）', () => {
    const bumps: string[][] = [];
    const box = createLongTaskHost({
      scope: `test-${String(Date.now())}-${Math.random()}`,
      unit: 'demo',
      bump: (facts) => bumps.push([...facts]),
    });
    const h = harness();

    box.host.create({ key: 'release', ...h.deps }).start({ workspace: '/w/a', target: 'release' });

    expect(bumps).toEqual([['demo/runs']]);
  });
});

describe('热重载换实现（槽里那份认回来，但跑新代码）', () => {
  it('★★ 同一个 key 再 create：历史留着，run/view 换成新的一版', async () => {
    const scope = `test-rebind-${String(Date.now())}-${Math.random()}`;
    const ran: string[] = [];
    const first = createLongTaskHost({ scope, unit: 'demo', bump: () => {} });
    const old = first.host.create({
      key: 'batch',
      run: async () => {
        ran.push('old');
        return {};
      },
      view: () => ({ mark: 'old' }),
    });
    old.start({ workspace: '/w/a', target: 'batch' });
    await new Promise((done) => setTimeout(done, 20));

    const second = createLongTaskHost({ scope, unit: 'demo', bump: () => {} });
    const next = second.host.create({
      key: 'batch',
      run: async () => {
        ran.push('new');
        return {};
      },
      view: () => ({ mark: 'new' }),
    });

    expect(next).toBe(old);
    next.start({ workspace: '/w/a', target: 'batch' });
    await new Promise((done) => setTimeout(done, 20));
    expect(ran).toEqual(['old', 'new']);
  });
});

describe('longTaskRowBase（外壳先铺这一层，view 只覆盖不遗漏）', () => {
  const base: LongTaskBase = {
    id: 'run-1',
    workspace: '/w/a',
    target: 'release',
    status: 'running',
    step: '发布中',
    steps: ['开始'],
    startedAt: '2026-10-21T02:00:00.000Z',
    at: '2026-10-21T02:00:01.000Z',
  };

  it('★★ 没有 links 就不落这个键（旧快照不多一个空键）', () => {
    expect('links' in longTaskRowBase(base)).toBe(false);
  });

  it('★★ seen 只在 true 时带上（活着的不落这个键）', () => {
    expect('seen' in longTaskRowBase(base)).toBe(false);
    expect(longTaskRowBase({ ...base, seen: true }).seen).toBe(true);
  });

  it('★★ 有 links 就原样带上（逐条是 { href, text }）', () => {
    const links = [{ href: 'https://ci.example/42', text: '看流水线' }];
    expect(longTaskRowBase({ ...base, links }).links).toEqual(links);
  });

  it('★★ history 与 steps 一起给（旧视图读 steps，新视图读结构化那批）', () => {
    const history = [{ kind: 'start' as const, text: '开始' }];
    const row = longTaskRowBase({ ...base, history });
    expect(row.history).toEqual(history);
    expect(row.steps).toEqual(['开始']);
  });
});

describe('history 按 stepId 归并（同一步的进行中与结果只留一行）', () => {
  it('★★ 同一 stepId 覆盖成一行：位置不动，kind / 文本 / attempt / links 取最新', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'start', text: '检查合并状态...', stepId: 'merge', attempt: 1 });
    h.step({ kind: 'start', text: '仍在检查', stepId: 'merge', attempt: 2 });
    h.step({
      kind: 'succeed',
      text: '源分支已合并到目标分支',
      stepId: 'merge',
      attempt: 2,
      links: [{ href: 'https://example.test/x', text: '打开' }],
    });
    await flush();
    const [row] = runs.current('/w/a');
    expect(row?.['history']).toEqual([
      {
        kind: 'succeed',
        text: '源分支已合并到目标分支',
        stepId: 'merge',
        attempt: 2,
        at: '2026-10-21T02:00:00.000Z',
        links: [{ href: 'https://example.test/x', text: '打开' }],
      },
    ]);
    expect(row?.['steps']).toEqual(['源分支已合并到目标分支']);
  });

  it('★★ 不带 stepId 的照旧逐条追加（旧模块一个字段都不多）', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'start', text: '开始' });
    h.step({ kind: 'succeed', text: '完成' });
    await flush();
    const [row] = runs.current('/w/a');
    expect(row?.['history']).toEqual([
      { kind: 'start', text: '开始', at: '2026-10-21T02:00:00.000Z' },
      { kind: 'succeed', text: '完成', at: '2026-10-21T02:00:00.000Z' },
    ]);
  });

  it('★★ 不同 stepId 各起一行，顺序按第一次出现', async () => {
    const h = harness();
    const runs = createLongTaskRegistry(h.deps);
    runs.start({ workspace: '/w/a', target: 'release' });
    h.step({ kind: 'start', text: 'A 开始', stepId: 'a' });
    h.step({ kind: 'start', text: 'B 开始', stepId: 'b' });
    h.step({ kind: 'succeed', text: 'A 完成', stepId: 'a' });
    await flush();
    const [row] = runs.current('/w/a');
    expect((row?.['history'] as readonly { text: string }[]).map((one) => one.text)).toEqual([
      'A 完成',
      'B 开始',
    ]);
  });
});
