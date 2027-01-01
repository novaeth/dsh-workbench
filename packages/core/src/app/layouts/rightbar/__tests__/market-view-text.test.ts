import { describe, expect, it } from 'vitest';
import { extensionNeedOf, fakeNpmSource, manifestOf } from '@dsh-workbench/shared/testing';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { marketRows } from '../../market/market-rows/market-rows';
import {
  actionLabelKey,
  depsOnlyInstall,
  MARKET_PROGRESS_KEY,
  progressKeyOf,
  toastKeyOf,
  verbOfAction,
} from '../../market/market-state/market-action-spec';
import { toastTextOf } from '../../market/market-rows/market-view-text';

const NEED = extensionNeedOf('demo', { commands: ['x'], sources: [fakeNpmSource] });

const unit = manifestOf({ id: 'argocd', needs: [NEED] });

describe('安装按钮怎么说：装模块还是装依赖', () => {
  it('★ 本机已经有了（本地 / 已装版本）→ 「安装依赖」，不写「安装」', () => {
    const local = marketRows([unit], {}, { argocd: { installed: '1.1.9', local: true, pkg: '@a/argocd' } })[0];
    const installed = marketRows([unit], {}, { argocd: { installed: '1.1.9', pkg: '@a/argocd' } })[0];

    expect(actionLabelKey(local, 'install')).toBe('panels.market.installDeps');
    expect(actionLabelKey(installed, 'install')).toBe('panels.market.installDeps');
    expect(progressKeyOf(local, 'install')).toBe('panels.market.installingDeps');
    expect(verbOfAction(local, 'install')).toBe('install-deps');
    expect(verbOfAction(installed, 'install')).toBe('install-deps');
  });

  it('★ 同一个「安装」动作，装模块与装依赖在 journal 里是两个 kind，进度文案才对得上', () => {
    expect(MARKET_PROGRESS_KEY['installing-deps']).toBe('panels.market.installingDeps');
    expect(MARKET_PROGRESS_KEY.installing).toBe('panels.market.installing');
  });

  it('★ 取消提醒的进度统一说「正在取消提醒…」，不再用进行中', () => {
    expect(progressKeyOf(undefined, 'dismiss-followup')).toBe('panels.market.dismissing');
    expect(MARKET_PROGRESS_KEY.dismissing).toBe('panels.market.dismissing');
  });

  it('本机还没有这个模块 → 照旧说「安装」', () => {
    const row = marketRows([unit], {})[0];

    expect(actionLabelKey(row, 'install')).toBe('panels.market.install');
    expect(progressKeyOf(row, 'install')).toBe('panels.market.installing');
    expect(verbOfAction(row, 'install')).toBe('install');
  });

  it('★ 「安装依赖」钮跟「更新依赖」同一套黄色：靠动作语义判，不靠动作名', () => {
    const installed = marketRows([unit], {}, { argocd: { installed: '1.1.9', pkg: '@a/argocd' } })[0];

    expect(depsOnlyInstall(installed, 'install')).toBe(true);
    expect(depsOnlyInstall(marketRows([unit], {})[0], 'install')).toBe(false);
    expect(depsOnlyInstall(installed, 'update')).toBe(false);
  });

  it('terminal 结算后的 toast 文案按动作分', () => {
    const t = ((key: string, params?: Record<string, string>) =>
      params === undefined ? key : `${key}:${params.name ?? params.host ?? ''}`) as never;
    expect(toastTextOf('uninstall', 'ArgoCD', t)).toBe('panels.market.toastUninstalled:ArgoCD');
    expect(toastTextOf('install', 'ArgoCD', t)).toBe('panels.market.toastInstalled:ArgoCD');
    expect(toastTextOf('install-version', 'ArgoCD', t)).toBe('panels.market.toastUpdated:ArgoCD');
    expect(toastTextOf('update', 'ArgoCD', t)).toBe('panels.market.toastDepsUpdated:ArgoCD');
    expect(toastTextOf('update-dependency', 'ArgoCD', t)).toBe('panels.market.toastDepsUpdated:ArgoCD');
    expect(toastTextOf('update-bundle', 'ArgoCD', t)).toBe('panels.market.toastUpdated:ArgoCD');
    expect(toastTextOf('update-plugin', '@acme/notes', t)).toBe('panels.market.toastUpdated:@acme/notes');
    expect(toastTextOf('update-workbench', 'Workbench', t)).toBe('panels.market.toastWorkbenchUpdated:dsh');

    expect(toastTextOf('dismiss-followup', 'x', t)).toBeUndefined();
    expect(toastTextOf('ask-agent', 'x', t)).toBeUndefined();
  });

  it('★ 按钮说「重新安装」时，成功 toast 也说「已重新安装」', () => {
    const t = ((key: string, params?: Record<string, string>) =>
      params === undefined ? key : `${key}:${params.name ?? ''}`) as never;
    const drift = marketRows([unit], {}, { argocd: { installed: '1.1.9', declared: '1.1.12', pkg: '@a/argocd' } })[0];
    const depsInstall = marketRows([unit], {}, { argocd: { installed: '1.1.9', pkg: '@a/argocd' } })[0];

    expect(actionLabelKey(drift, 'install-version')).toBe('panels.market.reinstall');
    expect(toastKeyOf(drift, 'install-version')).toBe('panels.market.toastReinstalled');
    expect(toastTextOf('install-version', 'argocd', t, undefined, toastKeyOf(drift, 'install-version'))).toBe(
      'panels.market.toastReinstalled:argocd',
    );
    expect(toastKeyOf(depsInstall, 'install')).toBe('panels.market.toastDepsInstalled');
    expect(toastTextOf('install', 'argocd', t, undefined, toastKeyOf(depsInstall, 'install'))).toBe(
      'panels.market.toastDepsInstalled:argocd',
    );
    expect(toastKeyOf(drift, 'update-bundle')).toBe('panels.market.toastUpdated');
    expect(toastKeyOf(undefined, 'update-workbench')).toBe('panels.market.toastWorkbenchUpdated');
  });

  it('update 是依赖更新，统一说「更新依赖」', () => {
    const row = marketRows([unit], {}, { argocd: { installed: '1.1.9', pkg: '@a/argocd' } })[0];

    expect(actionLabelKey(row, 'update')).toBe('panels.market.updateDeps');
  });

  it('★ 缺命令：有命令叫「更新依赖」，没有命令叫「复制给 agent」', () => {
    const need = {
      id: 'extension:demo',
      kind: 'extension' as const,
      name: 'demo',
      status: 'outdated' as const,
      detail: '缺 1 条命令',
      missing: ['x'],
    };
    const withCommand = {
      argocd: {
        unit: 'argocd',
        status: 'outdated' as const,
        needs: [{ ...need, command: 'opencli plugin update demo' }],
      },
    } satisfies CapabilityMap;
    const withoutCommand = {
      argocd: { unit: 'argocd', status: 'outdated' as const, needs: [need] },
    } satisfies CapabilityMap;

    const repaired = marketRows([unit], withCommand)[0];
    expect(repaired?.noticeKey).toBe('panels.market.notice.missingCommand');
    expect(actionLabelKey(repaired, 'update-dependency')).toBe('panels.market.updateDeps');
    expect(repaired?.dependencyIds).toEqual(['extension:demo']);
    expect(progressKeyOf(repaired, 'update-dependency')).toBe('panels.market.updatingDeps');

    const handoff = marketRows([unit], withoutCommand)[0];
    expect(handoff?.actions).toContain('ask-agent');
    expect(actionLabelKey(handoff, 'ask-agent')).toBe('askAgent.copy');

    const newer = marketRows([unit], {}, { argocd: { installed: '1.1.9', pkg: '@a/argocd' } })[0];
    expect(actionLabelKey(newer, 'update-dependency')).toBe('panels.market.updateDeps');
  });

  it('★ 发布产物装的命令旧了：没有 shell 命令也叫「更新依赖」，id 是 bin:<名字>', () => {
    const capabilities = {
      argocd: {
        unit: 'argocd',
        status: 'outdated' as const,
        needs: [
          {
            id: 'bin:gh',
            kind: 'bin' as const,
            name: 'gh',
            status: 'outdated' as const,
            detail: '装的 2.106.0，源上最新 2.107.0',
            installed: '2.106.0',
            latest: '2.107.0',
            release: true as const,
          },
        ],
      },
    } satisfies CapabilityMap;

    const row = marketRows([unit], capabilities)[0];

    expect(actionLabelKey(row, 'update-dependency')).toBe('panels.market.updateDeps');
    expect(row?.dependencyIds).toEqual(['bin:gh']);
  });
});
