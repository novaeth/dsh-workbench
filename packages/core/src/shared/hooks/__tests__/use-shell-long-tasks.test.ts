/* eslint-disable react-hooks/rules-of-hooks */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cells = vi.hoisted(() => ({
  cursor: 0,
  subs: [] as Array<{ snapshot: () => unknown; off: () => void }>,
}));

vi.mock('react', () => ({
  useSyncExternalStore: (subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) => {
    const at = cells.cursor;
    cells.cursor += 1;
    if (cells.subs[at] === undefined) cells.subs[at] = { snapshot: getSnapshot, off: subscribe(() => {}) };
    return cells.subs[at].snapshot();
  },
}));

const api = vi.hoisted(() => ({
  requests: [] as Array<{ resolve: (value: unknown) => void; release: ReturnType<typeof vi.fn> }>,
}));

vi.mock('../data/use-api-resource', () => ({
  requestResource: () => {
    let resolve!: (value: unknown) => void;
    const task = new Promise((done) => {
      resolve = done;
    });
    const release = vi.fn();
    api.requests.push({ resolve, release });
    return { task, release };
  },
}));

const transport = vi.hoisted(() => ({
  mode: 'poll' as 'poll' | 'sse',
  modeSubs: [] as Array<(mode: 'poll' | 'sse') => void>,
  unsubMode: vi.fn(),
  unsubFacts: vi.fn(),
}));

vi.mock('../data/fact-transport', () => ({
  factTransportMode: () => transport.mode,
  subscribeFactTransportMode: (listener: (mode: 'poll' | 'sse') => void) => {
    transport.modeSubs.push(listener);
    return transport.unsubMode;
  },
}));

vi.mock('../data/use-facts', () => ({
  subscribeFactRevision: () => transport.unsubFacts,
}));

import type { ShellLongTaskRow } from '@dsh-workbench/shared/contract/protocol/long-tasks';
import {
  createShellLongTasksRuntime,
  installShellLongTasksRuntime,
  useShellLongTasks,
  useShellLongTasksState,
  type ShellLongTasksState,
} from '../data/use-shell-long-tasks';

const ROW = { unit: 'u', id: 't1', status: 'running', title: 'T' } as unknown as ShellLongTaskRow;

async function flush(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
}

function mount(): void {
  cells.cursor = 0;
  useShellLongTasks();
  useShellLongTasksState();
}

function latest(): { rows: readonly ShellLongTaskRow[]; state: ShellLongTasksState | undefined } {
  cells.cursor = 0;
  const rows = useShellLongTasks();
  const state = useShellLongTasksState();
  return { rows, state };
}

function unmount(): void {
  for (const sub of cells.subs) sub?.off();
  cells.subs = [];
}

beforeEach(() => {
  installShellLongTasksRuntime(createShellLongTasksRuntime());
  cells.cursor = 0;
  cells.subs = [];
  api.requests.length = 0;
  transport.modeSubs.length = 0;
  transport.unsubMode.mockClear();
  transport.unsubFacts.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
});

describe('长任务 shell 列表的共享 store', () => {
  it('★ 首订开始读并订阅事实通道，读到结果进快照', async () => {
    mount();
    expect(api.requests).toHaveLength(1);
    expect(transport.modeSubs).toHaveLength(1);
    expect(transport.unsubFacts).not.toHaveBeenCalled();
    expect(latest().rows).toEqual([]);
    expect(latest().state).toEqual({ rows: [], ready: false, failed: false, at: null });

    api.requests[0]?.resolve({ ok: true, runs: [ROW] });
    await flush();
    expect(latest().rows).toEqual([ROW]);
    expect(latest().state).toMatchObject({ rows: [ROW], ready: true, failed: false });
    expect(api.requests[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('★ 失败信封把 failed 标上，但接口还亮着', async () => {
    mount();
    api.requests[0]?.resolve({ ok: false, error: { code: 'http', message: '坏了' } });
    await flush();
    expect(latest().state).toMatchObject({ ready: true, failed: true });
  });

  it('★ 最后一个退订：退事实通道、清定时器', () => {
    mount();
    vi.advanceTimersByTime(0);
    expect(vi.getTimerCount()).toBe(1);
    cells.subs[0]?.off();
    expect(transport.unsubFacts).not.toHaveBeenCalled();
    cells.subs[1]?.off();
    expect(transport.unsubFacts).toHaveBeenCalledTimes(1);
    expect(transport.unsubMode).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
