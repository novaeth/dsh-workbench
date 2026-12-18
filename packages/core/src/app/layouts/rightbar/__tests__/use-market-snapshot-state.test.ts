import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { emptyMarketSnapshot } from '../market-rows/market-display';

const harness = vi.hoisted(() => {
  interface StateSlot {
    kind: 'state';
    value: unknown;
  }
  interface EffectSlot {
    kind: 'effect';
    deps: readonly unknown[] | undefined;
    create: (() => void | (() => void)) | undefined;
    cleanup: (() => void) | undefined;
  }
  interface RefSlot {
    kind: 'ref';
    value: { current: unknown };
  }
  interface StoreSlot {
    kind: 'store';
    unsubscribe: (() => void) | undefined;
  }
  type Slot = StateSlot | EffectSlot | RefSlot | StoreSlot;
  interface Fiber {
    slots: Slot[];
    index: number;
    render: () => void;
    scheduled: boolean;
    alive: boolean;
  }
  const queue: Fiber[] = [];
  let current: Fiber | null = null;
  let pumping = false;

  function need(): Fiber {
    if (current === null) throw new Error('hook outside render');
    return current;
  }

  async function pump(): Promise<void> {
    if (pumping) return;
    pumping = true;
    try {
      for (let guard = 0; guard < 500; guard += 1) {
        await Promise.resolve();
        const fiber = queue.shift();
        if (fiber === undefined) return;
        if (!fiber.alive) continue;
        fiber.scheduled = false;
        current = fiber;
        fiber.index = 0;
        fiber.render();
        current = null;
        for (const slot of fiber.slots) {
          if (slot === undefined || slot.kind !== 'effect' || slot.create === undefined) continue;
          const create = slot.create;
          slot.create = undefined;
          if (slot.cleanup !== undefined) {
            const cleanup = slot.cleanup;
            slot.cleanup = undefined;
            cleanup();
          }
          const cleanup = create();
          slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
        }
      }
    } finally {
      pumping = false;
    }
  }

  function schedule(fiber: Fiber): void {
    if (!fiber.alive || fiber.scheduled) return;
    fiber.scheduled = true;
    queue.push(fiber);
    void pump();
  }

  function useState<S>(initial: S | (() => S)): [S, (next: S | ((previous: S) => S)) => void] {
    const fiber = need();
    const index = fiber.index;
    fiber.index += 1;
    if (fiber.slots[index] === undefined) {
      fiber.slots[index] = {
        kind: 'state',
        value: typeof initial === 'function' ? (initial as () => S)() : initial,
      };
    }
    const slot = fiber.slots[index] as StateSlot;
    const set = (next: S | ((previous: S) => S)): void => {
      const value = typeof next === 'function' ? (next as (previous: S) => S)(slot.value as S) : next;
      if (Object.is(value, slot.value)) return;
      slot.value = value;
      schedule(fiber);
    };
    return [slot.value as S, set];
  }

  function useEffect(create: () => void | (() => void), deps?: readonly unknown[]): void {
    const fiber = need();
    const index = fiber.index;
    fiber.index += 1;
    const previous = fiber.slots[index] as EffectSlot | undefined;
    const changed =
      previous === undefined ||
      deps === undefined ||
      previous.deps === undefined ||
      deps.length !== previous.deps.length ||
      deps.some((dep, at) => !Object.is(dep, previous.deps?.[at]));
    if (!changed) return;
    if (previous === undefined) fiber.slots[index] = { kind: 'effect', deps, create, cleanup: undefined };
    else {
      previous.deps = deps;
      previous.create = create;
    }
  }

  function useRef<T>(initial: T): { current: T } {
    const fiber = need();
    const index = fiber.index;
    fiber.index += 1;
    if (fiber.slots[index] === undefined) fiber.slots[index] = { kind: 'ref', value: { current: initial } };
    return (fiber.slots[index] as RefSlot).value as { current: T };
  }

  function useCallback<T>(fn: T): T {
    need().index += 1;
    return fn;
  }

  function useMemo<T>(factory: () => T): T {
    need().index += 1;
    return factory();
  }

  function useSyncExternalStore<T>(subscribe: (listener: () => void) => () => void, getSnapshot: () => T): T {
    const fiber = need();
    const index = fiber.index;
    fiber.index += 1;
    if (fiber.slots[index] === undefined) {
      const slot: StoreSlot = { kind: 'store', unsubscribe: undefined };
      fiber.slots[index] = slot;
      slot.unsubscribe = subscribe(() => schedule(fiber));
    }
    return getSnapshot();
  }

  function mount(render: () => void): { unmount: () => void } {
    const fiber: Fiber = { slots: [], index: 0, render, scheduled: false, alive: true };
    queue.push(fiber);
    void pump();
    return {
      unmount: () => {
        fiber.alive = false;
        for (const slot of fiber.slots) {
          if (slot === undefined) continue;
          if (slot.kind === 'effect' && slot.cleanup !== undefined) {
            const cleanup = slot.cleanup;
            slot.cleanup = undefined;
            cleanup();
          }
          if (slot.kind === 'store' && slot.unsubscribe !== undefined) {
            const unsubscribe = slot.unsubscribe;
            slot.unsubscribe = undefined;
            unsubscribe();
          }
        }
      },
    };
  }

  async function settle(): Promise<void> {
    for (let round = 0; round < 500; round += 1) {
      await Promise.resolve();
      if (!pumping && queue.length === 0) return;
    }
  }

  return { mount, settle, useState, useEffect, useRef, useCallback, useMemo, useSyncExternalStore };
});

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useState: harness.useState,
    useEffect: harness.useEffect,
    useRef: harness.useRef,
    useCallback: harness.useCallback,
    useMemo: harness.useMemo,
    useSyncExternalStore: harness.useSyncExternalStore,
  };
});

