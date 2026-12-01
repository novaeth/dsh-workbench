import { describe, expect, it } from 'vitest';
import type { LongTaskSnapshot, LongTaskTreeRegistry } from '../../../contract/long-task/tree.js';
import { createLongTaskTreeRegistry } from '../long-task-tree.js';

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

function clockOf(start = '2026-12-01T02:00:00.000Z'): { now: () => string; advance: (ms: number) => void } {
  let at = Date.parse(start);
  return {
    now: () => {
      const value = new Date(at).toISOString();
      at += 1000;
      return value;
    },
    advance: (ms: number) => {
      at += ms;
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
): { runs: LongTaskTreeRegistry; clock: ReturnType<typeof clockOf> } {
  const clock = clockOf();
  const runs = createLongTaskTreeRegistry(
    {
      key: 'release',
      stoppable: true,
      stages,
      ...over,
    },
    { now: clock.now, nextId: idsOf() },
  );
  return { runs, clock };
}

describe('长任务阶段树', () => {
  it('★★ 起手一棵树：在跑的那步 running，其余 pending，进度按叶子', async () => {
    const gate = deferred();
    const { runs } = engineOf([
      { id: 'a', title: '预检', run: async () => { await gate.promise; } },
      { id: 'b', title: '发布', run: async () => {} },
      { id: 'c', title: '通知', run: async () => {} },
    ]);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const tree = runs.snapshot(started.id);
    expect(tree?.status).toBe('running');
    expect(tree?.stages.map((one) => one.state)).toEqual(['running', 'pending', 'pending']);
    expect(tree?.progress).toEqual({ done: 0, total: 3 });
    expect(tree?.stages[0]?.startedAt).toBeDefined();
    const settled = settleOf(runs);
    gate.resolve();
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.stages.map((one) => one.state)).toEqual(['done', 'done', 'done']);
    expect(done.progress).toEqual({ done: 3, total: 3 });
  });

  it('★★ 执行体返回值进 results；前一步的结果后一步读得到', async () => {
    const { runs } = engineOf([
      { id: 'first', title: '一', run: async () => ({ n: 1 }) },
      {
        id: 'second',
        title: '二',
        run: async (ctx) => {
          expect(ctx.results['first']).toEqual({ n: 1 });
        },
      },
    ]);
    const settled = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.stages.map((one) => one.state)).toEqual(['done', 'done']);
    expect(runs.snapshot(started.id)?.status).toBe('ok');
  });

  it('★★ 失败停在具体阶段：why 在它身上，后面的阶段保持 pending', async () => {
    const { runs } = engineOf([
      { id: 'a', title: '预检', run: async () => {} },
      { id: 'b', title: '构建', run: async () => { throw new Error('boom'); } },
      { id: 'c', title: '发布', run: async () => {} },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('failed');
    expect(done.stages.map((one) => one.state)).toEqual(['done', 'failed', 'pending']);
    expect(done.stages[1]?.why).toBe('boom');
    expect(done.progress).toEqual({ done: 1, total: 3 });
  });

  it('★★ attempts：失败后重跑，同一个节点标第 2 次，旧错误留一条事件', async () => {
    let calls = 0;
    const { runs } = engineOf([
      {
        id: 'build',
        title: '构建',
        attempts: 2,
        run: async () => {
          calls += 1;
          if (calls === 1) throw new Error('flaky');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(calls).toBe(2);
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.attempt).toBe(2);
    expect(done.stages[0]?.events.some((event) => event.kind === 'warning' && event.text.includes('第 1 次失败'))).toBe(true);
    expect(done.stages[0]?.state).toBe('done');
  });

  it('★★ 停止：先 stopping，signal 被 abort，结算后当前阶段 stopped，后面保持 pending', async () => {
    const gate = deferred();
    let aborted = false;
    const { runs } = engineOf([
      {
        id: 'a',
        title: '发布',
        run: async (ctx) => {
          ctx.signal.addEventListener('abort', () => {
            aborted = true;
          });
          await gate.promise;
        },
      },
      { id: 'b', title: '通知', run: async () => {} },
    ]);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    expect(runs.stop(started.id)).toBe(true);
    expect(runs.snapshot(started.id)?.status).toBe('stopping');
    expect(aborted).toBe(true);
    const settled = settleOf(runs);
    gate.resolve();
    const done = await settled;
    expect(done.status).toBe('stopped');
    expect(done.stages.map((one) => one.state)).toEqual(['stopped', 'pending']);
  });

  it('★★ 没声明 stoppable 就停不了：stop 回 false，run 不 abort', async () => {
    const gate = deferred();
    const { runs } = engineOf(
      [
        {
          id: 'a',
          title: '发布',
          run: async (ctx) => {
            expect(ctx.signal.aborted).toBe(false);
            await gate.promise;
          },
        },
      ],
      { stoppable: false },
    );
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    expect(runs.stop(started.id)).toBe(false);
    expect(runs.snapshot(started.id)?.status).toBe('running');
    const settled = settleOf(runs);
    gate.resolve();
    const done = await settled;
    expect(done.status).toBe('ok');
  });
});

describe('长任务阶段树：等待、子阶段与注册表', () => {
  it('★★ 裸干预（只有标题）直接失败：人没法处理，必须给 hint / actions / fields 之一', async () => {
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          ctx.need({ title: '确认发布' });
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('failed');
    expect(done.stages[0]?.state).toBe('failed');
    expect(done.stages[0]?.why).toContain('hint');
  });

  it('★★ 等待阶段：表单 / 回执 / 重查落在 stage 上，不是整趟', async () => {
    const gate = deferred();
    let got: Record<string, string> | null = null;
    let rechecked = 0;
    const { runs } = engineOf([
      {
        id: 'gray',
        title: '灰度',
        run: async (ctx) => {
          ctx.need(
            { title: '确认发布', hint: '灰度 10%' },
            {
              recheck: () => {
                rechecked += 1;
              },
              answer: (values) => {
                got = { ...values };
              },
            },
          );
          await gate.promise;
        },
      },
    ]);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await flush();
    const waiting = runs.snapshot(started.id);
    expect(waiting?.status).toBe('needs-human');
    expect(waiting?.stages[0]?.state).toBe('waiting');
    expect(waiting?.stages[0]?.intervention?.title).toBe('确认发布');
    expect(waiting?.stages[0]?.resumable).toBe(true);
    expect(waiting?.stages[0]?.answerable).toBe(true);
    expect(runs.recheck(started.id, 'gray')).toBe(true);
    expect(rechecked).toBe(1);
    expect(runs.answer(started.id, 'gray', { who: 'a' })).toBe(true);
    expect(got).toEqual({ who: 'a' });
    const settled = settleOf(runs);
    gate.resolve();
    const done = await settled;
    expect(done.status).toBe('ok');
    expect(done.stages[0]?.state).toBe('done');
    expect(done.stages[0]?.intervention).toBeUndefined();
  });

  it('★★ 子阶段：树、产出、进度都归到节点', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const merge = ctx.child('merge', '合并');
          merge.enter();
          merge.log('源分支已合并');
          merge.done();
          const build = ctx.child('build', '构建');
          build.enter();
          build.done({ artifacts: [{ text: 'release-1.5.7.tar.gz' }] });
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    const stage = done.stages[0];
    expect(done.status).toBe('ok');
    expect(stage?.children.map((one) => one.id)).toEqual(['release.merge', 'release.build']);
    expect(stage?.children.map((one) => one.state)).toEqual(['done', 'done']);
    expect(stage?.progress).toEqual({ done: 2, total: 2 });
    expect(done.progress).toEqual({ done: 2, total: 2 });
    expect(stage?.children[1]?.artifacts).toEqual([{ text: 'release-1.5.7.tar.gz' }]);
    expect(stage?.children[0]?.events[0]?.text).toBe('源分支已合并');
  });

  it('★★ 子阶段失败：父阶段聚合 failed，why 在最深的失败节点', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const merge = ctx.child('merge', '合并');
          merge.enter();
          merge.done();
          const build = ctx.child('build', '构建');
          build.enter();
          build.fail('boom');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    const stage = done.stages[0];
    expect(done.status).toBe('failed');
    expect(stage?.state).toBe('failed');
    expect(stage?.why).toBeUndefined();
    expect(stage?.children[1]?.why).toBe('boom');
    expect(stage?.children[0]?.state).toBe('done');
    expect(stage?.progress).toEqual({ done: 1, total: 2 });
  });

  it('★★ 结算校验：执行体返回时还有未收尾子阶段，父阶段判 failed', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          ctx.child('pending', '没做');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.status).toBe('failed');
    expect(done.stages[0]?.state).toBe('failed');
    expect(done.stages[0]?.why).toContain('子阶段还没收尾');
    expect(done.stages[0]?.children[0]?.state).toBe('pending');
  });

  it('★★ 跳过父阶段：整棵子树一起 skipped，进度算完成', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const gate = ctx.child('gate', '门');
          const nested = gate.child('nested', '里面');
          gate.enter();
          nested.enter();
          gate.skip('条件不满足');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    const stage = done.stages[0];
    expect(done.status).toBe('ok');
    expect(stage?.children[0]?.state).toBe('skipped');
    expect(stage?.children[0]?.children[0]?.state).toBe('skipped');
    expect(stage?.children[0]?.events[0]?.text).toBe('条件不满足');
    expect(done.progress).toEqual({ done: 1, total: 1 });
  });

  it('★★ 没有整趟级的产出：写在哪一步就归哪一步，快照上也没有 root', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          ctx.artifact({ text: '阶段产出' });
          ctx.link({ href: 'https://example.com/report', text: '详情' });
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.stages[0]?.artifacts).toEqual([{ text: '阶段产出' }]);
    expect(done.stages[0]?.links).toEqual([{ href: 'https://example.com/report', text: '详情' }]);
    expect('root' in done).toBe(false);
  });

  it('★★ 警告是事件，不改阶段状态', async () => {
    const { runs } = engineOf([
      {
        id: 'a',
        title: 'A',
        run: async (ctx) => {
          ctx.warn('注意');
          ctx.log('信息');
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    expect(done.stages[0]?.state).toBe('done');
    expect(done.stages[0]?.events.map((one) => one.kind)).toEqual(['warning', 'log']);
  });

  it('★★ 同 workspace + target 已有活的就不重复起；stop 后能看到 stopped', async () => {
    const gate = deferred();
    const { runs } = engineOf([
      {
        id: 'a',
        title: 'A',
        run: async () => {
          await gate.promise;
        },
      },
    ]);
    const one = runs.start({ workspace: '/w/a', target: 'release' });
    const two = runs.start({ workspace: '/w/a', target: 'release' });
    expect(two.id).toBe(one.id);
    expect(runs.live()).toHaveLength(1);
    const settled = settleOf(runs);
    gate.resolve();
    const done = await settled;
    expect(done.status).toBe('ok');
    const seenAt = runs.snapshot(one.id)?.at;
    expect(runs.seen(one.id)).toBe(true);
    expect(runs.snapshot(one.id)?.seen).toBe(true);
    expect(runs.snapshot(one.id)?.at).toBe(seenAt);
    expect(runs.live()).toHaveLength(0);
    expect(runs.recent().map((one) => one.id)).toContain(one.id);
    expect(runs.seen(one.id)).toBe(true);
  });

  it('★★ 当前工作区每个 target 只回一趟', async () => {
    const a = deferred();
    const b = deferred();
    const { runs } = engineOf([
      {
        id: 'a',
        title: 'A',
        run: async () => {
          await a.promise;
        },
      },
      {
        id: 'b',
        title: 'B',
        run: async () => {
          await b.promise;
        },
      },
    ]);
    const one = runs.start({ workspace: '/w/a', target: 'a' });
    const two = runs.start({ workspace: '/w/a', target: 'b' });
    expect(runs.current('/w/a').map((one) => one.target).sort()).toEqual(['a', 'b']);
    expect(runs.live()).toHaveLength(2);
    a.resolve();
    b.resolve();
    expect(one.id).not.toBe(two.id);
  });

  it('★★ 定义校验：空计划 / 重复 id / 点号 id / 空标题 / 超长标题 / 坏 attempts 都拒绝', () => {
    const base = { key: 'x', stoppable: true } as const;
    expect(() => createLongTaskTreeRegistry({ ...base, stages: [] })).toThrow();
    expect(() =>
      createLongTaskTreeRegistry({
        ...base,
        stages: [
          { id: 'a', title: 'A', run: async () => {} },
          { id: 'a', title: 'B', run: async () => {} },
        ],
      }),
    ).toThrow();
    expect(() =>
      createLongTaskTreeRegistry({ ...base, stages: [{ id: 'a.b', title: 'A', run: async () => {} }] }),
    ).toThrow();
    expect(() =>
      createLongTaskTreeRegistry({ ...base, stages: [{ id: 'a', title: ' ', run: async () => {} }] }),
    ).toThrow();
    expect(() =>
      createLongTaskTreeRegistry({
        ...base,
        stages: [{ id: 'a', title: 'x'.repeat(41), run: async () => {} }],
      }),
    ).toThrow();
    expect(() =>
      createLongTaskTreeRegistry({
        ...base,
        stages: [{ id: 'a', title: 'A', attempts: 0, run: async () => {} }],
      }),
    ).toThrow();
  });

  it('★★ 子阶段 retry：同一个节点第 2 次，旧子树清掉', async () => {
    const { runs } = engineOf([
      {
        id: 'release',
        title: '发布',
        run: async (ctx) => {
          const build = ctx.child('build', '构建');
          build.enter();
          build.fail('flaky');
          build.retry();
          build.done();
        },
      },
    ]);
    const settled = settleOf(runs);
    runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settled;
    const child = done.stages[0]?.children[0];
    expect(done.status).toBe('ok');
    expect(child?.state).toBe('done');
    expect(child?.attempt).toBe(2);
    expect(child?.events.some((event) => event.kind === 'warning')).toBe(true);
  });
});
