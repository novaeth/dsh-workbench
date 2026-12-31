import { describe, expect, it } from 'vitest';
import { bridgeFixOf } from '../bridge.js';

describe('bridgeFixOf：按共享全序的主诉给命令', () => {
  it('单个问题各自给命令；没有可修命令的不给', () => {
    expect(bridgeFixOf('opencli', ['daemon-stale'], 'linux')).toBe("'opencli' daemon stop && 'opencli' daemon restart");
    expect(bridgeFixOf('opencli', ['profile-stale'], 'linux')).toBe("'opencli' profile list");
    expect(bridgeFixOf('opencli', ['profile'], 'linux')).toBe("'opencli' profile list");
    expect(bridgeFixOf('opencli', ['daemon'], 'linux')).toBe("'opencli' daemon restart");
    expect(bridgeFixOf('opencli', ['extension'], 'linux')).toBeUndefined();
    expect(bridgeFixOf('opencli', ['extension-incompatible'], 'linux')).toBeUndefined();
    expect(bridgeFixOf('opencli', ['unknown'], 'linux')).toBeUndefined();
    expect(bridgeFixOf('opencli', [], 'linux')).toBeUndefined();
  });

  it('★ 冲突组合按全序取主诉：daemon 先于 profile，profile 先于 profile-stale', () => {
    expect(bridgeFixOf('opencli', ['profile', 'daemon'], 'linux')).toBe("'opencli' daemon restart");
    expect(bridgeFixOf('opencli', ['profile-stale', 'daemon'], 'linux')).toBe("'opencli' daemon restart");
    expect(bridgeFixOf('opencli', ['profile-stale', 'profile'], 'linux')).toBe("'opencli' profile list");
    expect(bridgeFixOf('opencli', ['daemon', 'daemon-stale'], 'linux')).toBe(
      "'opencli' daemon stop && 'opencli' daemon restart",
    );
  });

  it('Windows 下命令按平台引号规则包起来', () => {
    expect(bridgeFixOf('opencli', ['daemon'], 'win32')).toBe("'opencli' daemon restart");
  });
});
