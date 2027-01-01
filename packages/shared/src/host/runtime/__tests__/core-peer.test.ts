import { describe, expect, it } from 'vitest';
import { corePeerBlockOf, corePeerCompatOf, corePeerOfManifest, corePeerVerdictOf } from '../version/core-peer.js';

describe('core peer：从清单读范围', () => {
  it('读 peerDependencies 里的 @dsh-workbench/core', () => {
    expect(corePeerOfManifest({ peerDependencies: { '@dsh-workbench/core': '^1.6.0' } })).toBe('^1.6.0');
  });

  it('没有 peer、不是对象、不是字符串都给 undefined', () => {
    expect(corePeerOfManifest(undefined)).toBeUndefined();
    expect(corePeerOfManifest({})).toBeUndefined();
    expect(corePeerOfManifest({ peerDependencies: null })).toBeUndefined();
    expect(corePeerOfManifest({ peerDependencies: { '@dsh-workbench/core': 1 } })).toBeUndefined();
    expect(corePeerOfManifest({ peerDependencies: { '@dsh-workbench/core': '   ' } })).toBeUndefined();
  });
});

describe('core peer：判定', () => {
  it('满足 / 不满足 / 坏范围 / 没写 / 读不到运行版本', () => {
    expect(corePeerVerdictOf('^1.6.0', '1.6.1')).toBe('satisfied');
    expect(corePeerVerdictOf('^1.6.0', '1.5.9')).toBe('unsatisfied');
    expect(corePeerVerdictOf('nonsense', '1.5.9')).toBe('malformed');
    expect(corePeerVerdictOf(undefined, '1.5.9')).toBe('none');
    expect(corePeerVerdictOf('^1.6.0', undefined)).toBe('unknown');
  });

  it('★ 预发布工作台按 release 比较：与发现页同一条 checkVersionRange', () => {
    expect(corePeerVerdictOf('^1.6.0', '1.6.0-beta.1')).toBe('satisfied');
  });
});

describe('core peer：给最新版的阻断', () => {
  it('不满足 → needs-workbench，带要求与当前版本', () => {
    expect(corePeerBlockOf('^1.6.0', '1.5.9')).toEqual({
      kind: 'needs-workbench',
      requirements: { '@dsh-workbench/core': '^1.6.0' },
      runtimeVersion: '1.5.9',
    });
  });

  it('满足 / 没写 → 不拦', () => {
    expect(corePeerBlockOf('^1.6.0', '1.6.1')).toBeUndefined();
    expect(corePeerBlockOf(undefined, '1.5.9')).toBeUndefined();
  });

  it('坏范围 / 读不到运行版本 → 未验证，不假装兼容', () => {
    expect(corePeerBlockOf('nonsense', '1.5.9')).toEqual({ kind: 'unverified' });
    expect(corePeerBlockOf('^1.6.0', undefined)).toEqual({ kind: 'unverified' });
  });
});

describe('core peer：发现页兼容映射', () => {
  it('★ 同一条判定映射到 ok / incompatible / unknown', () => {
    expect(corePeerCompatOf('none')).toBe('ok');
    expect(corePeerCompatOf('satisfied')).toBe('ok');
    expect(corePeerCompatOf('unsatisfied')).toBe('incompatible');
    expect(corePeerCompatOf('malformed')).toBe('unknown');
    expect(corePeerCompatOf('unknown')).toBe('unknown');
  });
});
