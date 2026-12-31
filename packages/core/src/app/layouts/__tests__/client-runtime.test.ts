import { afterEach, describe, expect, it } from 'vitest';
import { createClientRuntime, disposeClientRuntime, installClientRuntime } from '../client-runtime';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { dataReadGateOpen, openDataReadGate } from '@/shared/hooks/data/data-read-gate';
import { boardProbe, publishBoardProbe } from '@/app/layouts/rightbar/board/board-fact';
import { marketToasts, pushMarketToast } from '@/app/layouts/rightbar/market-state/market-action-toast';
import { BOARD_PROBE_UNKNOWN } from '@/app/layouts/rightbar/board/board-fact';

afterEach(() => {
  installClientRuntime(createClientRuntime());
  disposeClientRuntime();
});

it('runtime slot：换实例时收起旧实例，同一个实例不重复收起', () => {
  const disposed: string[] = [];
  const one = { dispose: () => disposed.push('one') };
  const two = { dispose: () => disposed.push('two') };
  const slot = createRuntimeSlot(one);
  expect(slot.current()).toBe(one);
  slot.install(two);
  expect(disposed).toEqual(['one']);
  expect(slot.current()).toBe(two);
  slot.install(two);
  expect(disposed).toEqual(['one']);
});

describe('client runtime：按域显式实例，换实例就是换一份现场', () => {
  it('安装新实例后每个域都回到自己的初值，互不串状态', () => {
    installClientRuntime(createClientRuntime());
    openDataReadGate();
    pushMarketToast('A');
    publishBoardProbe({
      workbench: true,
      where: '/w/a',
      bar: true,
      board: '/w/a',
      open: true,
      drawn: true,
    });
    expect(dataReadGateOpen()).toBe(true);
    expect(marketToasts()).toHaveLength(1);
    expect(boardProbe().board).toBe('/w/a');

    installClientRuntime(createClientRuntime());
    expect(dataReadGateOpen()).toBe(false);
    expect(marketToasts()).toEqual([]);
    expect(boardProbe()).toEqual(BOARD_PROBE_UNKNOWN);
  });

  it('卸载收起当前实例：之后新建实例不继承上一份现场', () => {
    const runtime = createClientRuntime();
    installClientRuntime(runtime);
    openDataReadGate();
    pushMarketToast('B');
    disposeClientRuntime();
    expect(dataReadGateOpen()).toBe(false);
    installClientRuntime(createClientRuntime());
    expect(dataReadGateOpen()).toBe(false);
    expect(marketToasts()).toEqual([]);
  });
});
