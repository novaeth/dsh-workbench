import { describe, expect, it } from 'vitest';
import type { InstallFailure, Translate, WriteOutcome } from '@dsh-workbench/shared';
import {
  addTaskFailureOf,
  failedMessageOf,
  failedSeatOf,
  marketFailureOf,
  networkSeatOf,
  reasonSeatOf,
  secondaryWriteOf,
  type MarketWriteSeat,
  type SecondaryWritePlan,
  type WriteFailure,
} from '../market-write-seat';

const t: Translate = (key, params) =>
  params === undefined ? key : `${key}(${Object.values(params).map(String).join(',')})`;

function installFailure(): InstallFailure {
  return {
    kind: 'permission',
    command: 'pnpm add -g demo',
    exitCode: 255,
    output: 'EACCES',
    current: { uid: 0, gid: 0 },
    fix: { kind: 'handoff' },
  };
}

function hostFailure(
  fields: {
    message?: string;
    detail?: string;
    failure?: InstallFailure;
    pendingBuilds?: readonly string[];
    journaled?: boolean;
  } = {},
): WriteFailure {
  return {
    ok: false,
    message: fields.message ?? 'boom',
    ...(fields.detail === undefined ? {} : { detail: fields.detail }),
    ...(fields.failure === undefined ? {} : { failure: fields.failure }),
    ...(fields.pendingBuilds === undefined ? {} : { pendingBuilds: fields.pendingBuilds }),
    ...(fields.journaled === undefined ? {} : { journaled: fields.journaled }),
  };
}

const transportFailure: WriteFailure = { ok: false, message: 'offline', origin: 'transport' };

describe('market-write-seat：失败写结果翻成失败座', () => {
  it('origin 是 transport → 只标 transport，不套文案', () => {
    expect(failedSeatOf(transportFailure, t)).toEqual({ transport: true });
    expect(failedSeatOf({ ...hostFailure({ detail: 'x' }), origin: 'transport' }, t)).toEqual({ transport: true });
  });

  it('只有 message 的宿主失败 → 只带翻译后的 message', () => {
    expect(failedSeatOf(hostFailure(), t)).toEqual({
      transport: false,
      message: failedMessageOf(t, 'boom'),
    });
    expect(failedSeatOf(hostFailure({ message: 'boom' }), t)).not.toHaveProperty('detail');
    expect(failedSeatOf(hostFailure({ message: 'boom' }), t)).not.toHaveProperty('failure');
    expect(failedSeatOf(hostFailure({ message: 'boom' }), t)).not.toHaveProperty('pendingBuilds');
  });

  it('带 detail / failure / pendingBuilds 的宿主失败原样带上', () => {
    const failure = installFailure();
    const seat = failedSeatOf(
      hostFailure({ message: 'EACCES', detail: '权限', failure, pendingBuilds: ['a', 'b'] }),
      t,
    );
    expect(seat).toEqual({
      transport: false,
      message: failedMessageOf(t, 'EACCES'),
      detail: '权限',
      failure,
      pendingBuilds: ['a', 'b'],
    });
  });

  it('reasonSeatOf 与 networkSeatOf 都把原因嵌进 failed 文案', () => {
    expect(reasonSeatOf(t, 'no-market')).toEqual({ message: failedMessageOf(t, 'no-market') });
    expect(failedMessageOf(t, 'no-market')).toBe('panels.market.failed(no-market)');
    expect(networkSeatOf(t)).toEqual({
      message: 'panels.market.failed(panels.market.add.failureNetwork)',
    });
    expect(networkSeatOf(t)).toEqual(reasonSeatOf(t, t('panels.market.add.failureNetwork')));
  });
});

