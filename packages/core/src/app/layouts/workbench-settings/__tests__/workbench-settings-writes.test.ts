import { describe, expect, it } from 'vitest';
import type { WriteOutcome } from '@dsh-workbench/shared';
import { createWorkbenchSettingsWrites } from '../options/workbench-settings-writes';

interface Call {
  readonly request: Record<string, unknown>;
  readonly networkText: string;
}

const ok = async (): Promise<WriteOutcome<unknown>> => ({ ok: true, value: undefined });

function setup(response: (call: Call) => Promise<WriteOutcome<unknown>>) {
  const calls: Call[] = [];
  const store = createWorkbenchSettingsWrites({
    write: (request, networkText) => {
      const call = { request, networkText };
      calls.push(call);
      return response(call);
    },
  });
  return { calls, store };
}

async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1) await Promise.resolve();
}

describe('设置 section 的写状态：按行 key 隔离', () => {
  it('send 先置 busy 清失败，成功后再清 busy；每个 key 吃各自的文案', async () => {
    const { calls, store } = setup(ok);
    const send = store.send('moduleModel', { moduleModel: null }, '保存失败');
    expect(store.writeOf('moduleModel')).toEqual({ busy: true, failed: null });
    expect(calls[0]).toEqual({ request: { moduleModel: null }, networkText: '保存失败' });
    await send;
    await settle();
    expect(store.writeOf('moduleModel')).toEqual({ busy: false, failed: null });
  });

  it('失败把 message 记在该 key 上，不污染别的行', async () => {
    const { store } = setup(async () => ({
      ok: false,
      message: '保存失败',
      origin: 'transport',
      journaled: false,
    }) as WriteOutcome<unknown>);
    await store.send('mcpOnDemand', { mcpOnDemand: true }, '开关失败');
    await settle();
    expect(store.writeOf('mcpOnDemand')).toEqual({ busy: false, failed: '保存失败' });
    expect(store.writeOf('updatePrerelease')).toEqual({ busy: false, failed: null });
  });

  it('两个行可以同时在飞，各自收尾', async () => {
    const pending: Array<() => void> = [];
    const { store } = setup(
      () => new Promise((resolve) => pending.push(() => resolve({ ok: true, value: undefined }))),
    );
    const first = store.send('moduleModel', { moduleModel: null }, '失败 A');
    const second = store.send('diyPresetSource', { diyPresetSource: 'x' }, '失败 B');
    expect(store.writeOf('moduleModel').busy).toBe(true);
    expect(store.writeOf('diyPresetSource').busy).toBe(true);
    pending[0]?.();
    await first;
    await settle();
    expect(store.writeOf('moduleModel').busy).toBe(false);
    expect(store.writeOf('diyPresetSource').busy).toBe(true);
    pending[1]?.();
    await second;
    await settle();
    expect(store.writeOf('diyPresetSource').busy).toBe(false);
  });
});
