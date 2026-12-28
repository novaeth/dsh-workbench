import { describe, expect, it } from 'vitest';
import type { ShellLongTaskRow, Translate, WriteOutcome } from '@dsh-workbench/shared';
import { answerRouteOf, recheckRouteOf, seenRouteOf, stopRouteOf } from '@dsh-workbench/shared';
import { createLongTaskActionStore } from '../long-task-action-store';

const t = ((key: string) => `T:${key}`) as unknown as Translate;

interface Call {
  readonly resource: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly networkText: string;
}

function setup(response: (call: Call) => Promise<WriteOutcome<unknown>>) {
  const calls: Call[] = [];
  const store = createLongTaskActionStore({
    translate: () => t,
    write: (resource, body, networkText) => {
      const call = { resource, body, networkText };
      calls.push(call);
      return response(call);
    },
  });
  return { calls, store };
}

const ok = async (): Promise<WriteOutcome<unknown>> => ({ ok: true, value: undefined });

const row = (id = 'r1', unit = 'issues'): ShellLongTaskRow =>
  ({
    id,
    unit,
    workspace: '/w/x',
    status: 'running',
    snapshot: { stages: [{ id: 's1' }] },
  }) as unknown as ShellLongTaskRow;

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await Promise.resolve();
}

describe('长任务动作 store：一条协议，一处错误文案', () => {
  it('stop 走 stopRouteOf，错误文案用 i18n key，收尾清 busy', async () => {
    let release!: (value: WriteOutcome<unknown>) => void;
    const { calls, store } = setup(
      () => new Promise((resolve) => (release = resolve)),
    );
    store.stop(row());
    expect(store.getState().busy).toEqual({ kind: 'stop', id: 'r1' });
    expect(calls[0]).toEqual({
      resource: stopRouteOf('issues'),
      body: { id: 'r1', workspace: '/w/x' },
      networkText: 'T:longTask.error.stopNetwork',
    });
    release({ ok: true, value: undefined });
    await settle();
    expect(store.getState().busy).toBeNull();
    expect(store.getState().failed).toBeNull();
  });

  it('失败把 outcome.message 落到对应动作的 failed 上', async () => {
    const { store } = setup(async () => ({
      ok: false,
      message: '网络不通，重查请求没发出去',
      origin: 'transport',
      journaled: false,
    }) as WriteOutcome<unknown>);
    store.recheck(row(), 's1');
    await settle();
    expect(store.getState().busy).toBeNull();
    expect(store.getState().failed).toEqual({
      kind: 'recheck',
      id: 'r1',
      text: '网络不通，重查请求没发出去',
    });
  });

  it('recheck 带 stageId 与 intent；answer 成功递增 answeredAt', async () => {
    const { calls, store } = setup(ok);
    store.recheck(row(), 's1');
    await settle();
    expect(calls[0]).toMatchObject({
      resource: recheckRouteOf('issues'),
      body: { id: 'r1', stageId: 's1', intent: 'check' },
      networkText: 'T:longTask.error.recheckNetwork',
    });
    store.answer(row(), 's1', { note: 'ok' });
    await settle();
    expect(calls[1]).toMatchObject({
      resource: answerRouteOf('issues'),
      body: { id: 'r1', stageId: 's1', values: { note: 'ok' } },
      networkText: 'T:longTask.error.answerNetwork',
    });
    expect(store.getState().answeredAt).toBe(1);
  });

  it('seen 去重：同一行只发一次；失败后允许下一次重试', async () => {
    let fail = true;
    const { calls, store } = setup(async () =>
      fail
        ? ({ ok: false, message: 'fail', origin: 'transport', journaled: false } as WriteOutcome<unknown>)
        : ({ ok: true, value: undefined } as WriteOutcome<unknown>),
    );
    store.seen(row());
    store.seen(row());
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      resource: seenRouteOf('issues'),
      body: { id: 'r1' },
      networkText: 'T:longTask.error.seenNetwork',
    });
    fail = false;
    store.seen(row());
    await settle();
    expect(calls).toHaveLength(2);
    store.seen(row());
    await settle();
    expect(calls).toHaveLength(2);
  });
});
