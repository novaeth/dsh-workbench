import { describe, expect, it, vi } from 'vitest';
import type { Seam, SeamRequest } from '@dsh-workbench/shared/host-internal/seam';
import { browserSessionOf } from '../browser-command.js';

interface OutcomeStep {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
  readonly aborted?: boolean;
  readonly throws?: boolean;
}

type Plan = readonly OutcomeStep[] | ((request: SeamRequest, index: number) => OutcomeStep);

function fakeSeam(plan: Plan) {
  const calls: SeamRequest[] = [];
  let index = 0;
  const seam: Seam = {
    async run(request) {
      calls.push(request);
      const step = typeof plan === 'function' ? plan(request, index) : (plan[Math.min(index, plan.length - 1)] ?? {});
      index += 1;
      if (step.throws === true) throw new Error('spawn opencli ENOENT');
      return {
        exitCode: step.exitCode === undefined ? 0 : step.exitCode,
        timedOut: step.timedOut ?? false,
        aborted: step.aborted ?? false,
        stdout: step.stdout ?? '',
        stderr: step.stderr ?? '',
        truncated: false,
        stalled: false,
      };
    },
    spawn() {
      throw new Error('unused');
    },
    open() {
      throw new Error('unused');
    },
    facts: () => [],
  };
  return { seam, calls };
}

interface SessionOverrides {
  readonly platform?: NodeJS.Platform;
  readonly dialect?: 'flag' | 'positional';
  readonly signal?: AbortSignal;
}

function sessionOf(plan: Plan, overrides: SessionOverrides = {}) {
  const fake = fakeSeam(plan);
  const session = browserSessionOf({
    seam: fake.seam,
    command: '/usr/bin/opencli',
    session: 'workbench-read',
    dialect: 'flag',
    ...overrides,
  });
  return { ...fake, session };
}

const FAST_EVAL = { timeoutMs: 50, retryMs: 1, retry: true } as const;
const FAST_FIND = { limit: 50, textMax: 200, timeoutMs: 50 } as const;
const FAST_OPEN = { timeoutMs: 50 } as const;
const URL = 'https://example.test/wallet';

