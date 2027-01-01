import { describe, expect, it } from 'vitest';
import { createMarketLiveRefresh, MARKET_LIVE_POLL_MS } from '../market/market-live-refresh';

function manualTimers() {
  let next = 1;
  const pending = new Map<number, { run: () => void; ms: number }>();
  return {
    timers: {
      setTimeout: (run: () => void, ms: number) => {
        const id = next++;
        pending.set(id, { run, ms });
        return id;
      },
      clearTimeout: (handle: unknown) => {
        pending.delete(handle as number);
      },
    },
    count: () => pending.size,
    nextMs: () => [...pending.values()][0]?.ms,
    fire: () => {
      const entry = [...pending.values()][0];
      if (entry === undefined) throw new Error('no timer armed');
      pending.clear();
      entry.run();
    },
  };
}

function visibility() {
  let visible = true;
  const listeners = new Set<() => void>();
  return {
    visible: () => visible,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next: boolean) {
      visible = next;
      for (const listener of [...listeners]) listener();
    },
    listenerCount: () => listeners.size,
  };
}

describe('createMarketLiveRefresh', () => {
  it('★ 空闲不挂轮询，活动时每 1500ms 慢轮询一次并在隐藏时停表', () => {
    const clock = manualTimers();
    const vis = visibility();
    let polls = 0;
    const session = createMarketLiveRefresh({
      poll: () => {
        polls += 1;
      },
      timers: clock.timers,
      visible: vis.visible,
      onVisibilityChange: vis.subscribe,
    });

    expect(clock.count()).toBe(0);
    session.setActive(true);
    expect(clock.count()).toBe(1);
    expect(clock.nextMs()).toBe(MARKET_LIVE_POLL_MS);
    clock.fire();
    expect(polls).toBe(1);
    expect(clock.count()).toBe(1);

    vis.set(false);
    expect(clock.count()).toBe(0);
    vis.set(true);
    expect(clock.count()).toBe(1);
    session.setActive(false);
    expect(clock.count()).toBe(0);
    session.dispose();
    expect(vis.listenerCount()).toBe(0);
  });

  it('★ 隐藏时触发不会轮询；dispose 幂等且撤掉可见性监听', () => {
    const clock = manualTimers();
    const vis = visibility();
    let polls = 0;
    const session = createMarketLiveRefresh({
      poll: () => {
        polls += 1;
      },
      timers: clock.timers,
      visible: vis.visible,
      onVisibilityChange: vis.subscribe,
    });
    session.setActive(true);
    vis.set(false);
    expect(clock.count()).toBe(0);
    session.dispose();
    session.setActive(true);
    expect(clock.count()).toBe(0);
    session.dispose();
    expect(polls).toBe(0);
    expect(clock.count()).toBe(0);
    expect(vis.listenerCount()).toBe(0);
  });
});
