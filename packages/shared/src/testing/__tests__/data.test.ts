import { describe, expect, it } from 'vitest';
import type { RequestPlan } from '../../contract/readers/data.js';
import {
  createFailingDataReader,
  createFakeDataReader,
  createMarkerDataReader,
  createNoopDataReader,
} from '../data.js';

const plan: RequestPlan = {
  steps: [
    { name: 'one', request: { method: 'GET', path: '/one' } },
    { name: 'two', request: { method: 'GET', path: '/two' } },
  ],
};

describe('假的 DataReader 只覆盖宿主要用的 read + plan', () => {
  it('createNoopDataReader 的读 / 读取计划都回统一的未注入文案', async () => {
    const reader = createNoopDataReader();
    const read = await reader.read({ kind: 'http', url: 'https://example.com/x' });
    expect(read).toEqual({
      ok: false,
      error: { code: 'invalid-request', message: '没有注入 DataReader：模块只能走 deps.data 读数据' },
    });
    expect((await reader.plan(plan))['one']).toMatchObject({ ok: false, error: { code: 'invalid-request' } });
  });

  it('createFailingDataReader 保留调用方给的消息，计划按步骤名回同一错误', async () => {
    const reader = createFailingDataReader({ code: 'invalid-request', message: 'gate: 没有注入 DataReader' });

    expect(await reader.read({ kind: 'http', url: 'https://example.com/x' })).toEqual({
      ok: false,
      error: { code: 'invalid-request', message: 'gate: 没有注入 DataReader' },
    });
    const planned = await reader.plan(plan);
    expect(planned['one']).toEqual({
      ok: false,
      error: { code: 'invalid-request', message: 'gate: 没有注入 DataReader' },
    });
    expect(planned['two']).toEqual(planned['one']);
  });

  it('createMarkerDataReader 回同一标记，读取计划回空表', async () => {
    const marker = { adapterSet: 'fake' };
    const reader = createMarkerDataReader(marker);

    expect(await reader.read({ kind: 'http', url: 'https://example.com/x' })).toEqual({ ok: true, data: marker });
    expect(await reader.plan(plan)).toEqual({});
  });

  it('createFakeDataReader 记住读请求并回调用方给的值', async () => {
    const reader = createFakeDataReader({ ok: true, data: 7 });
    expect(await reader.read({ kind: 'http', url: 'https://example.com/x' })).toEqual({ ok: true, data: 7 });
    expect(reader.requests).toHaveLength(1);
    expect((await reader.plan(plan))['one']).toEqual({ ok: true, data: null });
  });
});