describe('market-write-seat：两份座位 adapter', () => {
  it('addTaskFailureOf 把 failure 映射到 installFailure，并保住 detail / pendingBuilds', () => {
    const failure = installFailure();
    expect(addTaskFailureOf({ message: 'm' })).toEqual({ message: 'm' });
    expect(addTaskFailureOf({ message: 'm', detail: 'd', failure, pendingBuilds: ['p'] })).toEqual({
      message: 'm',
      detail: 'd',
      installFailure: failure,
      pendingBuilds: ['p'],
    });
  });

  it('marketFailureOf 只有 id + message 时不带别的键', () => {
    const seat: MarketWriteSeat = { message: 'm' };
    expect(marketFailureOf(seat, { id: 'u' })).toEqual({ id: 'u', message: 'm' });
  });

  it('marketFailureOf 补上 action / retry / requestId 与座位字段', () => {
    const failure = installFailure();
    expect(
      marketFailureOf(
        { message: 'm', detail: 'd', failure, pendingBuilds: ['p'] },
        { id: 'u', action: 'update', retry: 'update', requestId: 'req-1' },
      ),
    ).toEqual({
      id: 'u',
      action: 'update',
      retry: 'update',
      requestId: 'req-1',
      message: 'm',
      detail: 'd',
      failure,
      pendingBuilds: ['p'],
    });
  });
});

interface RecordedPlan {
  readonly events: string[];
  readonly plan: SecondaryWritePlan;
}

function recordedPlan(input: {
  taskId: string | null;
  result: () => Promise<WriteOutcome<unknown>>;
}): RecordedPlan {
  const events: string[] = [];
  return {
    events,
    plan: {
      taskId: input.taskId,
      translate: () => t,
      flag: (on) => events.push(`flag:${String(on)}`),
      clear: (taskId) => events.push(`clear:${taskId}`),
      publish: () => events.push('publish'),
      write: () => {
        events.push('write');
        return input.result();
      },
      failed: (taskId, outcome) => events.push(`failed:${taskId}:${outcome.message}`),
      done: (taskId, value) => events.push(`done:${String(taskId)}:${String(value)}`),
      unreachable: (taskId, seat) => events.push(`unreachable:${taskId}:${seat.message}`),
    },
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('market-write-seat：收尾写骨架', () => {
  it('成功：置旗 → 清 actionFailure → publish → write → 复位旗 → done → publish', async () => {
    const { events, plan } = recordedPlan({
      taskId: 'req-1',
      result: () => Promise.resolve({ ok: true, value: 'v' }),
    });
    secondaryWriteOf(plan);
    expect(events).toEqual(['flag:true', 'clear:req-1', 'publish', 'write']);
    await flush();
    expect(events).toEqual([
      'flag:true',
      'clear:req-1',
      'publish',
      'write',
      'flag:false',
      'done:req-1:v',
      'publish',
    ]);
  });

  it('业务失败：复位旗后走 failed，不走 done', async () => {
    const { events, plan } = recordedPlan({
      taskId: 'req-1',
      result: () => Promise.resolve(hostFailure({ message: 'denied' })),
    });
    secondaryWriteOf(plan);
    await flush();
    expect(events).toEqual([
      'flag:true',
      'clear:req-1',
      'publish',
      'write',
      'flag:false',
      'failed:req-1:denied',
      'publish',
    ]);
  });

  it('网络失败：复位旗后走 unreachable，座位默认落 failureNetwork 文案', async () => {
    const { events, plan } = recordedPlan({
      taskId: 'req-1',
      result: () => Promise.reject(new Error('offline')),
    });
    secondaryWriteOf(plan);
    await flush();
    expect(events).toEqual([
      'flag:true',
      'clear:req-1',
      'publish',
      'write',
      'flag:false',
      `unreachable:req-1:${t('panels.market.failed', { reason: t('panels.market.add.failureNetwork') })}`,
      'publish',
    ]);
  });

  it('没有 taskId：不清 actionFailure，业务失败与网络失败都不写台账，成功仍走 done', async () => {
    const business = recordedPlan({
      taskId: null,
      result: () => Promise.resolve(hostFailure()),
    });
    secondaryWriteOf(business.plan);
    await flush();
    expect(business.events).toEqual(['flag:true', 'publish', 'write', 'flag:false', 'publish']);

    const network = recordedPlan({
      taskId: null,
      result: () => Promise.reject(new Error('offline')),
    });
    secondaryWriteOf(network.plan);
    await flush();
    expect(network.events).toEqual(['flag:true', 'publish', 'write', 'flag:false', 'publish']);

    const success = recordedPlan({
      taskId: null,
      result: () => Promise.resolve({ ok: true, value: 'v' }),
    });
    secondaryWriteOf(success.plan);
    await flush();
    expect(success.events).toEqual(['flag:true', 'publish', 'write', 'flag:false', 'done:null:v', 'publish']);
  });
});