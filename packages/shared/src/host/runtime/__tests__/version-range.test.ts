import { describe, expect, it } from 'vitest';
import { compareVersions } from '../version/version.js';
import { checkVersionRange } from '../version/version-range.js';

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