describe('browserSessionOf · evalScript', () => {
  it('成功：后台命令行带会话与窗口，env 带窗口与连接超时，回值', async () => {
    const { session, calls } = sessionOf([{ stdout: JSON.stringify({ ok: true, n: 2 }) }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toEqual({ ok: true, value: { ok: true, n: 2 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toContain("'/usr/bin/opencli' 'browser' '--session' 'workbench-read' 'eval'");
    expect(calls[0]?.command).toContain("'--window' 'background'");
    expect(calls[0]?.env).toMatchObject({ OPENCLI_WINDOW: 'background', OPENCLI_BROWSER_CONNECT_TIMEOUT: '10' });
    expect(calls[0]?.timeoutMs).toBe(50);
  });

  it('位置方言：会话走位置参数，不发 --session', async () => {
    const { session, calls } = sessionOf([{ stdout: JSON.stringify({ ok: true }) }], { dialect: 'positional' });
    await session.evalScript('return 1', FAST_EVAL);

    expect(calls[0]?.command).toContain("'browser' 'workbench-read' 'eval'");
    expect(calls[0]?.command).not.toContain('--session');
  });

  it('win32：脚本包成 base64 表达式，命令行里不再出现双引号', async () => {
    const { session, calls } = sessionOf([{ stdout: JSON.stringify({ ok: true }) }], { platform: 'win32' });
    await session.evalScript('return "读一读"', FAST_EVAL);

    const line = calls[0]?.command ?? '';
    expect(line).not.toContain('"');
    expect(line).toContain('eval(new TextDecoder().decode(Uint8Array.from(atob(');
  });

  it('刚重启时第一次失败：等一等再跑一次就成功', async () => {
    const { session, calls } = sessionOf([{ exitCode: 1, stderr: 'daemon not ready' }, { stdout: JSON.stringify({ ok: true }) }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toEqual({ ok: true, value: { ok: true } });
    expect(calls).toHaveLength(2);
  });

  it('重试被关掉时只跑一次', async () => {
    const { session, calls } = sessionOf([{ exitCode: 1, stderr: 'boom' }]);
    const out = await session.evalScript('return 1', { ...FAST_EVAL, retry: false });

    expect(out).toMatchObject({ ok: false, code: 'cli-exec-failed' });
    expect(calls).toHaveLength(1);
  });

  it('一直失败 → cli-exec-failed，带原始输出尾巴与提示', async () => {
    const { session, calls } = sessionOf([{ exitCode: 1, stderr: 'boom\nline2' }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      message: '读不了（命令失败）',
      hint: '把下面这段原始输出看一眼再重试',
    });
    if (!out.ok) expect(out.detail).toContain('boom');
    expect(calls).toHaveLength(2);
  });

  it('exit 69 → browser-not-ready，不重试', async () => {
    const { session, calls } = sessionOf([{ exitCode: 69, stderr: 'Browser Bridge extension not connected' }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({
      ok: false,
      code: 'browser-not-ready',
      message: '浏览器还没连上',
      hint: '确认浏览器已打开、扩展已启用，然后重试',
    });
    expect(calls).toHaveLength(1);
  });

  it('stderr 是权限问题 → permission-denied，按浏览器读的文案，不重试', async () => {
    const { session, calls } = sessionOf([{ exitCode: 1, stderr: 'PERMISSION_DENIED: nope' }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({
      ok: false,
      code: 'permission-denied',
      message: '没有权限在这台机器上读',
      hint: '换一个有权限的账号，或让用户开权限',
    });
    expect(calls).toHaveLength(1);
  });

  it('超时 → cli-timeout，不重试', async () => {
    const { session, calls } = sessionOf([{ timedOut: true }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({ ok: false, code: 'cli-timeout', hint: '稍后重试' });
    if (!out.ok) expect(out.detail).toContain('秒内返回');
    expect(calls).toHaveLength(1);
  });

  it('输出不是 JSON → cli-exec-failed 且说清格式不对', async () => {
    const { session, calls } = sessionOf([{ stdout: 'not json at all' }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({ ok: false, code: 'cli-exec-failed', message: '读到的格式不对' });
    expect(calls).toHaveLength(2);
  });

  it('命令起不来（执行抛错）→ cli-exec-failed，带照做的话', async () => {
    const { session } = sessionOf([{ throws: true }]);
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      message: '无法读取：后台服务未启动',
      hint: '确认后台服务能运行，再重试',
    });
    if (!out.ok) expect(out.detail).toContain('ENOENT');
  });

  it('signal 一开始就停了 → aborted，一条命令都不发', async () => {
    const controller = new AbortController();
    controller.abort();
    const { session, calls } = sessionOf([{ stdout: JSON.stringify({ ok: true }) }], { signal: controller.signal });
    const out = await session.evalScript('return 1', FAST_EVAL);

    expect(out).toMatchObject({ ok: false, code: 'aborted', pageCode: 'aborted', message: '已停止' });
    expect(calls).toHaveLength(0);
  });

  it('第一拍失败后 signal 被停：返回 aborted，不再重试', async () => {
    const controller = new AbortController();
    const { session, calls } = sessionOf((_, index) => {
      if (index === 0) {
        controller.abort();
        return { exitCode: 1, stderr: 'boom' };
      }
      return { stdout: JSON.stringify({ ok: true }) };
    }, { signal: controller.signal });
    const out = await session.evalScript('return 1', { ...FAST_EVAL, retryMs: 1 });

    expect(out).toMatchObject({ ok: false, code: 'aborted', pageCode: 'aborted' });
    expect(calls).toHaveLength(1);
  });
});

describe('browserSessionOf · find', () => {
  it('成功：命令行带 --css/--limit/--text-max/--window，回解析值', async () => {
    const value = { entries: [{ text: 'a', tag: 'tr', nth: 0 }] };
    const { session, calls } = sessionOf([{ stdout: JSON.stringify(value) }], { session: 'wallet' });
    const out = await session.find('table tr', FAST_FIND);

    expect(out).toEqual({ ok: true, value });
    expect(calls[0]?.command).toContain("'/usr/bin/opencli' 'browser' '--session' 'wallet' 'find' '--css' 'table tr' '--limit' '50' '--text-max' '200' '--window' 'background'");
    expect(calls[0]?.env).toMatchObject({ OPENCLI_WINDOW: 'background', OPENCLI_BROWSER_CONNECT_TIMEOUT: '10' });
  });

  it('cli-exec-failed 自动重试一次', async () => {
    const { session, calls } = sessionOf((_, index) => {
      if (index === 0) return { exitCode: 1, stderr: 'boom' };
      return { stdout: JSON.stringify({ entries: [] }) };
    });
    const out = await session.find('table tr', FAST_FIND);

    expect(out).toEqual({ ok: true, value: { entries: [] } });
    expect(calls).toHaveLength(2);
  });

  it('输出不是 JSON → 失败，不是 ok 空结果', async () => {
    const { session, calls } = sessionOf([{ stdout: 'not json' }]);
    const out = await session.find('table tr', FAST_FIND);

    expect(out).toMatchObject({ ok: false, code: 'cli-exec-failed', message: '读到的格式不对' });
    expect(calls).toHaveLength(2);
  });

  it('exit 69 / 权限 / 超时 / 抛错 各自归类且不重试', async () => {
    const old = sessionOf([{ exitCode: 69, stderr: 'Browser Bridge extension not connected' }]);
    expect(await old.session.find('table tr', FAST_FIND)).toMatchObject({ ok: false, code: 'browser-not-ready' });
    expect(old.calls).toHaveLength(1);

    const denied = sessionOf([{ exitCode: 1, stderr: 'PERMISSION_DENIED: nope' }]);
    expect(await denied.session.find('table tr', FAST_FIND)).toMatchObject({
      ok: false,
      code: 'permission-denied',
      hint: '换一个有权限的账号，或让用户开权限',
    });
    expect(denied.calls).toHaveLength(1);

    const timedOut = sessionOf([{ timedOut: true }]);
    expect(await timedOut.session.find('table tr', FAST_FIND)).toMatchObject({ ok: false, code: 'cli-timeout' });
    expect(timedOut.calls).toHaveLength(1);

    const thrown = sessionOf([{ throws: true }]);
    expect(await thrown.session.find('table tr', FAST_FIND)).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      hint: '确认后台服务能运行，再重试',
    });
    expect(thrown.calls).toHaveLength(2);
  });

  it('signal 停了 → aborted，不再发命令', async () => {
    const controller = new AbortController();
    controller.abort();
    const { session, calls } = sessionOf([{ stdout: JSON.stringify({ entries: [] }) }], { signal: controller.signal });
    expect(await session.find('table tr', FAST_FIND)).toMatchObject({ ok: false, code: 'aborted', message: '已停止' });
    expect(calls).toHaveLength(0);
  });
});

describe('browserSessionOf · openPage', () => {
  it('成功回 undefined；命令行走 open 且后台静默', async () => {
    const { session, calls } = sessionOf([{ stdout: 'opened' }]);
    expect(await session.openPage(URL, FAST_OPEN)).toBeUndefined();
    expect(calls[0]?.command).toContain("'browser' '--session' 'workbench-read' 'open' 'https://example.test/wallet' '--window' 'background'");
    expect(calls[0]?.timeoutMs).toBe(50);
  });

  it('超时 → cli-timeout，用浏览器读的提示与 helpUrl，不重试', async () => {
    const { session, calls } = sessionOf([{ timedOut: true }]);
    const out = await session.openPage(URL, FAST_OPEN);

    expect(out).toMatchObject({
      ok: false,
      code: 'cli-timeout',
      message: '打不开那个页面',
      hint: '在浏览器里手动打开一次，然后重试',
      helpUrl: URL,
    });
    if (out !== undefined) expect(out.detail).toContain('秒内返回');
    expect(calls).toHaveLength(1);
  });

  it('exit 69 → browser-not-ready，不说成打不开页面，也不重试', async () => {
    const { session, calls } = sessionOf([{ exitCode: 69, stderr: 'Browser Bridge extension not connected' }]);
    const out = await session.openPage(URL, FAST_OPEN);

    expect(out).toMatchObject({
      ok: false,
      code: 'browser-not-ready',
      message: '浏览器还没连上',
      hint: '确认浏览器已打开、扩展已启用，然后重试',
    });
    expect(calls).toHaveLength(1);
  });

  it('普通失败 → cli-exec-failed，带 helpUrl 与原始尾巴', async () => {
    const { session } = sessionOf([{ exitCode: 1, stdout: JSON.stringify({ error: { message: 'browser session is not bound' } }) }]);
    const out = await session.openPage(URL, FAST_OPEN);

    expect(out).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      message: '打不开那个页面',
      hint: '在浏览器里手动打开一次，然后重试',
      helpUrl: URL,
    });
    if (out !== undefined) expect(out.detail).toContain('not bound');
  });

  it('命令起不来（抛错）→ cli-exec-failed，说清后台服务', async () => {
    const { session } = sessionOf([{ throws: true }]);
    const out = await session.openPage(URL, FAST_OPEN);

    expect(out).toMatchObject({
      ok: false,
      code: 'cli-exec-failed',
      message: '打不开那个页面',
      hint: '确认后台服务能运行，再重试',
      helpUrl: URL,
    });
    if (out !== undefined) expect(out.detail).toContain('ENOENT');
  });

  it('被停 → aborted + pageCode，不再折腾', async () => {
    const { session, calls } = sessionOf([{ aborted: true }]);
    const out = await session.openPage(URL, FAST_OPEN);

    expect(out).toMatchObject({ ok: false, code: 'aborted', pageCode: 'aborted', message: '已停止' });
    expect(calls).toHaveLength(1);
  });
});

describe('browserSessionOf · currentUrl', () => {
  it('成功回解析后的 URL，走 get url 且后台静默、8 秒超时', async () => {
    const { session, calls } = sessionOf([{ stdout: 'https://a.test/x\n' }]);
    expect(await session.currentUrl()).toBe('https://a.test/x');
    expect(calls[0]?.command).toContain("'browser' '--session' 'workbench-read' 'get' 'url' '--window' 'background'");
    expect(calls[0]?.timeoutMs).toBe(8000);
  });

  it('失败、超时、抛错、空输出都回空串', async () => {
    expect(await sessionOf([{ exitCode: 1 }]).session.currentUrl()).toBe('');
    expect(await sessionOf([{ timedOut: true }]).session.currentUrl()).toBe('');
    expect(await sessionOf([{ throws: true }]).session.currentUrl()).toBe('');
    expect(await sessionOf([{ stdout: '' }]).session.currentUrl()).toBe('');
  });
});

describe('browserSessionOf · settle', () => {
  it('等满给的时间', async () => {
    vi.useFakeTimers();
    try {
      const { session } = sessionOf([]);
      let done = false;
      const pending = session.settle(900).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(899);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('signal 停了就不等满', async () => {
    const controller = new AbortController();
    const { session } = sessionOf([], { signal: controller.signal });
    const pending = session.settle(60000);
    controller.abort();
    await pending;
  });
});
