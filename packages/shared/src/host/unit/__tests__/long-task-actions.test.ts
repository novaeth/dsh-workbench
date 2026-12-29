import { describe, expect, it, vi } from 'vitest';
import type { LongTaskSnapshot, LongTaskStage, LongTaskStageWait } from '../../../contract/long-task/tree.js';
import type { LongTaskTreeRuns } from '../long-task-host.js';
import { answerLongTaskOf, confirmLongTaskOf, recheckLongTaskOf, seenLongTaskOf } from '../long-task-actions.js';

const WAIT_AT = '2026-12-01T02:00:00.000Z';

function stageOf(over: Partial<LongTaskStage> & Pick<LongTaskStage, 'id' | 'title'>): LongTaskStage {
  return {
    state: 'pending',
    attempt: 1,
    progress: { done: 0, total: 1 },
    events: [],
    artifacts: [],
    links: [],
    children: [],
    ...over,
  };
}

function snapshotOf(over: Partial<LongTaskSnapshot> = {}): LongTaskSnapshot {
  return {
    id: 'run-1',
    key: 'release',
    workspace: '/w/a',
    target: 'release',
    status: 'needs-human',
    progress: { done: 0, total: 1 },
    stages: [],
    startedAt: '2026-12-01T02:00:00.000Z',
    at: '2026-12-01T02:10:00.000Z',
    seen: false,
    ...over,
  };
}

function waitOf(over: Partial<LongTaskStageWait> = {}): LongTaskStageWait {
  return {
    mode: 'auto',
    timedOut: false,
    checking: false,
    checks: 0,
    since: WAIT_AT,
    idleSince: WAIT_AT,
    timeoutMs: 10000,
    ...over,
  };
}

function facadeOf(snapshots: readonly LongTaskSnapshot[], over: Partial<LongTaskTreeRuns> = {}): LongTaskTreeRuns {
  return {
    recent: () => snapshots,
    current: (workspace) => snapshots.filter((snapshot) => snapshot.workspace === workspace),
    snapshot: (id) => snapshots.find((snapshot) => snapshot.id === id) ?? null,
    stop: () => false,
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => false,
    ...over,
  };
}

function waitingStage(over: Partial<LongTaskStage> = {}): LongTaskStage {
  return stageOf({ id: 'gray', title: '灰度', state: 'waiting', ...over });
}

describe('长任务等待动作：等待查询的拒绝顺序', () => {
  it('★ 缺 id、缺 stageId、查无任务、查无步骤、stopping、已结束、不在 waiting', async () => {
    const stage = waitingStage({ answerable: true, wait: waitOf() });
    const runs = facadeOf([snapshotOf({ stages: [stage] })]);
    expect(answerLongTaskOf({ runs, id: '', stageId: 'gray', values: {} })).toEqual({ kind: 'missing-id' });
    expect(answerLongTaskOf({ runs, id: 'run-1', stageId: '', values: {} })).toEqual({ kind: 'missing-stage-id' });
    expect(answerLongTaskOf({ runs, id: 'nope', stageId: 'gray', values: {} })).toEqual({ kind: 'not-found' });
    expect(answerLongTaskOf({ runs, id: 'run-1', stageId: 'nope', values: {} })).toEqual({ kind: 'missing-stage' });

    const stopping = facadeOf([snapshotOf({ status: 'stopping', stages: [stage] })]);
    expect(answerLongTaskOf({ runs: stopping, id: 'run-1', stageId: 'nope', values: {} })).toEqual({
      kind: 'missing-stage',
    });
    expect(answerLongTaskOf({ runs: stopping, id: 'run-1', stageId: 'gray', values: {} })).toEqual({
      kind: 'stopping',
    });

    const settled = facadeOf([snapshotOf({ status: 'ok', stages: [stage] })]);
    expect(confirmLongTaskOf({ runs: settled, id: 'run-1', stageId: 'gray' })).toEqual({
      kind: 'settled',
      status: 'ok',
    });

    const running = facadeOf([snapshotOf({ stages: [waitingStage({ state: 'running' })] })]);
    await expect(recheckLongTaskOf({ runs: running, id: 'run-1', stageId: 'gray', intent: 'check' })).resolves.toEqual({
      kind: 'not-waiting',
    });
  });
});

