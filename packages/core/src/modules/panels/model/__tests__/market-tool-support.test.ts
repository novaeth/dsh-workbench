import { describe, expect, it } from 'vitest';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { describeInstall, describeWorkbenchUpdate } from '../market-routes/market-tool-support';

function changeOf(application: BundleChange['application']): BundleChange {
  return { application, stage: 'install', changed: application === 'applied', target: '@a/b' };
}

const module = { kind: 'module' as const, pkg: '@a/b', unit: 'b', version: '1.0.0' };

describe('安装结果的文案按 application 类别给', () => {
  it('overridden 不说安装失败', () => {
    const text = describeInstall('@a/b@1.0.0', module, { state: 'no-needs' }, changeOf('overridden'), 'p');
    expect(text).toContain('被更高层的声明覆盖，本次未生效');
    expect(text).not.toContain('安装失败');
  });

  it('failed 仍然说安装失败', () => {
    const text = describeInstall('@a/b@1.0.0', module, { state: 'no-needs' }, changeOf('failed'), 'p');
    expect(text).toContain('安装失败');
  });

  it('cancelled 说取消，不说安装失败', () => {
    const text = describeInstall('@a/b@1.0.0', module, { state: 'no-needs' }, changeOf('cancelled'), 'p');
    expect(text).toContain('安装已取消，未生效');
    expect(text).not.toContain('安装失败');
  });

  it('★ failed 缺 errorCode、packageResult.kind=network：宿主工具念同一张表里的网络文案', () => {
    const network: BundleChange = {
      ...changeOf('failed'),
      packageResult: { exitCode: 1, output: '', truncated: false, logPath: '', kind: 'network' },
    };
    const said = describeInstall('@a/b@1.0.0', module, { state: 'no-needs' }, network, 'p');

    expect(said).toContain('安装失败：网络连接失败');
    expect(said).not.toContain('failed');
    expect(describeWorkbenchUpdate(network)).toContain('更新失败：网络连接失败');
  });

  it('工作台更新的 overridden 不说已更新', () => {
    expect(describeWorkbenchUpdate(changeOf('overridden'))).toBe('被更高层的声明覆盖，本次未生效');
    expect(describeWorkbenchUpdate(changeOf('failed'))).toContain('更新失败');
  });
});
