import type { DshAgentPresetRegistry, DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { PresetRosterProblem } from '@dsh-workbench/shared/host-internal/diy';
import { presetRosterOf } from '@dsh-workbench/shared/host-internal/diy';
import type { RouteTable } from '@dsh-workbench/shared/host-internal/runtime';
import type { WorkbenchDiyPresetsSnapshot } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { WORKBENCH_DIY_PRESETS_ROUTE } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export function warnDiyPresetProblem(
  ctx: Pick<DshHostContext, 'logger'>,
  problem: PresetRosterProblem,
  scope: 'snapshot' | 'alternate',
): void {
  if (problem.kind === 'missing' && problem.stage === 'offered') return;
  const detail = problem.detail;
  if (problem.stage === 'list') {
    const text = scope === 'alternate' ? '读模式声明名册失败' : '读 dsh 的模式列表失败';
    hostLogOf(ctx).warn(`${text}：${detail}`);
    return;
  }
  if (problem.stage === 'offered') {
    hostLogOf(ctx).warn(`读官方可派模式名册失败：${detail}`);
    return;
  }
  const text =
    scope === 'alternate'
      ? `读模式「${problem.id ?? ''}」声明失败`
      : `读「${problem.id ?? ''}」的模式声明失败`;
  hostLogOf(ctx).warn(`${text}：${detail}`);
}

export async function diyPresetSourcesSnapshotOf(ctx: DshHostContext): Promise<WorkbenchDiyPresetsSnapshot> {
  const registry = ctx.get('agentPresets') as DshAgentPresetRegistry | undefined;
  if (typeof registry?.readDocument !== 'function') return { ready: false, sources: [] };
  const roster = await presetRosterOf(registry, { useOffered: true, includeIneligible: true });
  for (const problem of roster.problems) warnDiyPresetProblem(ctx, problem, 'snapshot');
  if (!roster.ok) return { ready: false, sources: [] };
  return {
    ready: true,
    sources: roster.sources.map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      usable: source.usable,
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
