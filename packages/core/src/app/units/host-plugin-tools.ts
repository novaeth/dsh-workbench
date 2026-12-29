import type {
  AdapterSet,
  DshHostContext,
  PluginRowsSource,
  PluginUnitsPort,
  RouteTable,
} from '@dsh-workbench/shared/host-internal';
import { PANELS_SERVICE, PLUGIN_ID, declaredPluginCommandsOf } from '@dsh-workbench/shared/host-internal';
import type { UnitRegistry } from '@/kernel/host/unit-registry';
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
  if (input.seam === undefined) return undefined;
  const pluginTools: PluginUnitsPort = adapters.plugins.createUnits({
    registry: units,
    rows: () => (ctx.get(PANELS_SERVICE) as PluginRowsSource | undefined)?.listPlugins(null) ?? [],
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
    const panels = ctx.get(PANELS_SERVICE) as
      | (PluginRowsSource & { subscribe?(listener: () => void): () => void })
      | undefined;
    const off = panels?.subscribe?.(() => pluginTools.touch());
    return () => off?.();
  }, `${PLUGIN_ID}: 面板配置变化后重新探测插件命令面（安装 / 收起都在同一条链上）`);
  return { touch: () => pluginTools.touch() };
}
