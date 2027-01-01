import { describe, expect, it, vi } from 'vitest';
import { createManualTimers } from '@dsh-workbench/shared/testing';

const hooks = vi.hoisted(() => ({
  cursor: 0,
  deps: [] as (readonly unknown[] | undefined)[],
  pending: [] as Array<{ at: number; effect: () => void | (() => void) }>,
}));

vi.mock('react', () => ({
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const at = hooks.cursor;
    hooks.cursor += 1;
    const previous = hooks.deps[at];
    const changed =
      previous === undefined ||
      deps === undefined ||
      deps.length !== previous.length ||
      deps.some((dep, index) => !Object.is(dep, previous[index]));
    hooks.deps[at] = deps;
    if (changed) hooks.pending.push({ at, effect });
  },
  useRef: (initial: unknown) => ({ current: initial }),
  useState: (initial: unknown) => [
    typeof initial === 'function' ? (initial as () => unknown)() : initial,
    () => undefined,
  ],
}));

import { SELF_UPDATE_BUSY_POLL_MS, useSelfUpdateBusyRefresh } from '../market-state/market-settle-hold';

function mount(run: () => void): () => void {
  hooks.cursor = 0;
  hooks.deps = [];
  hooks.pending = [];
  const cleanups = new Map<number, (() => void) | void>();
  run();
  for (const { at, effect } of hooks.pending) cleanups.set(at, effect());
  return () => {
    for (const cleanup of cleanups.values()) cleanup?.();
  };
}

describe('self 更新忙碌刷新计时器', () => {
  it('★ 推进一个轮询周期触发 onChanged，卸载后定时器清掉', () => {
    const timers = createManualTimers();
    const onChanged = vi.fn();
    const unmount = mount(() => useSelfUpdateBusyRefresh(true, onChanged, timers));
    expect(timers.pending()).toBe(1);
    timers.advance(SELF_UPDATE_BUSY_POLL_MS - 1);
    expect(onChanged).not.toHaveBeenCalled();
    timers.advance(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
    timers.advance(SELF_UPDATE_BUSY_POLL_MS);
    expect(onChanged).toHaveBeenCalledTimes(2);
    unmount();
    expect(timers.pending()).toBe(0);
    timers.advance(SELF_UPDATE_BUSY_POLL_MS * 2);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('不忙时不排定时器', () => {
    const timers = createManualTimers();
    const onChanged = vi.fn();
    const unmount = mount(() => useSelfUpdateBusyRefresh(false, onChanged, timers));
    expect(timers.pending()).toBe(0);
    timers.advance(SELF_UPDATE_BUSY_POLL_MS * 2);
    expect(onChanged).not.toHaveBeenCalled();
    unmount();
  });
});
