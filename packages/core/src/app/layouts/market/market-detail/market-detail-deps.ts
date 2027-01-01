import { NEED_KIND_SPECS } from '@dsh-workbench/shared';
import type { Need, NeedState, UnitCapability, UnitManifest } from '@dsh-workbench/shared';
import { needIdOf } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';

export interface DetailDependency {
  readonly kind: NeedState['kind'];
  readonly name: string;
  readonly status: NeedState['status'];
  readonly installed?: string;
  readonly latest?: string;
  readonly command?: string;
  readonly optional?: boolean;
}

export function detailDependenciesOf(
  capability: UnitCapability | undefined,
  declared: readonly Need[] = [],
): readonly DetailDependency[] {
  if (capability === undefined) return [];
  const optional = new Set(
    declared.filter((need) => need.required === false).map((need) => needIdOf(need)),
  );
  return capability.needs.map((need) => ({
    kind: need.kind,
    name: need.name,
    status: need.status,
    ...versionFieldsOf(need),
    ...(optional.has(need.id) ? { optional: true } : {}),
  }));
}

function versionFieldsOf(need: NeedState): Pick<DetailDependency, 'installed' | 'latest' | 'command'> {
  const fields: { installed?: string; latest?: string; command?: string } = {};
  if (need.installed !== undefined) fields.installed = need.installed;
  if (need.latest !== undefined) fields.latest = need.latest;
  if (need.command !== undefined) fields.command = need.command;
  return fields;
}

export function detailDependenciesFor(
  capabilities: CapabilityMap | null,
  manifests: readonly UnitManifest[],
  unit: string,
): readonly DetailDependency[] {
  const manifest = manifests.find((one) => one.id === unit);
  return detailDependenciesOf(capabilities?.[unit], manifest?.needs);
}

export function dependencyRowActions(
  need: DetailDependency,
): readonly ('install' | 'update-dependency')[] {
  if (NEED_KIND_SPECS[need.kind].sources.length === 0) return [];
  if (need.status === 'missing') return ['install'];
  if (need.status === 'outdated' || need.status === 'unsatisfied') {
    return need.command === undefined ? [] : ['update-dependency'];
  }
  return [];
}
