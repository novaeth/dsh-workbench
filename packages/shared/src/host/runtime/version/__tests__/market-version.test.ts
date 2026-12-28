import { describe, expect, it } from 'vitest';
import { bumpedVersionOf, highestVersionOf } from '../version';
import { visibleLatestVersionOf } from '../version-facts';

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

describe('已发布最高版本按 SemVer 取', () => {
  it('预发布与正式版一起比较，非法版本忽略', () => {
    expect(highestVersionOf(['1.8.0', '1.9.0-alpha.0', 'not-a-version'])).toBe('1.9.0-alpha.0');
    expect(highestVersionOf(['1.9.0-alpha.0', '1.9.0'])).toBe('1.9.0');
    expect(highestVersionOf([])).toBeUndefined();
  });
});

describe('可见最新版按预发布通道选择', () => {
  it('空通道只取稳定版，忽略更高的预发布', () => {
    expect(visibleLatestVersionOf(['1.9.0-alpha.0', '1.8.0'], [])).toBe('1.8.0');
  });

  it('开了通道就能取该通道的预发布；稳定版仍参与比较', () => {
    expect(visibleLatestVersionOf(['1.9.0-alpha.1', '1.9.0-alpha.0', '1.8.0'], ['alpha'])).toBe('1.9.0-alpha.1');
    expect(visibleLatestVersionOf(['1.9.0-alpha.1', '1.9.0', '1.8.0'], ['alpha'])).toBe('1.9.0');
  });

  it('没开的预发布通道不参与；只剩不可见版本时就没有最新版', () => {
    expect(visibleLatestVersionOf(['2.0.0-beta.0', '1.9.0-alpha.0', '1.8.0'], ['alpha'])).toBe('1.9.0-alpha.0');
    expect(visibleLatestVersionOf(['2.0.0-beta.0'], ['alpha'])).toBeUndefined();
  });

  it('预发布标识符大小写沿用归一后的通道比较', () => {
    expect(visibleLatestVersionOf(['1.9.0-Alpha.0'], ['alpha'])).toBe('1.9.0-Alpha.0');
  });

  it('勾选多个通道：只在勾选的通道里取最高', () => {
    expect(
      visibleLatestVersionOf(['2.0.0-rc.0', '1.9.0-beta.1', '1.9.0-alpha.2', '1.8.0'], ['alpha', 'beta']),
    ).toBe('1.9.0-beta.1');
    expect(visibleLatestVersionOf(['2.0.0-beta.1', '1.9.0-alpha.2'], ['alpha', 'rc'])).toBe('1.9.0-alpha.2');
  });
});
