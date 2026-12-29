import { describe, expect, it } from 'vitest';
import type {
  LongTaskSnapshot,
  LongTaskTreeChange,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '../../../contract/long-task/tree.js';
import { createLongTaskHost } from '../long-task-host.js';
import { createLongTaskTreeRegistry } from '../long-task-tree.js';

function settleOf(runs: LongTaskTreeRegistry): Promise<LongTaskSnapshot> {
  return new Promise((resolve) => {
    const off = runs.onChange((change) => {
      if (change.kind !== 'settle') return;
      off();
      resolve(change.snapshot);
    });
  });
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const definitionOf = (title: string): LongTaskTreeDefinition => ({
  key: 'release',
  stoppable: true,
  stages: [{ id: 'a', title, run: async () => {} }],
});

describe('longTasks.define：阶段树接进 host', () => {
  it('★★ define 建注册表、start 跑树、bump 打 runs 路由、notifyTree 收到变化', async () => {
    const bumps: string[][] = [];
    const changes: LongTaskTreeChange[] = [];
    const box = createLongTaskHost({
      unit: 'demo',
      bump: (facts) => {
        bumps.push([...facts]);
      },
      notifyTree: (change) => {
        changes.push(change);
      },
    });
    const runs = box.host.define(definitionOf('A'));
    const settle = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    const done = await settle;
    expect(done.status).toBe('ok');
    expect(runs.snapshot(started.id)?.status).toBe('ok');
    expect(bumps.at(-1)).toEqual(['demo/runs']);
    expect(changes.some((change) => change.kind === 'settle')).toBe(true);
    box.dispose();
  });

  it('★★ 同一个 host 内同 unit/key 再次 define：复用注册表并按新定义起新的一趟', async () => {
    const box = createLongTaskHost({ unit: 'demo', bump: () => {} });
    const runsA = box.host.define(definitionOf('旧'));
    const runsB = box.host.define(definitionOf('新'));
    expect(runsB).toBe(runsA);
    const settle = settleOf(runsB);
    const started = runsB.start({ workspace: '/w/a', target: 'release' });
    const done = await settle;
    expect(done.stages[0]?.title).toBe('新');
    expect(runsB.snapshot(started.id)?.stages[0]?.title).toBe('新');
    box.dispose();
  });

  it('★★ 第二个 host 是另一张表：看不到第一个实例正在跑的任务', async () => {
    const gate = deferred();
    const first = createLongTaskHost({ unit: 'demo', bump: () => {} });
    const runsA = first.host.define({
      key: 'release',
      stoppable: true,
      stages: [{ id: 'a', title: '旧', run: async () => { await gate.promise; } }],
    });
    const second = createLongTaskHost({ unit: 'demo', bump: () => {} });
    const runsB = second.host.define(definitionOf('新'));
    expect(runsB).not.toBe(runsA);
    const settled = settleOf(runsA);
    const started = runsA.start({ workspace: '/w/a', target: 'release' });
    expect(runsA.snapshot(started.id)?.status).toBe('running');
    expect(runsB.snapshot(started.id)).toBeNull();
    gate.resolve();
    await settled;
    first.dispose();
    second.dispose();
  });

  it('★★ registry.rebind：已经起的一趟保持旧快照，新的一趟用新定义', async () => {
    const runs = createLongTaskTreeRegistry(definitionOf('旧'));
    const oldSettle = settleOf(runs);
    const oldRun = runs.start({ workspace: '/w/a', target: 'old' });
    const oldDone = await oldSettle;
    expect(oldDone.stages[0]?.title).toBe('旧');
    runs.rebind(definitionOf('新'));
    const newSettle = settleOf(runs);
    const newRun = runs.start({ workspace: '/w/a', target: 'new' });
    const newDone = await newSettle;
    expect(newDone.stages[0]?.title).toBe('新');
    expect(runs.snapshot(oldRun.id)?.stages[0]?.title).toBe('旧');
    expect(runs.snapshot(newRun.id)?.stages[0]?.title).toBe('新');
  });

  it('★★ treeSnapshots：本单元 define 的运行汇总', async () => {
    const box = createLongTaskHost({ unit: 'demo', bump: () => {} });
    const runs = box.host.define(definitionOf('A'));
    expect(box.host.treeSnapshots()).toEqual([]);
    const settle = settleOf(runs);
    const started = runs.start({ workspace: '/w/a', target: 'release' });
    await settle;
    const snapshots = box.host.treeSnapshots();
    expect(snapshots.map((one) => one.id)).toContain(started.id);
    expect(snapshots.find((one) => one.id === started.id)?.status).toBe('ok');
    box.dispose();
  });
});
