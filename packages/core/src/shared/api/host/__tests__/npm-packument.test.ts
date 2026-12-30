import { describe, expect, it } from 'vitest';
import { createNpmPackumentReader, npmPackumentUrlOf } from '../market/npm-packument';

function responseOf(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('createNpmPackumentReader：npm 文档一份读本一份缓存', () => {
  it('规范化仓库地址与作用域包名；TTL 内同一份文档只取一次', async () => {
    const urls: string[] = [];
    let clock = 1000;
    const reader = createNpmPackumentReader({
      now: () => clock,
      ttlMs: 10_000,
      fetchImpl: async (url) => {
        urls.push(url);
        return responseOf({ versions: { '0.1.0': { readme: '# 说明' } } });
      },
    });
    const first = await reader.read('https://npm.demo.test/', '@demo/probe');
    const second = await reader.read('https://npm.demo.test', '@demo/probe');
    expect(first).toEqual({ ok: true, document: { versions: { '0.1.0': { readme: '# 说明' } } } });
    expect(second).toEqual(first);
    expect(urls).toEqual(['https://npm.demo.test/@demo%2fprobe']);
    clock += 10_001;
    await reader.read('https://npm.demo.test', '@demo/probe');
    expect(urls).toHaveLength(2);
    expect(npmPackumentUrlOf('https://npm.demo.test//', 'probe')).toBe('https://npm.demo.test/probe');
  });

  it('HTTP 非 2xx 归为 http-status，且不记进缓存', async () => {
    let calls = 0;
    const reader = createNpmPackumentReader({
      fetchImpl: async () => {
        calls += 1;
        return responseOf({}, 404);
      },
    });
    const first = await reader.read('https://npm.demo.test', 'probe');
    expect(first).toEqual({ ok: false, problem: { kind: 'http-status', detail: 'HTTP 404' } });
    await reader.read('https://npm.demo.test', 'probe');
    expect(calls).toBe(2);
  });

  it('读到的不是对象归为 format', async () => {
    const reader = createNpmPackumentReader({ fetchImpl: async () => responseOf(null) });
    const outcome = await reader.read('https://npm.demo.test', 'probe');
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.problem.kind).toBe('format');
  });

  it('超时与网络故障各归各的类，并告警', async () => {
    const warnings: string[] = [];
    const timedOut = createNpmPackumentReader({
      timeoutMs: 1500,
      logger: { warn: (message) => warnings.push(message) },
      fetchImpl: async () => {
        const error = new Error('timed out');
        error.name = 'TimeoutError';
        throw error;
      },
    });
    const timeout = await timedOut.read('https://npm.demo.test', 'probe');
    expect(timeout.ok).toBe(false);
    if (timeout.ok) return;
    expect(timeout.problem.kind).toBe('timeout');
    expect(timeout.problem.detail).toContain('2 秒');
    expect(warnings).toHaveLength(1);

    const offline = createNpmPackumentReader({ fetchImpl: async () => Promise.reject(new Error('socket hang up')) });
    const down = await offline.read('https://npm.demo.test', 'probe');
    expect(down.ok).toBe(false);
    if (down.ok) return;
    expect(down.problem).toEqual({ kind: 'http-network', detail: 'socket hang up' });
  });
});