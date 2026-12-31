import { describe, expect, it } from 'vitest';

import { shortSha } from '../result.mjs';

describe('shortSha', () => {
  it('取前 7 位，短值与空值都不产出 undefined', () => {
    expect(shortSha('abcdef0123456789')).toBe('abcdef0');
    expect(shortSha('abc')).toBe('abc');
    expect(shortSha(undefined)).toBe('');
    expect(shortSha(null)).toBe('');
  });
});
