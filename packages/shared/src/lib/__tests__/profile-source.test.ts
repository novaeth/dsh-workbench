import { describe, expect, it } from 'vitest';
import { preferredProfileSource } from '../profile-source.js';

describe('默认来源 profile', () => {
  it('有 web 就挑 web，不管它是不是当前', () => {
    expect(preferredProfileSource([{ name: 'workbench', current: true }, { name: 'web', current: false }])).toBe('web');
    expect(preferredProfileSource([{ name: 'workbench', current: false }, { name: 'web', current: true }])).toBe('web');
  });

  it('没有 web 就挑第一个非当前的，全是当前才退回第一个', () => {
    expect(
      preferredProfileSource([
        { name: 'workbench', current: true },
        { name: 'alpha', current: false },
      ]),
    ).toBe('alpha');
    expect(preferredProfileSource([{ name: 'workbench', current: true }])).toBe('workbench');
  });

  it('空列表给空串', () => {
    expect(preferredProfileSource([])).toBe('');
  });
});