describe('长任务等待动作：回执', () => {
  it('★ 不可回执、没有表单、缺必填项、提交失败与成功', () => {
    const notAnswerable = facadeOf([
      snapshotOf({ stages: [waitingStage({ answerable: false, intervention: { title: '确认' } })] }),
    ]);
    expect(answerLongTaskOf({ runs: notAnswerable, id: 'run-1', stageId: 'gray', values: {} })).toEqual({
      kind: 'not-answerable',
    });

    const noFields = facadeOf([snapshotOf({ stages: [waitingStage({ answerable: true, intervention: { title: '确认' } })] })]);
    expect(answerLongTaskOf({ runs: noFields, id: 'run-1', stageId: 'gray', values: {} })).toEqual({
      kind: 'no-fields',
    });

    const fields = facadeOf([
      snapshotOf({
        stages: [
          waitingStage({
            answerable: true,
            intervention: {
              title: '确认',
              fields: [
                { key: 'code', label: '验证码', required: true },
                { key: 'note', label: '备注' },
              ],
            },
          }),
        ],
      }),
    ]);
    expect(answerLongTaskOf({ runs: fields, id: 'run-1', stageId: 'gray', values: {} })).toMatchObject({
      kind: 'missing-fields',
      fields: [{ key: 'code', label: '验证码' }],
    });

    const answered: unknown[] = [];
    const success = facadeOf([snapshotOf({ stages: [waitingStage({ answerable: true, intervention: { title: '确认', fields: [{ key: 'code', label: '验证码', required: true }] } })] })], {
      answer: (id, stageId, values) => {
        answered.push([id, stageId, values]);
        return true;
      },
    });
    expect(answerLongTaskOf({ runs: success, id: 'run-1', stageId: 'gray', values: { code: '1234', extra: 7 } })).toEqual({
      kind: 'answered',
    });
    expect(answered).toEqual([['run-1', 'gray', { code: '1234' }]]);

    const failed = facadeOf([snapshotOf({ stages: [waitingStage({ answerable: true, intervention: { title: '确认', fields: [{ key: 'code', label: '验证码' }] } })] })], {
      answer: () => false,
    });
    expect(answerLongTaskOf({ runs: failed, id: 'run-1', stageId: 'gray', values: { code: '1234' } })).toEqual({
      kind: 'not-answered',
    });
  });
});

