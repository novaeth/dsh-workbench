import { describe, expect, it } from 'vitest';
import type { ActivityEntry, ReadEntry, RestartRequired } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  createLandingBook,
  WORKING_STALL_FAILURE,
  type LandingLedger,
} from '../market/market-landing-book';

function entryOf(patch: Partial<ActivityEntry>): ActivityEntry {
  return {
    requestId: 'r1',
    target: 'unit:a',
    kind: 'installing',
    status: 'awaiting-landing',
    landing: 'roster',
    startedAt: 1,
    ...patch,
  };
}

function restartOf(patch: Partial<RestartRequired>): RestartRequired {
  return {
    target: 'unit:a',
    kind: 'module',
    state: 'confirming',
    requestId: 'r1',
    reason: 'applied',
    since: 1,
    ...patch,
  };
}

function ledgerOf(
  activity: readonly ActivityEntry[] = [],
  restart: readonly RestartRequired[] = [],
): {
  readonly state: {
    activity: ActivityEntry[];
    restart: RestartRequired[];
    bumps: number;
    landed: string[];
    failed: { readonly requestId: string; readonly detail: string | undefined }[];
  };
  readonly ledger: LandingLedger;
} {
  const state = {
    activity: [...activity],
    restart: [...restart],
    bumps: 0,
    landed: [] as string[],
    failed: [] as { readonly requestId: string; readonly detail: string | undefined }[],
  };
  const ledger: LandingLedger = {
    activity: () => state.activity,
    restart: () => state.restart,
    updateActivity: (change) => {
      state.activity = change(state.activity);
    },
    updateRestart: (change) => {
      state.restart = change(state.restart);
    },
    landed: (requestId) => {
      state.landed.push(requestId);
      const target = state.activity.find((entry) => entry.requestId === requestId)?.target;
      state.activity = state.activity.map((entry) =>
        entry.requestId === requestId ? { ...entry, status: 'succeeded' } : entry,
      );
      if (target !== undefined) state.restart = state.restart.filter((record) => record.target !== target);
      state.bumps += 1;
    },
    failActivity: (requestId, input) => {
      state.failed.push({ requestId, detail: input.detail });
      state.activity = state.activity.map((entry) =>
        entry.requestId === requestId
          ? { ...entry, status: 'failed', failureCode: input.code, failure: input.detail }
          : entry,
      );
      state.bumps += 1;
    },
    bump: () => {
      state.bumps += 1;
    },
  };
  return { state, ledger };
}

