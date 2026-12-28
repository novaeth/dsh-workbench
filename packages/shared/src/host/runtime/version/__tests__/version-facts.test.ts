import { describe, expect, it } from 'vitest';
import {
  candidatesOf,
  isBetaVersion,
  prereleaseChannelOf,
  visibleLatestVersionOf,
  visibleVersionsOf,
} from '../version-facts';

describe('预发布通道判定', () => {
  it('取第一个预发布标识符并归一为小写', () => {
    expect(prereleaseChannelOf('1.9.0-alpha.1')).toBe('alpha');
    expect(prereleaseChannelOf('1.9.0-Alpha.0')).toBe('alpha');
    expect(prereleaseChannelOf('1.9.0-rc.0')).toBe('rc');
    expect(prereleaseChannelOf('1.9.0-beta')).toBe('beta');
    expect(prereleaseChannelOf('1.9.0')).toBeUndefined();
    expect(prereleaseChannelOf('not-a-version')).toBeUndefined();
  });

  it('isBetaVersion 只认 beta 通道', () => {
    expect(isBetaVersion('1.4.0-beta.0')).toBe(true);
    expect(isBetaVersion('1.4.0-BETA.1')).toBe(true);
    expect(isBetaVersion('1.4.0-rc.0')).toBe(false);
    expect(isBetaVersion('1.4.0-alpha.1')).toBe(false);
    expect(isBetaVersion('1.4.0')).toBe(false);
    expect(isBetaVersion('not-a-version')).toBe(false);
  });
});

describe('可见版本集合', () => {
  it('正式版始终保留；选中的通道只放行匹配的预发布', () => {
    const versions = [
      { version: '1.9.0-alpha.1', label: 'alpha' },
      { version: '1.9.0', label: 'stable' },
      { version: '2.0.0-beta.0', label: 'beta' },
    ];
    expect(visibleVersionsOf(versions, []).map((entry) => entry.version)).toEqual(['1.9.0']);
    expect(visibleVersionsOf(versions, ['alpha']).map((entry) => entry.version)).toEqual([
      '1.9.0-alpha.1',
      '1.9.0',
    ]);
    expect(visibleVersionsOf(versions, ['alpha', 'beta']).map((entry) => entry.version)).toEqual([
      '1.9.0-alpha.1',
      '1.9.0',
      '2.0.0-beta.0',
    ]);
  });

  it('通道名 trim / 小写归一，行对象原样保留', () => {
    const rows = [
      { version: '1.9.0-Alpha.0', id: 1 },
      { version: '1.9.0', id: 2 },
    ];
    expect(visibleVersionsOf(rows, [' ALPHA '])).toEqual(rows);
    expect(visibleVersionsOf(rows, ['', '  ']).map((entry) => entry.version)).toEqual(['1.9.0']);
  });
});

describe('可见最新版', () => {
  it('空通道只取正式版，忽略更高的预发布', () => {
    expect(visibleLatestVersionOf(['1.9.0-alpha.0', '1.8.0'], [])).toBe('1.8.0');
  });

  it('选中通道后预发布参与，正式版仍参与比较', () => {
    expect(visibleLatestVersionOf(['1.9.0-alpha.1', '1.9.0-alpha.0', '1.8.0'], ['alpha'])).toBe(
      '1.9.0-alpha.1',
    );
    expect(visibleLatestVersionOf(['1.9.0-alpha.1', '1.9.0', '1.8.0'], ['alpha'])).toBe('1.9.0');
    expect(visibleLatestVersionOf(['1.9.0-alpha.0', '1.8.0'], ['alpha'])).toBe('1.9.0-alpha.0');
    expect(visibleLatestVersionOf(['2.0.0', '1.9.0-alpha.0'], ['alpha'])).toBe('2.0.0');
  });

  it('未选中的通道不参与；只剩不可见版本时没有最新版', () => {
    expect(visibleLatestVersionOf(['2.0.0-beta.0', '1.9.0-alpha.0', '1.8.0'], ['alpha'])).toBe(
      '1.9.0-alpha.0',
    );
    expect(visibleLatestVersionOf(['2.0.0-beta.0'], ['alpha'])).toBeUndefined();
  });

  it('通道名大小写归一，返回输入中的原始写法', () => {
    expect(visibleLatestVersionOf(['1.9.0-Alpha.0'], [' ALPHA '])).toBe('1.9.0-Alpha.0');
  });

  it('勾选多个通道只在选中通道与正式版中取最高；非法版本忽略', () => {
    expect(
      visibleLatestVersionOf(['2.0.0-rc.0', '1.9.0-beta.1', '1.9.0-alpha.2', '1.8.0'], ['alpha', 'beta']),
    ).toBe('1.9.0-beta.1');
    expect(visibleLatestVersionOf(['1.9.0-alpha.2', 'not-a-version'], ['alpha'])).toBe('1.9.0-alpha.2');
    expect(visibleLatestVersionOf(['1.9.0-alpha.2', 'not-a-version'], [])).toBeUndefined();
  });
});

describe('registry 候选', () => {
  it('只取选中的通道与正式版；候选按版本从高到低排', () => {
    expect(
      candidatesOf(JSON.stringify(['1.0.0', '1.1.0-beta.0', '1.2.0-rc.0', '1.1.0']), ['rc']),
    ).toEqual(['1.2.0-rc.0', '1.1.0', '1.0.0']);
    expect(candidatesOf(JSON.stringify(['1.0.0', '1.3.0-beta.1', '1.2.0-rc.0']), ['beta'])).toEqual([
      '1.3.0-beta.1',
      '1.0.0',
    ]);
    expect(
      candidatesOf(JSON.stringify(['1.0.0', '1.3.0-beta.1', '1.2.0-rc.0']), ['beta', 'rc']),
    ).toEqual(['1.3.0-beta.1', '1.2.0-rc.0', '1.0.0']);
  });

  it('全不选时只有正式版；单个预发布也不当候选', () => {
    expect(candidatesOf(JSON.stringify(['1.1.0-beta.0']), [])).toEqual([]);
    expect(candidatesOf(JSON.stringify(['1.0.0', '1.1.0-beta.0']), [])).toEqual(['1.0.0']);
    expect(candidatesOf('1.1.0-beta.0\n', [])).toEqual([]);
    expect(candidatesOf('1.1.0\n', [])).toEqual(['1.1.0']);
  });

  it('单个版本也能按选中通道识别，通道名大小写与空白归一', () => {
    expect(candidatesOf('1.1.0-Beta.0\n', [' BETA '])).toEqual(['1.1.0-Beta.0']);
    expect(candidatesOf('1.1.0-Beta.0\n', ['alpha'])).toEqual([]);
    expect(candidatesOf(JSON.stringify(['1.0.0', '1.2.0-RC.0']), [' RC '])).toEqual([
      '1.2.0-RC.0',
      '1.0.0',
    ]);
  });

  it('非法版本与空输出不产生候选', () => {
    expect(candidatesOf(JSON.stringify(['1.0.0', 'bad', '1.1.0-beta.0']), [])).toEqual(['1.0.0']);
    expect(candidatesOf('', [])).toEqual([]);
    expect(candidatesOf('[]', [])).toEqual([]);
  });
});
