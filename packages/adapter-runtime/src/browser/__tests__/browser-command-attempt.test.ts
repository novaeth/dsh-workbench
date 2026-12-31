import { describe, expect, it } from 'vitest';
import { abortedCommandFailure, commandAttemptOf } from '../browser-command-attempt.js';
import type { BrowserCommandAttemptTexts, ShellOutcome } from '../browser-command-attempt.js';

const TEXTS: BrowserCommandAttemptTexts = {
  start: { message: '起不来', hint: '查后台' },
  timeout: { message: '超时了', hint: '再试' },
  failed: { message: '失败', hint: '看输出' },
  badOutput: { message: '格式不对', hint: '检查读' },
};

function attempt(step: ShellOutcome | Error, parse?: (stdout: string) => unknown) {
  return commandAttemptOf({
    run: async () => {
      if (step instanceof Error) throw step;
      return step;
    },
    ...(parse === undefined ? {} : { parse }),
    texts: TEXTS,
  });
}

describe('commandAttemptOf', () => {
  it('成功且有 parse：把输出解析进 value', async () => {
    const out = await attempt({ kind: 'ok', stdout: '{"a":1}', stderr: '' }, (stdout) => JSON.parse(stdout));
    expect(out).toEqual({ ok: true, value: { a: 1 } });
  });

  it('parse 缺省：成功但值为 undefined', async () => {
    const out = await attempt({ kind: 'ok', stdout: 'anything', stderr: '' });
    expect(out).toEqual({ ok: true, value: undefined });
  });

  it('timeout：带 detail / stdout / stderr', async () => {
    const out = await attempt({ kind: 'timeout', detail: 'd', stdout: 'o', stderr: 'e' });
    expect(out).toEqual({
      ok: false,
      code: 'cli-timeout',
      message: '超时了',
      hint: '再试',
      detail: 'd',
      stdout: 'o',
      stderr: 'e',
    });
  });

  it('failed 普通失败：用 failed 文案与退出码', async () => {
    const out = await attempt({ kind: 'failed', detail: 'd', stdout: 'o', stderr: 'boom', exitCode: 1 });
    expect(out).toEqual({
      ok: false,
      code: 'cli-exec-failed',
      message: '失败',
      hint: '看输出',
      detail: 'd',
      stdout: 'o',
      stderr: 'boom',
      exitCode: 1,
    });
  });

  it('failed exit 69：browser-not-ready，优先于权限文案', async () => {
    const out = await attempt(
      { kind: 'failed', detail: 'd', stdout: 'o', stderr: 'PERMISSION_DENIED: nope', exitCode: 69 },
    );
    expect(out).toMatchObject({
      ok: false,
      code: 'browser-not-ready',
      message: '浏览器还没连上',
      hint: '确认浏览器已打开、扩展已启用，然后重试',
      exitCode: 69,
    });
  });

  it('failed 权限页：只用调用点给的 permissionDenied 文案', async () => {
    const out = await commandAttemptOf({
      run: async () => ({
        kind: 'failed',
        detail: 'd',
        stdout: 'o',
        stderr: 'PERMISSION_DENIED: nope',
        exitCode: 1,
      }),
      texts: { ...TEXTS, permissionDenied: { message: '无权限', hint: '换号' } },
    });
    expect(out).toMatchObject({ ok: false, code: 'permission-denied', message: '无权限', hint: '换号' });
  });

  it('没有 permissionDenied 文案时不判权限', async () => {
    const out = await attempt(
      { kind: 'failed', detail: 'd', stdout: 'o', stderr: 'PERMISSION_DENIED: nope', exitCode: 1 },
    );
    expect(out).toMatchObject({ ok: false, code: 'cli-exec-failed', message: '失败' });
  });

  it('★ stderr 是结构化信封 → 按信封归类（AUTH_REQUIRED 不再折成普通命令失败）', async () => {
    const envelope = JSON.stringify({
      ok: false,
      error: { code: 'AUTH_REQUIRED', message: '需要重新登录', help: '先登录 https://example.test/login' },
    });
    const out = await attempt(
      { kind: 'failed', detail: 'd', stdout: 'o', stderr: envelope, exitCode: 1 },
      undefined,
    );
    expect(out).toMatchObject({
      ok: false,
      code: 'auth-required',
      message: '需要重新登录',
      hint: '先登录 https://example.test/login',
      helpUrl: 'https://example.test/login',
    });
  });

  it('parse 回 undefined：坏输出失败', async () => {
    const out = await attempt(
      { kind: 'ok', stdout: 'line1\nline2\nline3\nline4\nline5', stderr: 'e' },
      () => undefined,
    );
    expect(out).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      message: '格式不对',
      hint: '检查读',
      exitCode: 0,
      stderr: 'e',
    });
    if (!out.ok) expect(out.detail).toContain('line5');
  });

  it('run 抛错：启动失败，detail 取错误信息，exitCode 为 null', async () => {
    const out = await attempt(new Error('spawn opencli ENOENT'));
    expect(out).toEqual({
      ok: false,
      code: 'cli-exec-failed',
      message: '起不来',
      hint: '查后台',
      detail: 'spawn opencli ENOENT',
      exitCode: null,
    });
  });

  it('aborted：统一的停止形状', async () => {
    const out = await attempt({ kind: 'aborted', stdout: '', stderr: '' });
    expect(out).toEqual(abortedCommandFailure());
    expect(out).toMatchObject({ ok: false, code: 'aborted', pageCode: 'aborted', message: '已停止' });
  });

  it('helpUrl 只带到 start / timeout / failed，不带到坏输出与 exit 69', async () => {
    const texts = { ...TEXTS, helpUrl: 'https://example.test/a' };
    const started = await commandAttemptOf({
      run: async () => { throw new Error('x'); },
      texts,
    });
    expect(started).toMatchObject({ helpUrl: 'https://example.test/a' });
    const timed = await commandAttemptOf({
      run: async () => ({ kind: 'timeout', detail: 'd', stdout: '', stderr: '' }),
      texts,
    });
    expect(timed).toMatchObject({ helpUrl: 'https://example.test/a' });
    const denied = await commandAttemptOf({
      run: async () => ({ kind: 'failed', detail: 'd', stdout: '', stderr: 'x', exitCode: 69 }),
      texts,
    });
    expect(denied).not.toHaveProperty('helpUrl');
    const bad = await commandAttemptOf({
      run: async () => ({ kind: 'ok', stdout: 'nope', stderr: '' }),
      parse: () => undefined,
      texts,
    });
    expect(bad).not.toHaveProperty('helpUrl');
  });
});