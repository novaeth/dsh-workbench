import { describe, expect, it, vi } from 'vitest';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { noteInstalled } from '../market-transaction/market-install-finish';
import type { BundleInstallOutcome } from '../market-transaction/market-types';

const MODULE: InstalledModule = {
  kind: 'module',
  pkg: '@acme/module-gitops',
  unit: 'gitops',
  version: '1.1.8',
};

const NOT_MODULE: InstalledModule = { kind: 'not-module', pkg: '@acme/module-gitops' };
const UNKNOWN: InstalledModule = { kind: 'unknown', pkg: '@acme/module-gitops' };

const change = (over: Partial<BundleChange> = {}): BundleChange => ({
  application: 'applied',
  stage: 'install',
  changed: true,
  target: '@acme/module-gitops',
  ...over,
});

const outcome = (
  over: { readonly change?: Partial<BundleChange>; readonly module?: InstalledModule } = {},
): BundleInstallOutcome => ({
  change: change(over.change),
  module: over.module ?? MODULE,
  supply: { state: 'no-needs' },
});

const loggerOf = () => ({ info: vi.fn() });

describe('市场装完一个模块包之后', () => {
  it('★ 装成（applied）→ 收回放手，把那个单元交回去', () => {
    const onInstalled = vi.fn();

    noteInstalled(outcome(), { onInstalled });

    expect(onInstalled).toHaveBeenCalledWith('gitops');
  });

  it('★ 要重启才生效的也算装成，并把重启理由写进日志', () => {
    const onInstalled = vi.fn();
    const logger = loggerOf();

    noteInstalled(outcome({ change: { application: 'restart-required', restartReason: 'host-module' } }), {
      onInstalled,
      logger,
    });

    expect(onInstalled).toHaveBeenCalledWith('gitops');
    expect(String(logger.info.mock.calls[0]?.[0])).toContain('module-gitops');
  });

  it('没装成（失败 / 取消）→ 不收回放手，也不写重启日志', () => {
    for (const application of ['failed', 'cancelled'] as const) {
      const onInstalled = vi.fn();
      const logger = loggerOf();

      noteInstalled(outcome({ change: { application } }), { onInstalled, logger });

      expect(onInstalled).not.toHaveBeenCalled();
      expect(logger.info).not.toHaveBeenCalled();
    }
  });

  it('装进来的不是工作台模块（插件 / 看不懂）→ 没有单元可收回', () => {
    for (const module of [NOT_MODULE, UNKNOWN]) {
      const onInstalled = vi.fn();

      noteInstalled(outcome({ module }), { onInstalled });

      expect(onInstalled).not.toHaveBeenCalled();
    }
  });

  it('没给收回放手的回调也照跑（不抛）', () => {
    expect(() => noteInstalled(outcome(), {})).not.toThrow();
  });
});