describe('落地读票本', () => {
  it('open 开票、记尝试次数并只 bump 一次；空票不动', () => {
    const { state, ledger } = ledgerOf([entryOf({})]);
    const book = createLandingBook(ledger);
    book.open([], 10);
    expect(state.bumps).toBe(0);
    expect(book.reads()).toEqual([]);
    book.open([{ readId: 'read1', target: 'unit:a', requestId: 'r1' }], 10);
    expect(state.bumps).toBe(1);
    expect(book.reads()).toEqual([
      {
        readId: 'read1',
        requestId: 'r1',
        purpose: 'landing',
        scope: { mode: 'targets', targets: ['unit:a'] },
        status: 'running',
        startedAt: 10,
      },
    ]);
    expect(state.activity[0]).toMatchObject({ landingAttempts: 1, lastLandingAt: 10 });
  });

  it('conclude landed 结清读、判活动成功、清同目标重启标记', () => {
    const { state, ledger } = ledgerOf([entryOf({})], [restartOf({})]);
    const book = createLandingBook(ledger);
    const read = { readId: 'read1', target: 'unit:a', requestId: 'r1' };
    book.open([read], 10);
    book.conclude([{ read, outcome: 'landed' }], 20);
    expect(book.reads()[0]).toMatchObject({ status: 'completed', outcome: 'landed', concludedAt: 20 });
    expect(state.activity[0]).toMatchObject({ status: 'succeeded', result: 'installed' });
    expect(state.restart).toEqual([]);
  });

  it('conclude not-landed 只结清读，不动活动与重启标记', () => {
    const { state, ledger } = ledgerOf([entryOf({})], [restartOf({})]);
    const book = createLandingBook(ledger);
    const read = { readId: 'read1', target: 'unit:a', requestId: 'r1' };
    book.open([read], 10);
    const bumps = state.bumps;
    book.conclude([{ read, outcome: 'not-landed' }], 20);
    expect(state.bumps).toBe(bumps + 1);
    expect(book.reads()[0]).toMatchObject({ status: 'completed', outcome: 'not-landed' });
    expect(state.activity[0]).toMatchObject({ status: 'awaiting-landing' });
    expect(state.restart).toHaveLength(1);
  });

  it('fail 把读与等待落地的条目一起判失败', () => {
    const { state, ledger } = ledgerOf([entryOf({})]);
    const book = createLandingBook(ledger);
    const read = { readId: 'read1', target: 'unit:a', requestId: 'r1' };
    book.open([read], 10);
    book.fail([read], 'probe-error', 30);
    expect(book.reads()[0]).toMatchObject({ status: 'failed', reason: 'probe-error', concludedAt: 30 });
    expect(state.activity[0]).toMatchObject({
      status: 'failed',
      failure: 'probe-error',
      reason: 'probe-error',
      failureCode: 'read-failed',
    });
  });

  it('exhaust 把在跑的落地读收成 unchecked，活动判 unconfirmed', () => {
    const { state, ledger } = ledgerOf([entryOf({})]);
    const book = createLandingBook(ledger);
    const read = { readId: 'read1', target: 'unit:a', requestId: 'r1' };
    book.open([read], 10);
    book.exhaust(['r1'], 40);
    expect(book.reads()[0]).toMatchObject({ status: 'completed', outcome: 'unchecked', concludedAt: 40 });
    expect(state.activity[0]).toMatchObject({
      status: 'unconfirmed',
      failure: 'confirmation-exhausted',
      failureCode: 'confirmation-failed',
      reason: 'unknown',
    });
  });

  it('stall 把卡住的 working 判 interrupted，非 working 不动', () => {
    const { state, ledger } = ledgerOf([
      entryOf({ requestId: 'r1', status: 'working' }),
      entryOf({ requestId: 'r2', status: 'awaiting-landing' }),
    ]);
    const book = createLandingBook(ledger);
    book.stall(['r1', 'r2']);
    expect(state.activity[0]).toMatchObject({
      status: 'interrupted',
      failure: WORKING_STALL_FAILURE,
      reason: 'timeout',
    });
    expect(state.activity[1]).toMatchObject({ status: 'awaiting-landing' });
  });

  it('confirm 版号对不上只把重启标记打回 pending', () => {
    const { state, ledger } = ledgerOf([entryOf({})], [restartOf({ version: '1.0.0' })]);
    const book = createLandingBook(ledger);
    expect(book.confirm('unit:a', true, '2.0.0')).toBe(false);
    expect(state.bumps).toBe(1);
    expect(state.restart[0]).toMatchObject({ state: 'pending' });
    expect(state.activity[0]).toMatchObject({ status: 'awaiting-landing' });
  });

  it('confirm 命中借道 landed，未命中借道 failActivity 并把标记打回 pending', () => {
    const hit = ledgerOf([entryOf({})], [restartOf({})]);
    const hitBook = createLandingBook(hit.ledger);
    expect(hitBook.confirm('unit:a', true, '1.0.0')).toBe(true);
    expect(hit.state.landed).toEqual(['r1']);
    expect(hit.state.restart).toEqual([]);

    const miss = ledgerOf([entryOf({})], [restartOf({})]);
    const missBook = createLandingBook(miss.ledger);
    expect(missBook.confirm('unit:a', false, '1.0.0')).toBe(true);
    expect(miss.state.failed).toEqual([{ requestId: 'r1', detail: 'not-installed' }]);
    expect(miss.state.restart[0]).toMatchObject({ state: 'pending' });
  });

  it('confirm 卸载看“不在”，只剩重启标记时按安装结果清标记', () => {
    const removing = ledgerOf([entryOf({ kind: 'removing' })], [restartOf({})]);
    const removingBook = createLandingBook(removing.ledger);
    expect(removingBook.confirm('unit:a', false)).toBe(true);
    expect(removing.state.landed).toEqual(['r1']);

    const onlyRestart = ledgerOf([], [restartOf({ requestId: 'gone' })]);
    const onlyRestartBook = createLandingBook(onlyRestart.ledger);
    expect(onlyRestartBook.confirm('unit:a', true)).toBe(true);
    expect(onlyRestart.state.restart).toEqual([]);
    expect(onlyRestart.state.bumps).toBe(1);

    const absent = ledgerOf();
    const absentBook = createLandingBook(absent.ledger);
    expect(absentBook.confirm('unit:a', false)).toBe(false);
    expect(absent.state.bumps).toBe(0);
  });

  it('confirm 对卡死的 interrupted 既不成功也不失败', () => {
    const { state, ledger } = ledgerOf([
      entryOf({ status: 'interrupted', failure: WORKING_STALL_FAILURE }),
    ]);
    const book = createLandingBook(ledger);
    expect(book.confirm('unit:a', true)).toBe(false);
    expect(state.bumps).toBe(0);
  });

  it('unconfirm 有活动条目与只剩重启标记两条路都把标记打回 pending', () => {
    const withEntry = ledgerOf([entryOf({ status: 'interrupted' })], [restartOf({})]);
    createLandingBook(withEntry.ledger).unconfirm('unit:a');
    expect(withEntry.state.activity[0]).toMatchObject({
      status: 'unconfirmed',
      failureCode: 'confirmation-failed',
      reason: 'unknown',
    });
    expect(withEntry.state.restart[0]).toMatchObject({ state: 'pending' });

    const onlyRestart = ledgerOf([], [restartOf({})]);
    createLandingBook(onlyRestart.ledger).unconfirm('unit:a');
    expect(onlyRestart.state.restart[0]).toMatchObject({ state: 'pending' });

    const idle = ledgerOf();
    createLandingBook(idle.ledger).unconfirm('unit:a');
    expect(idle.state.bumps).toBe(0);
  });

  it('view 给出活动副本、在跑落地目标与待确认目标', () => {
    const { ledger } = ledgerOf(
      [entryOf({ requestId: 'r1' }), entryOf({ requestId: 'r2', target: 'unit:b', status: 'interrupted' })],
      [restartOf({ target: 'unit:c', state: 'confirming' }), restartOf({ target: 'unit:a', state: 'pending' })],
    );
    const book = createLandingBook(ledger);
    book.open([{ readId: 'read1', target: 'unit:a', requestId: 'r1' }], 10);
    const view = book.view();
    expect(view.entries).toHaveLength(2);
    expect(view.entries).not.toBe(ledger.activity());
    expect([...view.runningLanding]).toEqual(['unit:a']);
    expect(view.confirming).toEqual(['unit:c', 'unit:b']);
  });

  it('restore / interrupt / retain 管读票集合本身', () => {
    const { state, ledger } = ledgerOf([entryOf({})]);
    const book = createLandingBook(ledger);
    const read = { readId: 'read1', target: 'unit:a', requestId: 'r1' };
    book.open([read], 10);
    const saved = book.reads().map((one): ReadEntry => (one.status === 'running' ? ({ ...one, status: 'completed' } as ReadEntry) : one));
    const restored = createLandingBook(ledger);
    restored.restore(saved);
    expect(restored.reads()).toHaveLength(1);
    restored.retain(new Set(['other']));
    expect(restored.reads()).toEqual([]);
    const bumps = state.bumps;
    book.interrupt();
    expect(book.reads()[0]?.status).toBe('interrupted');
    expect(state.bumps).toBe(bumps);
  });
});