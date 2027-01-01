import { describe, expect, it } from 'vitest';
import { optimisticAfter, optimisticStart, optimisticValueOf } from '../options/optimistic-write';

describe('乐观写状态机：待定 → 确认 / 失败回退', () => {
  it('未选过时用存储值，选过之后先显示待定值', () => {
    const start = optimisticStart<string>();
    expect(optimisticValueOf(start, 'stored')).toBe('stored');
    const choosing = optimisticAfter(start, { kind: 'choose', value: 'next' });
    expect(choosing.pending).toBe(true);
    expect(optimisticValueOf(choosing, 'stored')).toBe('next');
  });

  it('成功收下确认值并清掉待定', () => {
    const choosing = optimisticAfter(optimisticStart<string>(), { kind: 'choose', value: 'next' });
    const confirmed = optimisticAfter(choosing, { kind: 'settle', ok: true, confirmed: 'server' });
    expect(confirmed.pending).toBe(false);
    expect(optimisticValueOf(confirmed, 'stored')).toBe('server');
  });

  it('成功但没带确认值时保留选过的值', () => {
    const choosing = optimisticAfter(optimisticStart<string>(), { kind: 'choose', value: 'next' });
    const confirmed = optimisticAfter(choosing, { kind: 'settle', ok: true });
    expect(optimisticValueOf(confirmed, 'stored')).toBe('next');
  });

  it('失败整体回退到选之前的状态', () => {
    const first = optimisticAfter(optimisticStart<string>(), { kind: 'choose', value: 'a' });
    const settled = optimisticAfter(first, { kind: 'settle', ok: true });
    const second = optimisticAfter(settled, { kind: 'choose', value: 'b' });
    const rolled = optimisticAfter(second, { kind: 'settle', ok: false });
    expect(rolled.pending).toBe(false);
    expect(optimisticValueOf(rolled, 'stored')).toBe('a');
    const rolledAgain = optimisticAfter(
      optimisticAfter(rolled, { kind: 'choose', value: 'c' }),
      { kind: 'settle', ok: false },
    );
    expect(rolledAgain.value).toBe('a');
  });

  it('第一次选就失败时落回存储值', () => {
    const choosing = optimisticAfter(optimisticStart<boolean>(), { kind: 'choose', value: true });
    const rolled = optimisticAfter(choosing, { kind: 'settle', ok: false });
    expect(rolled.value).toBeNull();
    expect(optimisticValueOf(rolled, false)).toBe(false);
  });
});
