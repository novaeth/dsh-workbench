import { describe, expect, it, vi } from 'vitest';
import type { Need, NeedState } from '@dsh-workbench/shared';
import type { InstalledModule } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { WorkbenchDataError } from '@dsh-workbench/shared/host-internal/data';
import { createSupplyAfter } from '../model/market-transaction/market-install-finish';
import { supplyStepError } from '../model/market-transaction/market-install-error';
import type { MarketEntry } from '../model/market-transaction/market-types';

const module: InstalledModule = { kind: 'module', pkg: '@t/module-a', unit: 'a', version: '1.0.0' };

const extension: Need = { kind: 'extension', runtime: 'opencli', name: 'demo', purpose: '测试' };

const lib: Need = { kind: 'lib', name: 'opencli-workflow', version: '1.0.0', purpose: '跑工作流' };

const needState = (kind: NeedState['kind'], name: string, extra: Partial<NeedState> = {}): NeedState => ({
  id: `${kind}:${name}`,
  kind,
  name,
  status: 'missing',
  detail: '假探测',
  ...extra,
});

const entry: MarketEntry = {
  unit: 'a',
  titleKey: 'a',
  needs: [extension],
  capability: { unit: 'a', status: 'ok', needs: [] },
};

function change(application: BundleChange['application']): BundleChange {
  return { application, stage: 'install', changed: true, target: '@t/module-a' };
}

describe('装完之后补依赖：失败要带上「待批的构建脚本」', () => {
  it('不是模块 / 没声明依赖 → 不装', async () => {
    const install = vi.fn(async () => entry);
    const declared = createSupplyAfter({ declaredNeeds: () => [extension], install });
    const none = createSupplyAfter({ declaredNeeds: () => [], install });

    expect(await declared({ kind: 'unknown', pkg: '@t/x' }, change('applied'))).toEqual({ state: 'not-a-module' });
    expect(await none(module, change('applied'))).toEqual({ state: 'no-needs' });
    expect(install).not.toHaveBeenCalled();
  });

  it('★ 只声明了二进制依赖也算有依赖：照样进入补装流程', async () => {
    const tool: Need = {
      kind: 'bin',
      name: 'tool',
      purpose: '测试',
      install: { kind: 'release', repo: 'acme/tool', version: '1.0.0', assets: { macos: 'x' }, bin: 'tool' },
    };
    const install = vi.fn(async () => entry);
    const after = createSupplyAfter({ declaredNeeds: () => [tool], install });

    expect(await after(module, change('applied'))).toEqual({ state: 'installed', entry });
    expect(install).toHaveBeenCalledWith('a', undefined, [tool]);
  });

  it('读不到声明：要重启就说 pending-restart，否则 no-needs', async () => {
    const after = createSupplyAfter({ declaredNeeds: () => undefined, install: async () => entry });

    expect(await after(module, change('restart-required'))).toEqual({ state: 'pending-restart' });
    expect(await after(module, change('applied'))).toEqual({ state: 'no-needs' });
  });

  it('★ 盘上新清单多了一条：按盘上那份补，旧的内存清单不顶事', async () => {
    const coding: Need = { kind: 'extension', runtime: 'opencli', name: 'coding', purpose: '测试' };
    const codingEntry: MarketEntry = { unit: 'a', titleKey: 'a', needs: [coding], capability: { unit: 'a', status: 'ok', needs: [] } };
    const install = vi.fn(async () => codingEntry);
    const after = createSupplyAfter({
      declaredNeeds: () => [],
      declaredOnDisk: () => [coding],
      install,
    });

    expect(await after(module, change('applied'))).toEqual({ state: 'installed', entry: codingEntry });
    expect(install).toHaveBeenCalledWith('a', undefined, [coding]);
  });

  it('盘上读不到声明 → 退回内存里那份', async () => {
    const after = createSupplyAfter({
      declaredNeeds: () => [extension],
      declaredOnDisk: () => undefined,
      install: async () => entry,
    });

    expect(await after(module, change('applied'))).toEqual({ state: 'installed', entry });
  });

  it('装着 → installed；被构建脚本拦下 → failed 且带 pendingBuilds', async () => {
    const installed = createSupplyAfter({ declaredNeeds: () => [extension], install: async () => entry });
    expect(await installed(module, change('applied'))).toEqual({ state: 'installed', entry });

    const blocked = createSupplyAfter({
      declaredNeeds: () => [extension],
      install: async () => {
        throw new WorkbenchDataError('build-blocked', 'Ignored build scripts', {
          pendingBuilds: ['@jackwener/opencli'],
        });
      },
    });
    expect(await blocked(module, change('applied'))).toEqual({
      state: 'failed',
      reason: 'Ignored build scripts',
      pendingBuilds: ['@jackwener/opencli'],
    });
  });

  it('别的失败照旧只说原因（不冒充待批）', async () => {
    const after = createSupplyAfter({
      declaredNeeds: () => [extension],
      install: async () => {
        throw new Error('（退出码 1）：EACCES');
      },
    });

    expect(await after(module, change('applied'))).toEqual({ state: 'failed', reason: '（退出码 1）：EACCES' });
  });

  it('★ 逐条装依赖的结构化失败：带失败依赖、未尝试必需依赖与类别', async () => {
    const failed = needState('lib', 'opencli-workflow', { command: 'pnpm add opencli-workflow' });
    const next = needState('extension', 'demo', { command: 'opencli plugin install demo' });
    const optional = needState('extension', 'extra', { required: false });
    const error = supplyStepError(new Error('（退出码 1）：EACCES'), failed, [next, optional], [lib, extension], true);
    const after = createSupplyAfter({
      declaredNeeds: () => [lib, extension],
      install: async () => {
        throw error;
      },
    });

    expect(await after(module, change('applied'))).toEqual({
      state: 'failed',
      reason: '（退出码 1）：EACCES',
      need: { kind: 'lib', name: 'opencli-workflow' },
      remaining: [{ kind: 'extension', name: 'demo' }],
      cause: 'command-failed',
    });
  });

  it('★ 构建脚本待批：结构化类别是 build-blocked，pendingBuilds 照样带出', async () => {
    const failed = needState('lib', 'opencli-workflow', { command: 'pnpm add opencli-workflow' });
    const blocked = new WorkbenchDataError('build-blocked', 'Ignored build scripts', {
      pendingBuilds: ['sharp'],
    });
    const error = supplyStepError(blocked, failed, [], [lib, extension], true);
    const after = createSupplyAfter({
      declaredNeeds: () => [lib, extension],
      install: async () => {
        throw error;
      },
    });

    expect(await after(module, change('applied'))).toEqual({
      state: 'failed',
      reason: 'Ignored build scripts',
      pendingBuilds: ['sharp'],
      need: { kind: 'lib', name: 'opencli-workflow' },
      remaining: [],
      cause: 'build-blocked',
    });
  });
});
