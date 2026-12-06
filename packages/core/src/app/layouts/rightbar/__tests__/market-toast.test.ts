import { describe, expect, it } from 'vitest';
import {
  claimToast,
  currentToast,
  dequeueToast,
  emptyToastState,
  enqueueToast,
  toastKeyOf,
} from '../market-toast';

describe('市场 toast 去重', () => {
  it('同一 key 只响一次', () => {
    const first = claimToast(emptyToastState(), 'a:update:1', '已更新');
    expect(first.text).toBe('已更新');
    const second = claimToast(first.state, 'a:update:1', '已更新');
    expect(second.text).toBeUndefined();
  });

  it('不同 key 各响一次', () => {
    const first = claimToast(emptyToastState(), toastKeyOf('a', 'update', 1), '已更新');
    const second = claimToast(first.state, toastKeyOf('b', 'install', 2), '已安装');
    expect(second.text).toBe('已安装');
  });

  it('多条 toast 按入队顺序逐条出，不互相顶掉', () => {
    const first = enqueueToast([], { id: 1, text: 'A' });
    const second = enqueueToast(first, { id: 2, text: 'B' });
    expect(currentToast(second)?.text).toBe('A');
    const next = dequeueToast(second);
    expect(currentToast(next)?.text).toBe('B');
    expect(dequeueToast(next)).toEqual([]);
  });

  it('没有文案不记 key，也不占位', () => {
    const first = claimToast(emptyToastState(), 'a:ask-agent:1', undefined);
    expect(first.text).toBeUndefined();
    expect(first.state.seen.size).toBe(0);
  });
});
