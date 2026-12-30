import type { AdapterSet, PluginUnitsPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { declaredPluginCommandsOf } from '@dsh-workbench/shared/host-internal/adapters';
import { PANELS_SERVICE, PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import type { UnitRegistry } from '@/kernel/host/unit-registry';
import { portOf } from '@/kernel/host/host-ports';
import { warn } from '@/shared/api/host/host/host-args';

export function mountPluginTools(input: {
  readonly ctx: DshHostContext;
  readonly seam: unknown;
  readonly adapters: AdapterSet;
  readonly units: Pick<UnitRegistry, 'all' | 'registerPlugin'>;
  readonly routes: RouteTable;
  readonly profileDir: string | null;
  readonly unitsOfTool: () => ReadonlyMap<string, unknown>;
}): { touch(): void } | undefined {
  const { ctx, adapters, units, routes, profileDir } = input;
  if (input.seam === undefined || adapters.plugins === undefined) return undefined;
  const pluginTools: PluginUnitsPort = adapters.plugins.createUnits({
    registry: units,
    rows: () => portOf(ctx, PANELS_SERVICE)?.listPlugins(null) ?? [],
    declared: (plugin) => declaredPluginCommandsOf(adapters, profileDir).get(plugin) ?? new Set<string>(),
    toolNames: () => new Set(input.unitsOfTool().keys()),
    logger: ctx.logger,
  });
  const health = routes.health;
  routes.health = async (search) => ({
    ...((await health?.(search)) as Record<string, unknown>),
    pluginTools: pluginTools.report(),
  });
  ctx.effect(() => {
    void pluginTools.refresh().catch((error: unknown) => {
      warn(ctx, `探插件命令面时抛了错：${String(error)}`);
    });
    return () => pluginTools.dispose();
  }, `${PLUGIN_ID}: 已安装且显示在面板上的插件各合成一个单元（工具面照旧由面板那道闸收窄）`);
  ctx.effect(() => {
    const panels = portOf(ctx, PANELS_SERVICE);
    const off = panels?.subscribe(() => pluginTools.touch());
    return () => off?.();
  }, `${PLUGIN_ID}: 面板配置变化后重新探测插件命令面（安装 / 收起都在同一条链上）`);
  return { touch: () => pluginTools.touch() };
}
