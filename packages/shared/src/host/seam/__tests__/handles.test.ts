import { describe, expect, it } from 'vitest';
import type { ProcessChild, ProcessExitEvent } from '../exec.js';
import { hostFactOf } from '../facts.js';
import { childLifecycleOf } from '../handles.js';

function fakeChild() {
  const exitListeners = new Set<(event: ProcessExitEvent) => void>();
  const errorListeners = new Set<(error: Error) => void>();
  const killSignals: Array<string | undefined> = [];
  const killTreeSignals: Array<string | undefined> = [];
  const child: ProcessChild = {
    pid: 42,
    stdin: null,
    stdout: null,
    stderr: null,
    onExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
    onError(listener) {
      errorListeners.add(listener);
      return () => errorListeners.delete(listener);
    },
    unref() {},
    kill(signal) {
      killSignals.push(signal);
    },
    killTree(signal) {
      killTreeSignals.push(signal);
    },
  };
  return {
    child,
    fireExit(event: ProcessExitEvent) {
      for (const listener of [...exitListeners]) listener(event);
    },
    fireError(error: Error) {
      for (const listener of [...errorListeners]) listener(error);
    },
    killSignals,
    killTreeSignals,
  };
}

describe('childLifecycleOf', () => {
  it('`settle` 锁存：第一次退出为准，之后的事件不再派发', async () => {
    const fake = fakeChild();
    const seen: ProcessExitEvent[] = [];
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    lifecycle.onExit((event) => seen.push(event));
    fake.fireExit({ code: 0, signal: null });
    fake.fireExit({ code: 9, signal: 'SIGKILL' });
    await expect(lifecycle.exit()).resolves.toEqual({ code: 0, signal: null });
    expect(seen).toEqual([{ code: 0, signal: null }]);
  });

  it('★ error 没挂 listener 时只 warn 不抛，errorOf 记住它', () => {
    const fake = fakeChild();
    const warned: Error[] = [];
    const lifecycle = childLifecycleOf(fake.child, { warn: (error) => warned.push(error) });
    const boom = new Error('spawn ENOENT');
    expect(() => fake.fireError(boom)).not.toThrow();
    expect(warned).toEqual([boom]);
    expect(lifecycle.errorOf()).toBe(boom);
  });

  it('挂了 listener 时 error 交给 listener，不再 warn', () => {
    const fake = fakeChild();
    const warned: Error[] = [];
    const seen: Error[] = [];
    const lifecycle = childLifecycleOf(fake.child, { warn: (error) => warned.push(error) });
    lifecycle.onError((error) => seen.push(error));
    const boom = new Error('boom');
    fake.fireError(boom);
    expect(warned).toEqual([]);
    expect(seen).toEqual([boom]);
  });

  it('先 error 后 exit：error 先把 settled 定成 null 码', async () => {
    const fake = fakeChild();
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    fake.fireError(new Error('boom'));
    fake.fireExit({ code: 0, signal: null });
    await expect(lifecycle.exit()).resolves.toEqual({ code: null, signal: null });
  });

  it('先 exit 后 error：settled 保持先到的那次', async () => {
    const fake = fakeChild();
    const warned: Error[] = [];
    const lifecycle = childLifecycleOf(fake.child, { warn: (error) => warned.push(error) });
    fake.fireExit({ code: 0, signal: null });
    const boom = new Error('late');
    fake.fireError(boom);
    await expect(lifecycle.exit()).resolves.toEqual({ code: 0, signal: null });
    expect(warned).toEqual([boom]);
    expect(lifecycle.errorOf()).toBe(boom);
  });

  it('settled 后 exit() 直接 resolve，onExit 立即回调并返回空注销', async () => {
    const fake = fakeChild();
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    fake.fireExit({ code: 3, signal: null });
    await expect(lifecycle.exit()).resolves.toEqual({ code: 3, signal: null });
    const seen: ProcessExitEvent[] = [];
    const off = lifecycle.onExit((event) => seen.push(event));
    expect(seen).toEqual([{ code: 3, signal: null }]);
    expect(() => off()).not.toThrow();
  });

  it('settled 前挂的 onExit 可以注销，且 exit() 等得到', async () => {
    const fake = fakeChild();
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    const seen: ProcessExitEvent[] = [];
    const off = lifecycle.onExit((event) => seen.push(event));
    off();
    const waited = lifecycle.exit();
    fake.fireExit({ code: 7, signal: null });
    await expect(waited).resolves.toEqual({ code: 7, signal: null });
    expect(seen).toEqual([]);
  });

  it('onError 注销后走回 warn；失败已锁存时后挂的立即收到', () => {
    const fake = fakeChild();
    const warned: Error[] = [];
    const seen: Error[] = [];
    const lifecycle = childLifecycleOf(fake.child, { warn: (error) => warned.push(error) });
    const off = lifecycle.onError((error) => seen.push(error));
    off();
    const boom = new Error('boom');
    fake.fireError(boom);
    expect(seen).toEqual([]);
    expect(warned).toEqual([boom]);
    const late: Error[] = [];
    const offLate = lifecycle.onError((error) => late.push(error));
    expect(late).toEqual([boom]);
    expect(() => offLate()).not.toThrow();
  });

  it('errorOf 在没有失败时是 undefined', () => {
    const fake = fakeChild();
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    expect(lifecycle.errorOf()).toBeUndefined();
    fake.fireExit({ code: 0, signal: null });
    expect(lifecycle.errorOf()).toBeUndefined();
  });

  it('kill：默认 SIGTERM 走 killTree，显式信号照传', () => {
    const fake = fakeChild();
    const lifecycle = childLifecycleOf(fake.child, { warn: () => {} });
    lifecycle.kill();
    lifecycle.kill('SIGKILL');
    expect(fake.killTreeSignals).toEqual(['SIGTERM', 'SIGKILL']);
    expect(fake.killSignals).toEqual([]);
  });
});

describe('hostFactOf', () => {
  it('spawn / open 的 host fact 字段齐整', () => {
    expect(hostFactOf('spawn', { line: 'node server.js' }, 1700000000000)).toEqual({
      at: 1700000000000,
      verb: 'spawn',
      command: 'node server.js',
      intent: 'host',
      mode: 'host',
      workspaceRoot: '',
      exitCode: null,
      timedOut: false,
      stalled: false,
    });
    expect(hostFactOf('open', { argv: ['node', 'bridge.js', 'a b'] }, 1700000000001).command).toBe(
      "'node' 'bridge.js' 'a b'",
    );
    expect(hostFactOf('open', { argv: ['node', 'bridge.js'] }, 1700000000001).verb).toBe('open');
  });
});