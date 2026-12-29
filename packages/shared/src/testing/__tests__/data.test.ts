import { describe, expect, it } from 'vitest';
import type { RequestPlan, SubmitPlanOptions } from '../../contract/readers/data.js';
import {
  createFailingDataReader,
  createFakeDataReader,
  createMarkerDataReader,
  createNoopDataReader,
} from '../data.js';
import type { RecipeCall } from '../data.js';

const plan: RequestPlan = {
  steps: [
    { name: 'one', request: { method: 'GET', path: '/one' } },
    { name: 'two', request: { method: 'GET', path: '/two' } },
  ],
};

const confirmAlways: SubmitPlanOptions['confirm'] = () => true;

describe('假的 DataReader 共用一个基础', () => {
  it('createNoopDataReader 的读 / 写失败信封与确认首步行为', async () => {
    const reader = createNoopDataReader();
    const read = await reader.read({ kind: 'http', url: 'https://example.com/x' });
    expect(read).toEqual({ ok: false, error: { code: 'invalid-request', message: '测试没有注入 DataReader' } });
    expect(await reader.submit({ request: { method: 'POST', path: '/x' } })).toEqual(read);

    const many = await reader.requestMany({ request: { method: 'GET', path: '/x' } }, { a: {}, b: {} });
    expect(many['a']).toEqual(read);
    expect(many['b']).toEqual(read);

    expect((await reader.plan(plan))['one']).toMatchObject({ ok: false, error: { code: 'invalid-request' } });

    const confirmed: string[] = [];
    const written = await reader.submitPlan(plan, {
      idempotencyKey: 'k',
      confirm: (step) => {
        confirmed.push(step.name);
        return true;
      },
    });
    expect(confirmed).toEqual(['one']);
    expect(Object.keys(written).sort()).toEqual(['one', 'two']);
    expect(written['two']).toMatchObject({ ok: false });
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
    const many = await reader.requestMany({ request: { method: 'GET', path: '/x' } }, { a: {} });
    expect(many['a']).toEqual(planned['one']);
  });

  it('createMarkerDataReader 回同一标记，提交计划逐步骤确认', async () => {
    const marker = { adapterSet: 'fake' };
    const reader = createMarkerDataReader(marker);

    expect(await reader.request({ request: { method: 'GET', path: '/x' } })).toEqual({ ok: true, data: marker });
    expect(await reader.plan(plan)).toEqual({});
    const confirmed: string[] = [];
    const written = await reader.submitPlan(plan, {
      idempotencyKey: 'k',
      confirm: (step) => {
        confirmed.push(step.name);
        return step.name !== 'two';
      },
    });
    expect(confirmed).toEqual(['one', 'two']);
    expect(written['one']).toEqual({ ok: true, data: marker });
    expect(written['two']).toMatchObject({ ok: false, error: { code: 'skipped' } });
  });

  it('createFakeDataReader 记住请求与配方调用并回调用方给的值', async () => {
    const reader = createFakeDataReader({ ok: true, data: 7 }, (call: RecipeCall) => ({ ok: true, data: call.kind }));
    expect(await reader.read({ kind: 'http', url: 'https://example.com/x' })).toEqual({ ok: true, data: 7 });
    expect(await reader.request({ request: { method: 'GET', path: '/x' } })).toEqual({ ok: true, data: 'request' });
    expect(await reader.submit({ request: { method: 'POST', path: '/x' } })).toEqual({ ok: true, data: 'submit' });
    expect(reader.requests).toHaveLength(1);
    expect(reader.calls.map((call) => call.kind)).toEqual(['request', 'submit']);
    const many = await reader.requestMany({ request: { method: 'GET', path: '/x' } }, { a: {}, b: {} });
    expect(many['a']).toEqual({ ok: true, data: 'many' });
    expect(many['b']).toEqual({ ok: true, data: 'many' });
    expect((await reader.plan(plan))['one']).toEqual({ ok: true, data: null });
    expect((await reader.submitPlan(plan, { idempotencyKey: 'k', confirm: confirmAlways }))['one']).toEqual({
      ok: true,
      data: null,
    });
  });
});
