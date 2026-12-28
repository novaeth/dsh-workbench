import { describe, expect, it } from 'vitest';
import { bumpedVersionOf } from '../market-index';

describe('版本自增按 SemVer 计算', () => {
  it('稳定版本按 patch / minor / major 升位', () => {
    expect(bumpedVersionOf('1.8.0', 'patch')).toBe('1.8.1');
    expect(bumpedVersionOf('1.8.0', 'minor')).toBe('1.9.0');
    expect(bumpedVersionOf('1.8.0', 'major')).toBe('2.0.0');
  });

  it('预发布基线上的 patch 落到同核正式版，而不是把核加一', () => {
    expect(bumpedVersionOf('1.8.1-alpha.0', 'patch')).toBe('1.8.1');
    expect(bumpedVersionOf('1.9.0-alpha.1', 'patch')).toBe('1.9.0');
  });

  it('预发布基线上的 minor 与 major 沿用 SemVer 的进位规则', () => {
    expect(bumpedVersionOf('1.9.0-alpha.0', 'minor')).toBe('1.9.0');
    expect(bumpedVersionOf('1.8.1-alpha.0', 'minor')).toBe('1.9.0');
    expect(bumpedVersionOf('1.9.0-alpha.0', 'major')).toBe('2.0.0');
  });

  it('非法版本或不认识的档位给不出版本', () => {
    expect(bumpedVersionOf('abc', 'patch')).toBeUndefined();
    expect(bumpedVersionOf('1.8.0', 'prerelease')).toBeUndefined();
  });
});
