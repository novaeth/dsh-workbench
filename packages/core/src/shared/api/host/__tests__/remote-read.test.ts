import { describe, expect, it } from 'vitest';
import { httpRead, timedOutOf, thrownGitProblemOf } from '../market/remote-read';

function responseOf(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  } as unknown as Response;
}

describe('remote-read：HTTP 超时 / 状态 / 网络三分类', () => {
  it('★ TimeoutError 与 AbortError 都归 timeout，文案带上 label 与秒数', async () => {
    expect(timedOutOf(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe(true);
    expect(timedOutOf(new Error('x'))).toBe(false);
    for (const name of ['TimeoutError', 'AbortError']) {
      const read = await httpRead('https://x.test', {
        fetchImpl: async () => Promise.reject(Object.assign(new Error('aborted'), { name })),
        timeoutMs: 1500,
        label: '拉索引',
      });
      expect(read).toEqual({ ok: false, problem: { kind: 'timeout', detail: '拉索引超过 2 秒' } });
    }
  });

  it('非 2xx 归 http-status；网络错误归 http-network', async () => {
    const status = await httpRead('https://x.test', {
      fetchImpl: async () => responseOf('', 503),
      timeoutMs: 1000,
      label: '拉索引',
    });
    expect(status).toEqual({ ok: false, problem: { kind: 'http-status', detail: 'HTTP 503' } });
    const down = await httpRead('https://x.test', {
      fetchImpl: async () => Promise.reject(new Error('socket hang up')),
      timeoutMs: 1000,
      label: '拉索引',
    });
    expect(down).toEqual({ ok: false, problem: { kind: 'http-network', detail: 'socket hang up' } });
  });

  it('text 与 json 两种载荷按需解', async () => {
    const text = await httpRead('https://x.test', {
      fetchImpl: async () => responseOf('{"a":1}'),
      timeoutMs: 1000,
      label: '拉索引',
      payload: 'text',
    });
    expect(text).toEqual({ ok: true, body: '{"a":1}' });
    const json = await httpRead('https://x.test', {
      fetchImpl: async () => responseOf('{"a":1}'),
      timeoutMs: 1000,
      label: '读 npm 文档',
      payload: 'json',
    });
    expect(json).toEqual({ ok: true, body: { a: 1 } });
  });

  it('git 抛错按 ENOENT / no such file / not found 归 git-missing，其余 git-network', () => {
    expect(thrownGitProblemOf(new Error('spawn git ENOENT'))).toEqual({
      kind: 'git-missing',
      detail: 'spawn git ENOENT',
    });
    expect(thrownGitProblemOf(new Error('no such file or directory')).kind).toBe('git-missing');
    expect(thrownGitProblemOf(new Error('connection reset')).kind).toBe('git-network');
  });
});
