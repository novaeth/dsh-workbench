/* eslint-disable react-hooks/rules-of-hooks */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cells = vi.hoisted(() => ({
  values: [] as unknown[],
  deps: [] as (readonly unknown[] | undefined)[],
  pending: [] as (() => void)[],
  cursor: 0,
}));

vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const at = cells.cursor;
    cells.cursor += 1;
    if (!(at in cells.values)) {
      cells.values[at] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const set = (next: unknown): void => {
      cells.values[at] =
        typeof next === 'function' ? (next as (previous: unknown) => unknown)(cells.values[at]) : next;
    };
    return [cells.values[at], set];
  },
  useCallback: (fn: unknown) => {
    cells.cursor += 1;
    return fn;
  },
  useEffect: (effect: () => void, deps?: readonly unknown[]) => {
    const at = cells.cursor;
    cells.cursor += 1;
    const previous = cells.deps[at];
    const changed =
      previous === undefined ||
      deps === undefined ||
      deps.length !== previous.length ||
      deps.some((dep, index) => !Object.is(dep, previous[index]));
    cells.deps[at] = deps;
    if (changed) cells.pending.push(effect);
  },
}));

import {
  longTaskStopAriaLabel,
  useLongTaskStopControl,
  type LongTaskStopControl,
} from '../long-task/long-task-stop-arm.js';
import { createManualTimers, type ManualTimers } from '../../../testing/timers.js';

let timers: ManualTimers;

function render(busy: boolean, onStop: () => void): LongTaskStopControl {
  cells.cursor = 0;
  cells.pending = [];
  const value = useLongTaskStopControl({ busy, onStop, timers });
  const pending = cells.pending;
  cells.pending = [];
  for (const effect of pending) effect();
  return value;
}

beforeEach(() => {
  cells.values = [];
  cells.deps = [];
  cells.pending = [];
  cells.cursor = 0;
  timers = createManualTimers();
});

describe('两按停止控制', () => {
  it('★ 第一下上膛、三秒后自己落膛：不发停止请求', () => {
    const onStop = vi.fn();
    let control = render(false, onStop);
    expect(control.stage).toBe('idle');
    expect(control.bind.disabled).toBe(false);
    expect(control.bind['data-stop-state']).toBe('idle');

    control.bind.onClick();
    control = render(false, onStop);
    expect(control.armed).toBe(true);
    expect(control.stage).toBe('armed');
    expect(control.bind['data-stop-state']).toBe('armed');
    expect(onStop).not.toHaveBeenCalled();

    timers.advance(3000);
    control = render(false, onStop);
    expect(control.armed).toBe(false);
    expect(control.stage).toBe('idle');
    expect(onStop).not.toHaveBeenCalled();
  });

  it('★ 失焦即落膛', () => {
    const onStop = vi.fn();
    let control = render(false, onStop);
    control.bind.onClick();
    control = render(false, onStop);
    expect(control.stage).toBe('armed');

    control.bind.onBlur();
    control = render(false, onStop);
    expect(control.armed).toBe(false);
    expect(control.stage).toBe('idle');
    expect(onStop).not.toHaveBeenCalled();
  });

  it('★ 上膛后再按一下才发停止请求，并发完就落膛', () => {
    const onStop = vi.fn();
    let control = render(false, onStop);
    control.bind.onClick();
    control = render(false, onStop);
    control.bind.onClick();
    control = render(false, onStop);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(control.armed).toBe(false);
    expect(control.stage).toBe('idle');
  });

  it('★ 请求在飞时进 busy 档：禁用、按键无效', () => {
    const onStop = vi.fn();
    let control = render(true, onStop);
    expect(control.stage).toBe('busy');
    expect(control.bind.disabled).toBe(true);
    expect(control.bind['data-stop-state']).toBe('busy');
    control.bind.onClick();
    control = render(true, onStop);
    expect(control.armed).toBe(false);
    expect(onStop).not.toHaveBeenCalled();
  });

  it('上膛后进入 busy 档时仍算在飞：按键无效', () => {
    const onStop = vi.fn();
    let control = render(false, onStop);
    control.bind.onClick();
    control = render(true, onStop);
    expect(control.stage).toBe('busy');
    expect(control.bind.disabled).toBe(true);
    control.bind.onClick();
    expect(onStop).not.toHaveBeenCalled();
  });

  it('aria-label 随上膛切到确认态那句', () => {
    expect(longTaskStopAriaLabel({ armed: false, label: '停止任务 A', armedLabel: '确认停止' })).toBe('停止任务 A');
    expect(longTaskStopAriaLabel({ armed: true, label: '停止任务 A', armedLabel: '确认停止' })).toBe('确认停止');
  });
});
