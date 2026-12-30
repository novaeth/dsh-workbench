import { describe, expect, it } from 'vitest';
import { majorOf } from '../version/version.js';
import { isBetaVersion } from '../version/version-facts.js';

describe('isBetaVersion', () => {
  it('beta 通道算 beta，rc / alpha / 正式版不算', () => {
    expect(isBetaVersion('1.4.0-beta.0')).toBe(true);
    expect(isBetaVersion('1.4.0-BETA.1')).toBe(true);
    expect(isBetaVersion('1.4.0-beta')).toBe(true);
    expect(isBetaVersion('1.4.0-rc.0')).toBe(false);
    expect(isBetaVersion('1.4.0-alpha.1')).toBe(false);
    expect(isBetaVersion('1.4.0')).toBe(false);
    expect(isBetaVersion('not-a-version')).toBe(false);
  });
});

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