describe('长任务等待动作：复查与确认', () => {
  it('★ wait 节点透传 probe 结果、probe 缺席与抛错', async () => {
    const stages = [waitingStage({ wait: waitOf(), resumable: true, answerable: false })];
    const snapshot = snapshotOf({ stages });
    const relay = async (probe: LongTaskTreeRuns['probe']): Promise<unknown> => {
      const runs = facadeOf([snapshot], probe === undefined ? {} : { probe });
      return recheckLongTaskOf({ runs, id: 'run-1', stageId: 'gray', intent: 'check' });
    };
    await expect(relay(() => 'resumed')).resolves.toEqual({ kind: 'probed', result: 'resumed' });
    await expect(relay(undefined)).resolves.toEqual({ kind: 'probe-missing' });
    await expect(relay(() => null)).resolves.toEqual({ kind: 'probe-missing' });
    await expect(
      relay(() => {
        throw new Error('boom');
      }),
    ).resolves.toEqual({ kind: 'probe-failed' });
  });

  it('★★ probe 超时上限：timeoutMs=3000 时等 2750ms 才回 checking', async () => {
    vi.useFakeTimers();
    try {
      const runs = facadeOf([snapshotOf({ stages: [waitingStage({ wait: waitOf({ timeoutMs: 3000 }) })] })], {
        probe: () => new Promise<never>(() => undefined),
      });
      const pending = recheckLongTaskOf({ runs, id: 'run-1', stageId: 'gray', intent: 'check' });
      let settled = false;
      void pending.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(2749);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toEqual({ kind: 'probed', result: 'checking' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('★ 无 wait：resumable 才走 recheck；不可复查与 recheck 失败分开', async () => {
    const notResumable = facadeOf([snapshotOf({ stages: [waitingStage()] })]);
    await expect(
      recheckLongTaskOf({ runs: notResumable, id: 'run-1', stageId: 'gray', intent: 'check' }),
    ).resolves.toEqual({ kind: 'not-resumable' });

    const rechecked = facadeOf([snapshotOf({ stages: [waitingStage({ resumable: true })] })], {
      recheck: () => true,
    });
    await expect(
      recheckLongTaskOf({ runs: rechecked, id: 'run-1', stageId: 'gray', intent: 'check' }),
    ).resolves.toEqual({ kind: 'rechecked' });

    const notRechecked = facadeOf([snapshotOf({ stages: [waitingStage({ resumable: true })] })]);
    await expect(
      recheckLongTaskOf({ runs: notRechecked, id: 'run-1', stageId: 'gray', intent: 'check' }),
    ).resolves.toEqual({ kind: 'not-rechecked' });
  });

  it('★ 确认：无 wait、有 fields、无 confirm、确认失败与成功', async () => {
    const noWait = facadeOf([snapshotOf({ stages: [waitingStage({ intervention: { title: '确认' } })] })]);
    expect(confirmLongTaskOf({ runs: noWait, id: 'run-1', stageId: 'gray' })).toEqual({
      kind: 'not-confirmable-no-wait',
    });

    const fields = facadeOf([
      snapshotOf({ stages: [waitingStage({ wait: waitOf(), intervention: { title: '确认', fields: [{ key: 'code', label: '验证码' }] } })] }),
    ]);
    expect(confirmLongTaskOf({ runs: fields, id: 'run-1', stageId: 'gray' })).toEqual({
      kind: 'not-confirmable-fields',
    });

    const noHandler = facadeOf([snapshotOf({ stages: [waitingStage({ wait: waitOf(), intervention: { title: '确认' } })] })]);
    expect(confirmLongTaskOf({ runs: noHandler, id: 'run-1', stageId: 'gray' })).toEqual({
      kind: 'not-confirmable-handler',
    });

    const failed = facadeOf([snapshotOf({ stages: [waitingStage({ wait: waitOf(), intervention: { title: '确认' } })] })], {
      confirm: () => false,
    });
    expect(confirmLongTaskOf({ runs: failed, id: 'run-1', stageId: 'gray' })).toEqual({ kind: 'not-confirmed' });

    const confirmed = facadeOf([snapshotOf({ stages: [waitingStage({ wait: waitOf(), intervention: { title: '确认' } })] })], {
      confirm: () => true,
    });
    expect(confirmLongTaskOf({ runs: confirmed, id: 'run-1', stageId: 'gray' })).toEqual({ kind: 'confirmed' });
    await expect(
      recheckLongTaskOf({ runs: confirmed, id: 'run-1', stageId: 'gray', intent: 'confirm' }),
    ).resolves.toEqual({ kind: 'confirmed' });
  });
});

describe('长任务等待动作：已查看', () => {
  it('★ 缺 id、查无任务、未结算与已结算', () => {
    const runs = facadeOf([snapshotOf({ status: 'ok' })], { seen: () => true });
    expect(seenLongTaskOf({ runs, id: '' })).toEqual({ kind: 'missing-id' });
    expect(seenLongTaskOf({ runs, id: 'nope' })).toEqual({ kind: 'not-found' });
    expect(seenLongTaskOf({ runs, id: 'run-1' })).toEqual({ kind: 'seen' });
    const running = facadeOf([snapshotOf()]);
    expect(seenLongTaskOf({ runs: running, id: 'run-1' })).toEqual({ kind: 'not-settled' });
  });
});
