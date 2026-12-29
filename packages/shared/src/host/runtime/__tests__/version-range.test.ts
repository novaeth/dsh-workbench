import { describe, expect, it } from 'vitest';
import { compareVersions } from '../version/version.js';
import { checkVersionRange, satisfiesVersionRequirement } from '../version/version-range.js';

describe('checkVersionRange', () => {
  it('空契约与空版本按满足算', () => {
    expect(checkVersionRange(undefined, '1.2.3')).toBe('satisfied');
    expect(checkVersionRange('   ', '0.0.1')).toBe('satisfied');
  });

  it('caret 收下上界以内的版本', () => {
    expect(checkVersionRange('^0.3.0', '0.3.11')).toBe('satisfied');
    expect(checkVersionRange('^0.3.0', '0.4.0')).toBe('unsatisfied');
    expect(checkVersionRange('^0.1.0', '0.3.11')).toBe('unsatisfied');
  });

  it('比较两个版本：升级 / 相同 / 降级 / 预发布', () => {
    expect(compareVersions('1.5.0', '1.6.0')).toBeLessThan(0);
    expect(compareVersions('1.6.0', '1.6.0')).toBe(0);
    expect(compareVersions('1.6.0', '1.5.0')).toBeGreaterThan(0);
    expect(compareVersions('1.6.0-beta.1', '1.6.0')).toBeLessThan(0);
    expect(compareVersions('nonsense', '1.6.0')).toBeUndefined();
  });

  it('比较符与畸形契约分得开', () => {
    expect(checkVersionRange('>=0.3.0 <0.4.0', '0.3.11')).toBe('satisfied');
    expect(checkVersionRange('>=0.3.0 <0.4.0', '0.4.0')).toBe('unsatisfied');
    expect(checkVersionRange('nonsense', '0.3.11')).toBe('malformed');
  });
});

describe('satisfiesVersionRequirement', () => {
  it('release policy 按 release 读预发布：与 checkVersionRange 同一条规则', () => {
    expect(satisfiesVersionRequirement('>=1.1.23', '1.1.23-beta.1', 'release')).toBe('satisfied');
    expect(satisfiesVersionRequirement('nonsense', '1.1.23', 'release')).toBe('malformed');
    expect(satisfiesVersionRequirement('>=1.0.0', 'not-a-version', 'release')).toBe('malformed');
  });

  it('runtime policy 用合法版本并允许区间内的预发布', () => {
    expect(satisfiesVersionRequirement('>=0.2.0', '0.2.2-rc.5', 'runtime')).toBe('satisfied');
    expect(satisfiesVersionRequirement('^0.3.0', '0.3.0-rc.1', 'runtime')).toBe('unsatisfied');
    expect(satisfiesVersionRequirement('>=0.2.2-rc.2', '0.2.2-rc.1', 'runtime')).toBe('unsatisfied');
    expect(satisfiesVersionRequirement('>=0.2.2-rc.2', '0.2.2-rc.2', 'runtime')).toBe('satisfied');
  });

  it('runtime policy 不放松非法版本与非法区间', () => {
    expect(satisfiesVersionRequirement('>=0.2.0', 'nonsense', 'runtime')).toBe('malformed');
    expect(satisfiesVersionRequirement('>=0.2.0', '', 'runtime')).toBe('malformed');
    expect(satisfiesVersionRequirement('nonsense', '0.2.2-rc.5', 'runtime')).toBe('malformed');
    expect(satisfiesVersionRequirement(undefined, 'nonsense', 'runtime')).toBe('satisfied');
  });
});
