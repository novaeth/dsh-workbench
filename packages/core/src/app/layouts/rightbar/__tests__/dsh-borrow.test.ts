import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DshSidebarRight } from '@dsh-workbench/shared';
import { createDshBorrow } from '../runtime/dsh-borrow';

type FakeOfficial = DshSidebarRight & {
  expanded: boolean;
  toggles: number;
  refuses: boolean;
  opened: unknown[][];
  openTabIn: (sessionId: string, kind: string, options?: unknown) => void;
  openResourceIn: (sessionId: string, address: string, options?: unknown) => void;
  mounted: {
    value: string | undefined;
    listeners: Set<() => void>;
  };
};

function fakeOfficial(): FakeOfficial {
  const shape = {
    expanded: false,
    toggles: 0,
    refuses: false,
    isExpanded() {
      return shape.expanded;
    },
    toggleExpanded() {
      if (shape.refuses) throw new Error('sidebarRight: no session surface is mounted');
      shape.toggles += 1;
      shape.expanded = !shape.expanded;
    },
    openResource(address: string) {
      shape.opened.push(['resource', address]);
    },
    openTab(kind: string) {
      shape.opened.push(['tab', kind]);
    },
    openTabIn(sessionId: string, kind: string) {
      shape.opened.push(['tabIn', sessionId, kind]);
    },
    openResourceIn(sessionId: string, address: string) {
      shape.opened.push(['resourceIn', sessionId, address]);
    },
    opened: [] as unknown[][],
    mounted: {
      value: 's1' as string | undefined,
      listeners: new Set<() => void>(),
      getSnapshot() {
        return shape.mounted.value;
      },
      subscribe(listener: () => void) {
        shape.mounted.listeners.add(listener);
        return () => shape.mounted.listeners.delete(listener);
      },
    },
  };
  return shape as unknown as FakeOfficial;
}

function seatHost(onScreen: boolean) {
  globalThis.document = {
    querySelector: () => (onScreen ? { id: 'seat' } : null),
  } as unknown as Document;
}

