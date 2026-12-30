import { describe, expect, it } from 'vitest';
import type { PackageRoute } from '@dsh-workbench/shared/host-internal/supply';
import type { BundleInstallOptions } from '../model/market-transaction/market-types';
import {
  routePlanOf,
  type RoutePlan,
  type RoutePlanMode,
} from '../model/market-routes/route-plan';

describe('路线裁决表：显式覆盖 → probe 结果 → 回退 bundle', () => {
  const cases: readonly {
    readonly why: string;
    readonly mode: RoutePlanMode;
    readonly probe?: PackageRoute;
    readonly options?: BundleInstallOptions;
    readonly spec?: string;
    readonly want: RoutePlan;
  }[] = [
    {
      why: '显式 route=module 盖过 probe，pkg 取 options.pkg',
      mode: 'install',
      probe: { kind: 'runtime-plugin', pkg: 'other' },
      options: { route: 'module', pkg: '@t/forced' },
      want: { kind: 'module', via: 'explicit', pkg: '@t/forced' },
    },
    {
      why: '显式 route=module 没给 pkg 就取 spec 的包名',
      mode: 'replace',
      options: { route: 'module' },
      spec: 'plain-pkg',
      want: { kind: 'module', via: 'explicit', pkg: 'plain-pkg' },
    },
    {
      why: '显式 route=bundle 不读 probe、不代传 pkgHint',
      mode: 'install',
      probe: { kind: 'dsh-module', pkg: '@t/mod' },
      options: { route: 'bundle', pkg: '@t/opt' },
      want: { kind: 'bundle', via: 'explicit', pkgHint: undefined },
    },
    {
      why: 'probe 没结论：两种模式都按 bundle，pkgHint 取 options.pkg',
      mode: 'install',
      options: { pkg: '@t/opt' },
      want: { kind: 'bundle', via: 'probe', pkgHint: '@t/opt' },
    },
    {
      why: 'probe 判组合包：两种模式都走 bundle 并带上 pkg',
      mode: 'replace',
      probe: { kind: 'dsh-bundle', pkg: '@t/bundle' },
      want: { kind: 'bundle', via: 'probe', pkgHint: '@t/bundle' },
    },
    {
      why: 'probe 判模块：安装走模块行',
      mode: 'install',
      probe: { kind: 'dsh-module', pkg: '@t/mod' },
      want: { kind: 'module', via: 'probe', pkg: '@t/mod' },
    },
    {
      why: 'probe 判模块：替换也走模块行',
      mode: 'replace',
      probe: { kind: 'dsh-module', pkg: '@t/mod' },
      want: { kind: 'module', via: 'probe', pkg: '@t/mod' },
    },
    {
      why: 'probe 判模块但没给 pkg：options.pkg 先于 spec 包名',
      mode: 'install',
      probe: { kind: 'dsh-module' },
      options: { pkg: '@t/opt' },
      want: { kind: 'module', via: 'probe', pkg: '@t/opt' },
    },
    {
      why: 'probe 判模块且哪里都没 pkg：退回 spec 包名',
      mode: 'replace',
      probe: { kind: 'dsh-module' },
      spec: 'plain-pkg',
      want: { kind: 'module', via: 'probe', pkg: 'plain-pkg' },
    },
    {
      why: 'probe 判啥都不是：安装明确拒绝',
      mode: 'install',
      probe: { kind: 'neither', pkg: '@t/none' },
      want: { kind: 'refuse', pkg: '@t/none' },
    },
    {
      why: 'probe 判啥都不是且没 pkg：安装拒绝时用 spec 包名',
      mode: 'install',
      probe: { kind: 'neither' },
      spec: 'plain-pkg',
      want: { kind: 'refuse', pkg: 'plain-pkg' },
    },
    {
      why: 'probe 判啥都不是：替换仍照旧回落 bundle',
      mode: 'replace',
      probe: { kind: 'neither', pkg: '@t/none' },
      want: { kind: 'bundle', via: 'probe', pkgHint: '@t/none' },
    },
    {
      why: 'probe 判运行时插件：安装走插件分支并带 pluginName',
      mode: 'install',
      probe: { kind: 'runtime-plugin', pkg: '@t/plug', pluginName: 'demo' },
      want: { kind: 'plugin', pkg: '@t/plug', pluginName: 'demo' },
    },
    {
      why: 'probe 判运行时插件且没 pkg：安装用 spec 包名',
      mode: 'install',
      probe: { kind: 'runtime-plugin', pluginName: 'demo' },
      spec: 'plain-pkg',
      want: { kind: 'plugin', pkg: 'plain-pkg', pluginName: 'demo' },
    },
    {
      why: 'probe 判运行时插件：替换照旧回落 bundle 并带 pkgHint',
      mode: 'replace',
      probe: { kind: 'runtime-plugin', pkg: '@t/plug', pluginName: 'demo' },
      want: { kind: 'bundle', via: 'probe', pkgHint: '@t/plug' },
    },
  ];

  for (const one of cases) {
    it(one.why, () => {
      expect(routePlanOf(one.mode, one.probe, one.spec ?? '@t/default@1.0.0', one.options)).toEqual(one.want);
    });
  }
});