const fetches = vi.hoisted(() => {
  interface Pending {
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
    signal: AbortSignal;
  }
  const calls: Pending[] = [];
  function fetchMarketSnapshot(signal: AbortSignal): Promise<unknown> {
    return new Promise((resolve, reject) => {
      calls.push({ resolve, reject, signal });
    });
  }
  return { calls, fetchMarketSnapshot };
});

vi.mock('@/shared/hooks/data/market-queries', () => ({ fetchMarketSnapshot: fetches.fetchMarketSnapshot }));

const facts = vi.hoisted(() => {
  const entries = new Map<string, { rev: number; listeners: Set<() => void> }>();
  const entryOf = (fact: string): { rev: number; listeners: Set<() => void> } => {
    const existing = entries.get(fact);
    if (existing !== undefined) return existing;
    const created = { rev: 0, listeners: new Set<() => void>() };
    entries.set(fact, created);
    return created;
  };
  const channel = {
    subscribe(fact: string, listener: () => void): () => void {
      const entry = entryOf(fact);
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    revisionOf(fact: string): number {
      return entries.get(fact)?.rev ?? 0;
    },
    refresh(fact?: string): void {
      const targets = fact === undefined ? [...entries.keys()] : [fact];
      for (const name of targets) {
        const entry = entryOf(name);
        entry.rev += 1;
        for (const listener of [...entry.listeners]) listener();
      }
    },
    applyFrame(): void {},
    subscriberCount(): number {
      let count = 0;
      for (const entry of entries.values()) count += entry.listeners.size;
      return count;
    },
    mode: () => null,
    subscribeMode: () => () => {},
  };
  return { channel };
});

vi.mock('@/shared/hooks/data/fact-transport', () => ({
  factChannel: facts.channel,
  factTransportMode: () => null,
  subscribeFactTransportMode: () => () => {},
}));

import { factChannel } from '@/shared/hooks/data/fact-transport';
import { MARKET_FACT } from '@dsh-workbench/shared/contract/facts';
import { useMarketSnapshot } from '../hooks/use-market-snapshot';

const SERVER_NOW = 1_000_000;

function snapshotOf(revision: number, epoch: string, serverNow = SERVER_NOW): MarketSnapshot {
  return { ...emptyMarketSnapshot(), revision, epoch, serverNow };
}

function ok(value: MarketSnapshot): unknown {
  return { ok: true, ...value };
}

function failure(): unknown {
  return { ok: false, error: { code: 'network', message: 'Failed to fetch' } };
}

const live: { unmount: () => void }[] = [];

function mountSnapshot(): { last: () => { phase: string; value?: MarketSnapshot }; unmount: () => void } {
  const seen: { phase: string; value?: MarketSnapshot }[] = [];
  const mounted = harness.mount(() => {
    const state = useMarketSnapshot(0);
    seen.push({ phase: state.phase, ...(state.value === undefined ? {} : { value: state.value }) });
  });
  live.push(mounted);
  return {
    last: () => seen[seen.length - 1] ?? { phase: 'missing' },
    unmount: mounted.unmount,
  };
}

afterEach(async () => {
  for (const mounted of live.splice(0).reverse()) mounted.unmount();
  for (const call of fetches.calls.splice(0)) call.resolve(ok(snapshotOf(0, 'teardown')));
  await harness.settle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('快照命中 revision 守护时', () => {
  it('★ 把模块级已知最新快照落地：不再停在 loading', async () => {
    const epoch = 'guard-loading';
    const left = mountSnapshot();
    const right = mountSnapshot();
    await harness.settle();
    expect(fetches.calls).toHaveLength(2);

    fetches.calls[0]?.resolve(ok(snapshotOf(12, epoch)));
    await harness.settle();
    fetches.calls[1]?.resolve(ok(snapshotOf(11, epoch)));
    await harness.settle();

    expect(left.last().phase).toBe('ready');
    expect(left.last().value?.revision).toBe(12);
    expect(right.last().phase).toBe('ready');
    expect(right.last().value?.revision).toBe(12);
    expect(fetches.calls).toHaveLength(2);
  });

  it('★ 已有一份旧值的入口命中守护时也前进到已知最新', async () => {
    const epoch = 'guard-ready';
    const left = mountSnapshot();
    const right = mountSnapshot();
    await harness.settle();
    fetches.calls[0]?.resolve(ok(snapshotOf(20, epoch)));
    fetches.calls[1]?.resolve(ok(snapshotOf(20, epoch)));
    await harness.settle();
    expect(right.last().value?.revision).toBe(20);

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    fetches.calls[2]?.resolve(ok(snapshotOf(22, epoch)));
    await harness.settle();
    fetches.calls[3]?.resolve(ok(snapshotOf(21, epoch)));
    await harness.settle();

    expect(left.last().value?.revision).toBe(22);
    expect(right.last().value?.revision).toBe(22);
    expect(fetches.calls).toHaveLength(4);
  });

  it('★ epoch 换了之后不会把旧 epoch 的快照塞回新页面', async () => {
    const oldEpoch = 'epoch-before';
    const newEpoch = 'epoch-after';
    const left = mountSnapshot();
    const right = mountSnapshot();
    await harness.settle();
    fetches.calls[0]?.resolve(ok(snapshotOf(40, oldEpoch)));
    fetches.calls[1]?.resolve(ok(snapshotOf(40, oldEpoch)));
    await harness.settle();

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    fetches.calls[2]?.resolve(ok(snapshotOf(5, newEpoch)));
    await harness.settle();
    fetches.calls[3]?.resolve(ok(snapshotOf(4, newEpoch)));
    await harness.settle();

    expect(left.last().value?.epoch).toBe(newEpoch);
    expect(left.last().value?.revision).toBe(5);
    expect(right.last().value?.epoch).toBe(newEpoch);
    expect(right.last().value?.revision).toBe(5);
    expect(fetches.calls).toHaveLength(4);
  });
});

describe('快照读在飞时的事实变化', () => {
  it('★ 排队而不是吞掉：落地后再补一次读', async () => {
    const epoch = 'queued';
    const one = mountSnapshot();
    await harness.settle();
    expect(fetches.calls).toHaveLength(1);

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    expect(fetches.calls).toHaveLength(1);

    fetches.calls[0]?.resolve(ok(snapshotOf(30, epoch)));
    await harness.settle();
    expect(one.last().value?.revision).toBe(30);
    expect(fetches.calls).toHaveLength(2);

    fetches.calls[1]?.resolve(ok(snapshotOf(31, epoch)));
    await harness.settle();
    expect(one.last().phase).toBe('ready');
    expect(one.last().value?.revision).toBe(31);
    expect(fetches.calls).toHaveLength(2);
  });

  it('失败路径的重试不受影响：仍是 2 秒一次、最多三次尝试', async () => {
    vi.useFakeTimers();
    const one = mountSnapshot();
    await harness.settle();
    expect(fetches.calls).toHaveLength(1);

    fetches.calls[0]?.resolve(failure());
    await harness.settle();
    expect(one.last().phase).toBe('error');

    await vi.advanceTimersByTimeAsync(2_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(2);

    fetches.calls[1]?.resolve(failure());
    await harness.settle();
    await vi.advanceTimersByTimeAsync(2_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);

    fetches.calls[2]?.resolve(failure());
    await harness.settle();
    await vi.advanceTimersByTimeAsync(30_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);
  });
});

describe('快照失败自动重试预算', () => {
  it('★ 一次成功把预算归零：失败 → 成功 → 再失败，第三次失败仍会自动重试', async () => {
    vi.useFakeTimers();
    const one = mountSnapshot();
    await harness.settle();
    expect(fetches.calls).toHaveLength(1);

    fetches.calls[0]?.resolve(failure());
    await harness.settle();
    expect(one.last().phase).toBe('error');
    await vi.advanceTimersByTimeAsync(2_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(2);

    fetches.calls[1]?.resolve(failure());
    await harness.settle();
    await vi.advanceTimersByTimeAsync(2_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);

    fetches.calls[2]?.resolve(ok(snapshotOf(60, 'budget-reset')));
    await harness.settle();
    expect(one.last().phase).toBe('ready');
    await vi.advanceTimersByTimeAsync(30_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    expect(fetches.calls).toHaveLength(4);
    fetches.calls[3]?.resolve(failure());
    await harness.settle();
    expect(one.last().phase).toBe('error');
    await vi.advanceTimersByTimeAsync(2_000);
    await harness.settle();
    expect(fetches.calls).toHaveLength(5);
  });
});

describe('多入口共享语义不回归', () => {
  it('★ 三个入口各至多一条在飞；在飞期间的刷新落地后各补一次', async () => {
    const epoch = 'shared';
    const a = mountSnapshot();
    const b = mountSnapshot();
    const c = mountSnapshot();
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    expect(fetches.calls).toHaveLength(3);

    for (const call of [...fetches.calls]) call.resolve(ok(snapshotOf(40, epoch)));
    await harness.settle();
    expect(fetches.calls).toHaveLength(6);
    for (const one of [a, b, c]) expect(one.last().value?.revision).toBe(40);

    for (const call of fetches.calls.slice(3)) call.resolve(ok(snapshotOf(41, epoch)));
    await harness.settle();
    for (const one of [a, b, c]) {
      expect(one.last().phase).toBe('ready');
      expect(one.last().value?.revision).toBe(41);
    }

    factChannel.refresh(MARKET_FACT);
    await harness.settle();
    expect(fetches.calls).toHaveLength(9);
  });
});
