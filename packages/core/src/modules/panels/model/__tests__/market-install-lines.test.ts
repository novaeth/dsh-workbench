import { describe, expect, it } from 'vitest';
import { moduleInstallLine, profileInstallLine } from '../market-transaction/market-install-lines';

describe('市场安装命令行', () => {
  it('模块安装带 spec、save-exact 与 registry', () => {
    const line = moduleInstallLine({ spec: '@scope/pkg@1.2.3', profileDir: '/tmp/profile', registry: 'https://registry.example' });

    expect(line).toContain('add --dir');
    expect(line).toContain('@scope/pkg@1.2.3');
    expect(line).toContain('--save-exact');
    expect(line).toContain('--registry');
  });

  it('没给 registry 时不拼 --registry', () => {
    expect(moduleInstallLine({ spec: 'pkg@1.0.0', profileDir: '/tmp/profile' })).not.toContain('--registry');
  });

  it('profile 安装用 frozen-lockfile', () => {
    expect(profileInstallLine('/tmp/profile')).toContain('--frozen-lockfile');
  });
});
