import { describe, expect, it } from 'vitest';
import type {
  LongTaskSnapshot,
  LongTaskTreeDefinition,
  LongTaskTreeRegistry,
} from '@dsh-workbench/shared/host-internal/base';
import { createLongTaskRegistries } from '../long-task-registries';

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

describe('长任务注册表表：插件生命周期内的一份', () => {
  it('★★ 同一单元、同一 key 复用注册表；rebind 后旧快照保留旧定义', async () => {
    const registries = createLongTaskRegistries();
    const oldRuns = registries.registryFor('demo', 'release', definitionOf('旧'));
    const oldSettle = settleOf(oldRuns);
    const oldRun = oldRuns.start({ workspace: '/w/a', target: 'release' });
    await oldSettle;

    const newRuns = registries.registryFor('demo', 'release', definitionOf('新'));
    expect(newRuns).toBe(oldRuns);
    const newSettle = settleOf(newRuns);
    const newRun = newRuns.start({ workspace: '/w/a', target: 'release' });
    await newSettle;

    expect(oldRuns.snapshot(oldRun.id)?.stages[0]?.title).toBe('旧');
    expect(newRuns.snapshot(newRun.id)?.stages[0]?.title).toBe('新');
    registries.dispose();
  });

  it('★★ 同一 key 的不同单元、不同注册表实例都互不共享', async () => {
    const left = createLongTaskRegistries();
    const right = createLongTaskRegistries();
    const runsA = left.registryFor('demo', 'release', definitionOf('左'));
    const runsB = left.registryFor('other', 'release', definitionOf('右'));
    const runsC = right.registryFor('demo', 'release', definitionOf('另一个实例'));
    expect(runsB).not.toBe(runsA);
    expect(runsC).not.toBe(runsA);

    const gate = deferred();
    const running = left.registryFor('gate', 'release', {
      key: 'release',
      stoppable: true,
      stages: [{ id: 'a', title: '等', run: async () => { await gate.promise; } }],
    });
    const settled = settleOf(running);
    const started = running.start({ workspace: '/w/a', target: 'release' });
    expect(right.registryFor('gate', 'release', definitionOf('别的实例')).snapshot(started.id)).toBeNull();
    gate.resolve();
    await settled;
    left.dispose();
    right.dispose();
  });

  it('★ dispose 清空本实例注册表；之后再按同一 key 取是新的表', () => {
    const registries = createLongTaskRegistries();
    const first = registries.registryFor('demo', 'release', definitionOf('旧'));
    registries.dispose();
    const second = registries.registryFor('demo', 'release', definitionOf('新'));
    expect(second).not.toBe(first);
    registries.dispose();
  });
});
