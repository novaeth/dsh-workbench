import type { UnitManifest } from '@dsh-workbench/shared';
import type { ScopeBoards } from '../config';
import { resolveScope } from '../config';

export interface PanelVisibilityInput {
  readonly manifests: readonly UnitManifest[];
  readonly boards: ScopeBoards;
  readonly owned: ReadonlySet<string>;
}

function onBoardOf(
  id: string,
  boards: ScopeBoards,
  owned: ReadonlySet<string>,
): boolean {
  return owned.has(id) || resolveScope({ id, boards });
}

export function usableOf(input: PanelVisibilityInput & { readonly id: string }): boolean {
  return input.manifests.some(
    (manifest) => manifest.id === input.id && onBoardOf(manifest.id, input.boards, input.owned),
  );
}

export function usableUnitsOf(input: PanelVisibilityInput): ReadonlySet<string> {
  return new Set(
    input.manifests
      .filter((manifest) => onBoardOf(manifest.id, input.boards, input.owned))
      .map((manifest) => manifest.id),
  );
}

export function hiddenUnitToolsOf(input: PanelVisibilityInput): ReadonlyMap<string, string> {
  const usable = usableUnitsOf(input);
  const hiddenUnitOf = new Map<string, string>();
  for (const manifest of input.manifests) {
    if (usable.has(manifest.id)) continue;
    for (const tool of manifest.tools) hiddenUnitOf.set(tool.name, manifest.id);
  }
  return hiddenUnitOf;
}
