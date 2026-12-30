import type {
  DshAgentPresetRegistry,
  DshAgentPresetRow,
  DshHostContext,
} from '@dsh-workbench/shared/host-internal/base';
import type { DiyPresetDeclaration } from '@dsh-workbench/shared/host-internal/diy';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import { diyPresetSourcesOf, presetPluginsOf } from '@dsh-workbench/shared/host-internal/diy';
import type { WorkbenchDiyPresetsSnapshot } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { WORKBENCH_DIY_PRESETS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workbench-settings';

function brokenIdsOf(rows: readonly { readonly id: string; readonly broken?: string | undefined }[]): Set<string> {
  const broken = new Set<string>();
  for (const row of rows) {
    if (typeof row.broken === 'string' && row.broken.trim() !== '') broken.add(row.id);
  }
  return broken;
}

async function declarationOf(
  ctx: DshHostContext,
  registry: DshAgentPresetRegistry,
  row: DshAgentPresetRow,
): Promise<DiyPresetDeclaration> {
  const base = { id: row.id, name: row.name, description: row.description, order: row.order };
  try {
    return { ...base, plugins: presetPluginsOf(await registry.readDocument(row.id)) };
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-workbench] 读「${row.id}」的模式声明失败：${String(error)}`);
    return base;
  }
}

export async function offeredPresetIdsOf(
  ctx: DshHostContext,
  registry: DshAgentPresetRegistry,
): Promise<ReadonlySet<string> | undefined> {
  if (typeof registry.remoteExportList !== 'function') return undefined;
  try {
    const roster = await registry.remoteExportList();
    return new Set(roster.presets.map((row) => row.id));
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-workbench] 读官方可派模式名册失败：${String(error)}`);
    return undefined;
  }
}

export async function diyPresetSourcesSnapshotOf(ctx: DshHostContext): Promise<WorkbenchDiyPresetsSnapshot> {
  const registry = ctx.get('agentPresets') as DshAgentPresetRegistry | undefined;
  if (typeof registry?.readDocument !== 'function') return { ready: false, sources: [] };
  let rows: readonly DshAgentPresetRow[];
  try {
    rows = await registry.list();
  } catch (error) {
    ctx.logger?.warn?.(`[dsh-workbench] 读 dsh 的模式列表失败：${String(error)}`);
    return { ready: false, sources: [] };
  }
  const offered = await offeredPresetIdsOf(ctx, registry);
  const declarations: DiyPresetDeclaration[] = [];
  for (const row of rows) declarations.push(await declarationOf(ctx, registry, row));
  const broken = brokenIdsOf(rows);
  return {
    ready: true,
    sources: diyPresetSourcesOf(declarations).map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      usable: source.usable && !broken.has(source.id) && (offered === undefined || offered.has(source.id)),
    })),
  };
}

export function mountDiyPresetSources(options: {
  readonly ctx: DshHostContext;
  readonly routes: RouteTable;
}): void {
  options.routes[WORKBENCH_DIY_PRESETS_ROUTE] = async () => ({
    ok: true,
    ...(await diyPresetSourcesSnapshotOf(options.ctx)),
  });
}
