import semver from 'semver';
import { describe, expect, it } from 'vitest';
import { versionFloorVerdictOf } from '../version-order.js';

const FLOORS = ['>=0.2.1-alpha.4', '>=0.2.1', '>=0.9.0', '>=0.11.0', '>=0.2.1-alpha', '>=0.2.1-beta.2', '>=0.2.1-alpha.2'];

const VERSIONS = [
  '0.2.1-alpha.4',
  '0.2.1-alpha.3',
  '0.2.1-alpha.10',
  '0.2.1',
  '0.2.1-beta',
  '0.2.1-alpha',
  '0.2.1-alpha.2.1',
  '0.2.1-beta.2',
  '0.2.2-alpha',
  '0.2.0',
  '0.11.0',
  '0.9.9',
  '0.2.2+build',
  '0.2.2-rc.1+build.5',
  '1.0.0',
];

describe('versionFloorVerdictOf · 版本 ≥ 下限（includePrerelease 口径）', () => {
  it('预发布低于正式；预发布段按数值比、多一段更大', () => {
    expect(versionFloorVerdictOf('>=0.2.1-alpha.4', '0.2.1-alpha.4')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.2.1-alpha.4', '0.2.1-alpha.3')).toBe('unsatisfied');
    expect(versionFloorVerdictOf('>=0.2.1-alpha.4', '0.2.1-alpha.10')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.2.1-alpha.4', '0.2.1')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.2.1', '0.2.1-alpha.4')).toBe('unsatisfied');
    expect(versionFloorVerdictOf('>=0.2.1-alpha', '0.2.1-beta')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.2.1-beta.2', '0.2.1-beta')).toBe('unsatisfied');
    expect(versionFloorVerdictOf('>=0.2.1-alpha.2', '0.2.1-alpha.2.1')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.9.0', '0.11.0')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.11.0', '0.9.9')).toBe('unsatisfied');
  });

  it('与 semver 的 >= 下限（includePrerelease）逐对一致', () => {
    for (const floor of FLOORS) {
      for (const version of VERSIONS) {
        const oracle = semver.satisfies(version, floor, { includePrerelease: true }) ? 'satisfied' : 'unsatisfied';
        expect(versionFloorVerdictOf(floor, version), `${version} ${floor}`).toBe(oracle);
      }
    }
  });

  it('认不出的下限或版本给 malformed', () => {
    expect(versionFloorVerdictOf('', '0.2.1')).toBe('malformed');
    expect(versionFloorVerdictOf('^0.2.1', '0.2.0')).toBe('malformed');
    expect(versionFloorVerdictOf('>=0.2.1 <0.3.0', '0.2.5')).toBe('malformed');
    expect(versionFloorVerdictOf('>=0.02.1', '0.3.0')).toBe('malformed');
    expect(versionFloorVerdictOf('>=0.2.1', 'dev')).toBe('malformed');
    expect(versionFloorVerdictOf('>=0.2.1', undefined)).toBe('malformed');
    expect(versionFloorVerdictOf(undefined, '0.2.1')).toBe('malformed');
  });

  it('前后空白与 v 前缀与 semver 同读', () => {
    expect(versionFloorVerdictOf(' >=0.2.1 ', ' v0.2.2 ')).toBe('satisfied');
    expect(versionFloorVerdictOf('>=0.2.1', 'v0.2.1')).toBe('satisfied');
  });
});
