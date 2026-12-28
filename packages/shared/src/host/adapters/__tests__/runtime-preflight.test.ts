import { describe, expect, it } from 'vitest';
import { createRuntimePreflight } from '../runtime-preflight.js';

describe('运行时预检兜底', () => {
  it('没有 check → 直接 ready，不需要跑任何步骤', async () => {
    const preflight = createRuntimePreflight();
    expect(preflight.snapshot()).toMatchObject({ phase: 'ready', steps: [] });
    await preflight.run({ hard: true });
    expect(preflight.snapshot()).toMatchObject({ phase: 'ready', steps: [] });
  });

  it('有 check → 先 checking，跑完变 ready 并带 runtime 步骤', async () => {
    let calls = 0;
    const preflight = createRuntimePreflight({
      label: 'Demo',
      check: async () => {
        calls += 1;
        return { ok: true, detail: '已连接' };
      },
    });
    expect(preflight.snapshot()).toMatchObject({
      phase: 'checking',
      steps: [{ id: 'runtime', label: 'Demo', status: 'pending' }],
    });
    await preflight.run();
    expect(calls).toBe(1);
    expect(preflight.snapshot()).toMatchObject({
      phase: 'ready',
      steps: [{ id: 'runtime', label: 'Demo', status: 'ok', detail: '已连接' }],
    });
    await preflight.run();
    expect(calls).toBe(1);
    await preflight.run({ hard: true });
    expect(calls).toBe(2);
  });

  it('check 失败 / 抛错 → failed + retry，重试能再跑', async () => {
    let fail = true;
    const preflight = createRuntimePreflight({
      check: async () => (fail ? Promise.reject(new Error('连不上')) : Promise.resolve({ ok: true, detail: '好了' })),
    });
    await preflight.run();
    expect(preflight.snapshot()).toMatchObject({
      phase: 'failed',
      guidance: 'retry',
      steps: [{ id: 'runtime', status: 'failed', detail: '连不上' }],
    });
    fail = false;
    await preflight.run({ only: 'runtime' });
    expect(preflight.snapshot()).toMatchObject({ phase: 'ready', steps: [{ id: 'runtime', status: 'ok' }] });
  });

  it('只跑别的步骤 / 并发调用都不会多跑 check', async () => {
    let calls = 0;
    let finish: ((value: { ok: boolean; detail: string }) => void) | undefined;
    const preflight = createRuntimePreflight({
      check: () => {
        calls += 1;
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    });
    await preflight.run({ only: 'cli' });
    expect(calls).toBe(0);
    const first = preflight.run();
    const second = preflight.run();
    finish?.({ ok: true, detail: 'done' });
    await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(preflight.snapshot()).toMatchObject({ phase: 'ready' });
  });

  it('check 抛错时把错误交给 log，不只在快照里留一份', async () => {
    const logs: string[] = [];
    const preflight = createRuntimePreflight({
      check: async () => {
        throw new Error('炸了');
      },
      log: (message) => logs.push(message),
    });
    await preflight.run();
    expect(logs).toEqual(['运行时检查抛错：炸了']);
    expect(preflight.snapshot()).toMatchObject({ phase: 'failed', error: '炸了' });
  });
});
