import type { UnitManifest } from '@dsh-workbench/shared';
import { needIdOf, needsOf, supplyNeedsOf } from '@dsh-workbench/shared/host-internal';
import type { PluginLedgerEntry, ToolScopeContext } from '@dsh-workbench/shared/host-internal';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import type { ScopeBoards } from '../config';
import { resolveScope } from '../config';
import { foreignDomainText } from '../diy-record/diy-record';
import { findDependency } from '../market-transaction/market-dependency';
import { absentScreenReason, diyManageAbsentReason, offBoardReason, packClosedReason } from '../tools/closed-tool';
import type { PackEntry } from '../tools/toolbox';
import type { PublishPreviewLookup } from '../tools/tool-descriptor';

export interface ToolDenySets {
  readonly packs: readonly string[];
  readonly hiddenUnitOf: ReadonlyMap<string, string>;
  readonly screen: ReadonlySet<string>;
}

function visibleOf(manifest: UnitManifest, boards: ScopeBoards, owned: ReadonlySet<string>): boolean {
  return owned.has(manifest.id) || resolveScope({ id: manifest.id, boards });
}

export function visibleUnitsOf(input: {
  readonly manifests: readonly UnitManifest[];
  readonly boards: ScopeBoards;
  readonly owned: ReadonlySet<string>;
}): ReadonlySet<string> {
  return new Set(
    input.manifests
      .filter((manifest) => visibleOf(manifest, input.boards, input.owned))
      .map((manifest) => manifest.id),
  );
}

export function affectedUnitsOf(
  manifests: readonly UnitManifest[],
  request: { readonly id?: string | undefined; readonly unit?: string | undefined },
): readonly string[] {
  if (request.id !== undefined) {
    const target = findDependency(manifests, request.id);
    return target === undefined ? [] : target.declarers.map((manifest) => manifest.id);
  }
  const unit = request.unit ?? '';
  const manifest = manifests.find((item) => item.id === unit);
  if (manifest === undefined) return [];
  const ids = new Set(needsOf(manifest).map((need) => needIdOf(need)));
  const sharing = manifests.filter(
    (item) => item.id !== unit && needsOf(item).some((need) => ids.has(needIdOf(need))),
  );
  return [...new Set([unit, ...sharing.map((item) => item.id)])];
}

export function moduleManifestsOf(input: {
  readonly manifests: readonly UnitManifest[];
  readonly installable?: readonly string[] | undefined;
}): readonly UnitManifest[] {
  if (input.installable === undefined) {
    return input.manifests.filter((manifest) => supplyNeedsOf(manifest).length > 0);
  }
  const ids = new Set(input.installable);
  return input.manifests.filter((manifest) => ids.has(manifest.id));
}

export function hiddenUnitToolsOf(input: {
  readonly manifests: readonly UnitManifest[];
  readonly boards: ScopeBoards;
  readonly owned: ReadonlySet<string>;
}): ReadonlyMap<string, string> {
  const hiddenUnitOf = new Map<string, string>();
  for (const manifest of input.manifests) {
    if (visibleOf(manifest, input.boards, input.owned)) continue;
    for (const tool of manifest.tools) hiddenUnitOf.set(tool.name, manifest.id);
  }
  return hiddenUnitOf;
}

export function denyReasonOf(input: {
  readonly tool: string;
  readonly context: ToolScopeContext;
  readonly sets: ToolDenySets;
  readonly closedPackOf: (tool: string, context: ToolScopeContext) => PackEntry | undefined;
}): string | undefined {
  if (input.sets.screen.has(input.tool)) return absentScreenReason(input.tool);
  const diy = input.context.preset === DIY_PRESET_ID;
  const unit = input.sets.hiddenUnitOf.get(input.tool);
  if (unit !== undefined) return offBoardReason(input.tool, unit, diy);
  const pack = input.closedPackOf(input.tool, input.context);
  if (pack === undefined) return undefined;
  if (diy && pack.id === 'manage') return diyManageAbsentReason(input.tool);
  return packClosedReason(input.tool, pack);
}

export function publishApprovalOf(
  input: {
    readonly root: string | null;
    readonly unit: string;
    readonly author?: string | undefined;
    readonly source?: string | undefined;
  },
  deps: {
    readonly previewOf: (
      root: string,
      unit: string,
      options: { readonly author?: string | undefined; readonly source?: string | undefined },
    ) => PublishPreview | null;
  },
): PublishPreviewLookup {
  if (input.root === null) {
    return { ok: false, reason: '读不到这条会话的登记工作区，发布不会进行。先在左栏选中这个项目再重试；发布只会写当前工作区。' };
  }
  const preview = deps.previewOf(input.root, input.unit, { author: input.author, source: input.source });
  if (preview === null) {
    return {
      ok: false,
      reason:
        `当前工作区（${input.root}）里没有模块「${input.unit}」，发布不会进行。` +
        '先用 workbench_diy_status 确认工作区与模块标识；模块在别的项目里，就切到那个项目再发。',
    };
  }
  return { ok: true, preview };
}

export function moduleDenyReasonOf(input: {
  readonly unit: string;
  readonly moduleIds: readonly string[];
  readonly profileUnits: () => readonly string[];
}): string | undefined {
  if (input.moduleIds.includes(input.unit)) return undefined;
  if (input.profileUnits().includes(input.unit)) return undefined;
  return `没有这个模块：${input.unit}（可用：${input.moduleIds.join(', ') || '（空）'}）`;
}

export function pluginDenyReasonOf(input: {
  readonly name: string;
  readonly updating: boolean;
  readonly entry: PluginLedgerEntry | undefined;
  readonly known: () => readonly string[];
  readonly registry: string | undefined;
}): string | undefined {
  if (input.entry === undefined) {
    return `插件记录中没有「${input.name}」（包名与插件名均可）；已安装插件：${input.known().join('、') || '（空）'}`;
  }
  if (input.updating && (input.entry.local === true || input.registry === undefined)) {
    return `「${input.entry.package}」从本地安装，没有可查询的新版本。`;
  }
  return undefined;
}

export function recordUrlDenyReasonOf(input: {
  readonly unit: string;
  readonly url: string;
  readonly units: readonly { readonly unit: string; readonly dir: string }[];
  readonly designOf: (dir: string) => unknown;
}): string | undefined {
  const found = input.units.find((one) => one.unit === input.unit);
  if (found === undefined || found.dir === '') return undefined;
  const foreign = foreignDomainText(input.designOf(found.dir), input.url);
  return foreign === '' ? undefined : foreign;
}