describe('createDshBorrow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    seatHost(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('官方服务不在就什么都不做（不是抛）', () => {
    const borrow = createDshBorrow({
      official: () => undefined,
      yieldColumn: () => {
        throw new Error('yielded');
      },
      reclaimColumn: () => {
        throw new Error('reclaimed');
      },
    });
    expect(borrow.open()).toBe(false);
    borrow.use(() => {
      throw new Error('called');
    });
    borrow.toggle();
    borrow.dispose();
  });

  it('按下态：没有会话在屏上也算开着；会话在屏上就看它展开没有', () => {
    const official = fakeOfficial();
    const borrow = createDshBorrow({ official: () => official, yieldColumn: () => {}, reclaimColumn: () => {} });

    official.mounted.value = undefined;
    expect(borrow.open()).toBe(true);

    official.mounted.value = 's1';
    expect(borrow.open()).toBe(false);
    official.expanded = true;
    expect(borrow.open()).toBe(true);
  });

  it('椅面已在：借道直接透传，不绕', () => {
    const official = fakeOfficial();
    seatHost(true);
    const borrow = createDshBorrow({ official: () => official, yieldColumn: () => {}, reclaimColumn: () => {} });

    borrow.start();
    official.openResource('dsh-resource://file/s1/a.md');
    expect(official.opened).toEqual([['resource', 'dsh-resource://file/s1/a.md']]);
  });

  it('椅面没画出来：先让位、那次打开候着；椅面画出来那一拍补上（只补一次）', () => {
    const official = fakeOfficial();
    let yields = 0;
    const borrow = createDshBorrow({
      official: () => official,
      yieldColumn: () => {
        yields += 1;
      },
      reclaimColumn: () => {},
    });

    borrow.start();
    official.openResource('dsh-resource://file/s1/a.md');
    expect(yields).toBe(1);
    expect(official.opened).toEqual([]);

    seatHost(true);
    vi.advanceTimersByTime(60);
    expect(official.toggles).toBe(1);
    expect(official.opened).toEqual([['resource', 'dsh-resource://file/s1/a.md']]);

    vi.advanceTimersByTime(600);
    expect(official.opened).toHaveLength(1);
  });

  it('时间线用 openTabIn、页签用 openResourceIn：都走借道，原样带 session', () => {
    const official = fakeOfficial();
    let yields = 0;
    const borrow = createDshBorrow({
      official: () => official,
      yieldColumn: () => {
        yields += 1;
      },
      reclaimColumn: () => {},
    });

    borrow.start();
    official.openTabIn('s1', 'timeline');
    expect([yields, official.opened.length]).toEqual([1, 0]);
    seatHost(true);
    vi.advanceTimersByTime(60);
    expect(official.opened).toEqual([['tabIn', 's1', 'timeline']]);

    seatHost(false);
    official.openResourceIn('s1', 'dsh-resource://file/s1/a.md');
    expect(yields).toBe(2);
    seatHost(true);
    vi.advanceTimersByTime(60);
    expect(official.opened).toEqual([
      ['tabIn', 's1', 'timeline'],
      ['resourceIn', 's1', 'dsh-resource://file/s1/a.md'],
    ]);
  });

  it('回到工作台那列：让位候着的那次打开作废（用户已经走开了）', () => {
    const official = fakeOfficial();
    let reclaims = 0;
    const borrow = createDshBorrow({
      official: () => official,
      yieldColumn: () => {},
      reclaimColumn: () => {
        reclaims += 1;
      },
    });

    borrow.start();
    official.openResource('dsh-resource://file/s1/a.md');
    borrow.back();
    expect(reclaims).toBe(1);

    seatHost(true);
    vi.advanceTimersByTime(600);
    expect(official.opened).toEqual([]);
    expect(official.toggles).toBe(0);
  });

  it('切换那颗钮：椅面没画出来先候着，画出来了再展开', () => {
    const official = fakeOfficial();
    const borrow = createDshBorrow({ official: () => official, yieldColumn: () => {}, reclaimColumn: () => {} });

    borrow.toggle();
    expect(official.toggles).toBe(0);

    seatHost(true);
    vi.advanceTimersByTime(60);
    expect(official.toggles).toBe(1);
    expect(official.expanded).toBe(true);

    borrow.toggle();
    expect(official.toggles).toBe(2);
  });

  it('官方还接不了（这一拍还没有会话说）：候着，能接那一拍就展开', () => {
    const official = fakeOfficial();
    official.refuses = true;
    let yields = 0;
    const borrow = createDshBorrow({
      official: () => official,
      yieldColumn: () => {
        yields += 1;
      },
      reclaimColumn: () => {},
    });

    borrow.start();
    official.openResource('dsh-resource://file/s1/a.md');
    expect(yields).toBe(1);

    vi.advanceTimersByTime(60);
    expect(official.expanded).toBe(false);
    expect(official.opened).toEqual([]);

    official.refuses = false;
    vi.advanceTimersByTime(60);
    expect(official.expanded).toBe(true);
    expect(official.opened).toEqual([['resource', 'dsh-resource://file/s1/a.md']]);
  });

  it('还没等椅面画出来、官方就能接了：会话一换就当场展开，不耗那 60 毫秒', () => {
    const official = fakeOfficial();
    const borrow = createDshBorrow({
      official: () => official,
      yieldColumn: () => {},
      reclaimColumn: () => {},
    });

    borrow.start();
    official.openResource('dsh-resource://file/s1/a.md');
    expect(official.opened).toEqual([]);

    official.mounted.value = 's2';
    for (const listener of official.mounted.listeners) listener();

    expect(official.toggles).toBe(1);
    expect(official.expanded).toBe(true);
    expect(official.opened).toEqual([['resource', 'dsh-resource://file/s1/a.md']]);
  });

  it('dispose 把借道的接线还回去（不把包装留在别人的控制器上）', () => {
    const official = fakeOfficial();
    seatHost(true);
    const borrow = createDshBorrow({ official: () => official, yieldColumn: () => {}, reclaimColumn: () => {} });

    borrow.start();
    const shimmed = official.openResource;
    const shimmedIn = official.openTabIn;
    borrow.dispose();
    expect(official.openResource).not.toBe(shimmed);
    expect(official.openTabIn).not.toBe(shimmedIn);

    official.openResource('dsh-resource://file/s1/a.md');
    expect(official.opened).toEqual([['resource', 'dsh-resource://file/s1/a.md']]);
  });
});
