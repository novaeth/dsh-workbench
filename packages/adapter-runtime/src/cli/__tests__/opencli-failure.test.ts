import { describe, expect, it } from 'vitest';
import { opencliFailureOf } from '../opencli-failure.js';

describe('opencliFailureOf', () => {
  it('aborted 先于其它结论', () => {
    const verdict = opencliFailureOf({ exitCode: null, stdout: '', stderr: 'boom', aborted: true, timedOut: true });
    expect(verdict).toEqual({ kind: 'aborted', detail: '' });
  });

  it('timedOut → timeout，保留调用点给的 detail', () => {
    const verdict = opencliFailureOf({ exitCode: null, stdout: '', stderr: '', detail: '没在 5 秒内返回', timedOut: true });
    expect(verdict).toEqual({ kind: 'timeout', detail: '没在 5 秒内返回' });
  });

  it('exit 69 → browser-not-ready，带统一文案与原始输出尾巴', () => {
    const verdict = opencliFailureOf({
      exitCode: 69,
      stdout: '',
      stderr: 'Browser Bridge extension not connected',
    });
    expect(verdict).toMatchObject({
      kind: 'browser-not-ready',
      message: '浏览器还没连上',
      hint: '确认浏览器已打开、扩展已启用，然后重试',
      detail: 'Browser Bridge extension not connected',
    });
  });

  it('信封里的阻塞码 → blocked（带 code / message / hint / helpUrl）', () => {
    const envelope = JSON.stringify({
      ok: false,
      error: { code: 'EACCES', message: '没权限', help: '看 https://example.test/eacces' },
    });
    const verdict = opencliFailureOf({ exitCode: 1, stdout: '', stderr: envelope });
    expect(verdict).toMatchObject({
      kind: 'blocked',
      blocker: 'permission-denied',
      source: 'envelope',
      code: 'EACCES',
      message: '没权限',
      hint: '看 https://example.test/eacces',
      helpUrl: 'https://example.test/eacces',
    });
  });

  it('信封里的普通错误码 → command-failed', () => {
    const stderr = ['error:', '  code: BROWSER_CONNECT', '  message: 连不上浏览器', '  help: start Chrome first', ''].join('\n');
    const verdict = opencliFailureOf({ exitCode: 3, stdout: '', stderr });
    expect(verdict).toMatchObject({
      kind: 'command-failed',
      code: 'BROWSER_CONNECT',
      message: '连不上浏览器',
      hint: 'start Chrome first',
    });
  });

  it('没有信封但 stderr 是权限字串 → blocked（source=stderr）', () => {
    const verdict = opencliFailureOf({ exitCode: 1, stdout: '', stderr: 'PERMISSION_DENIED: nope' });
    expect(verdict).toMatchObject({
      kind: 'blocked',
      blocker: 'permission-denied',
      source: 'stderr',
      code: 'permission-denied',
      detail: 'PERMISSION_DENIED: nope',
    });
  });

  it('没有信封也不是权限 → unclassified，带统一提示与退出码', () => {
    const verdict = opencliFailureOf({ exitCode: 2, stdout: '', stderr: 'error: 请先登录后再执行\nsomething broke' });
    expect(verdict).toMatchObject({ kind: 'unclassified', exitCode: 2 });
    if (verdict.kind === 'unclassified') {
      expect(verdict.detail).toContain('something broke');
      expect(verdict.hint).toContain('更新插件');
    }
  });
});
