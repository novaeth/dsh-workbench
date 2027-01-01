import { afterEach, describe, expect, it } from 'vitest';
import {
  createMarketTransientRuntime,
  installMarketTransientRuntime,
  marketTransientFacts,
  setMarketConfirming,
  setMarketFailed,
  setMarketNotice,
  setMarketPending,
  subscribeMarketTransient,
} from '../../market/market-state/market-transient-state';
import type { Pending } from '../../market/market-rows/market-pending-rows';
const UPGRADE: Pending = { id: 'hello', action: 'update', since: 1 };

afterEach(() => {
  installMarketTransientRuntime(createMarketTransientRuntime());
});

describe('市场页的动作状态：切到会话再回来，正在升级的那一条还在', () => {
  it('★ 最后一个订阅者撤掉（面板卸载）不清状态；重新订阅还是那一条', () => {
    const off = subscribeMarketTransient(() => {});
    setMarketPending(UPGRADE);
    off();

    expect(marketTransientFacts().pending).toBe(UPGRADE);

    let hits = 0;
    const again = subscribeMarketTransient(() => (hits += 1));
    setMarketNotice('已生效');
    expect(hits).toBe(1);
    expect(marketTransientFacts().notice).toBe('已生效');
    again();
  });

  it('失败、确认与提示同住一份事实：切走也不会各自丢掉', () => {
    setMarketPending(UPGRADE);
    setMarketConfirming('hello');
    setMarketFailed({ id: 'hello', message: 'boom' });
    setMarketNotice('done');

    expect(marketTransientFacts()).toEqual({
      pending: UPGRADE,
      confirming: 'hello',
      failed: { id: 'hello', message: 'boom' },
      notice: 'done',
    });
  });

  it('内容没变不通知；reset 清空', () => {
    let hits = 0;
    const off = subscribeMarketTransient(() => (hits += 1));

    setMarketPending(UPGRADE);
    setMarketPending(UPGRADE);
    expect(hits).toBe(1);

    installMarketTransientRuntime(createMarketTransientRuntime());
    expect(hits).toBe(2);
    expect(marketTransientFacts().pending).toBeNull();

    off();
  });
});

