import { describe, expect, it } from 'vitest';
import { majorOf } from '../version/version.js';

describe('majorOf', () => {
  it('按 semver 取主版本；不是版本号就返回 undefined', () => {
    expect(majorOf('10.32.1')).toBe(10);
    expect(majorOf('1.2.3-beta.1')).toBe(1);
    expect(majorOf('v2.0.0')).toBe(2);
    expect(majorOf('10')).toBeUndefined();
    expect(majorOf('not-a-version')).toBeUndefined();
    expect(majorOf(undefined)).toBeUndefined();
  });
});
