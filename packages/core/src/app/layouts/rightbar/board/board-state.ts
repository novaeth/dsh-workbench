import type { BoardModule } from '@dsh-workbench/shared';

export interface BoardUnitView {
  readonly id: string;
  readonly shown: boolean;
  readonly hasCard?: boolean;
}

export interface BoardEntry {
  readonly key: string;
  readonly module: BoardModule;
}

export interface BoardCounts {
  readonly units: number;
  readonly carded: number;
}

export type BoardEmptyVariant = 'none-installed' | 'off-board' | 'background-only' | 'no-project';

export type BoardState =
  | { readonly kind: 'reading-config' }
  | { readonly kind: 'reading-manifests' }
  | { readonly kind: 'read-failed' }
  | { readonly kind: 'cards'; readonly modules: readonly BoardEntry[] }
  | { readonly kind: 'empty'; readonly variant: BoardEmptyVariant };

export interface BoardInput {
  readonly configRead: boolean;
  readonly configFailed: boolean;
  readonly manifestsFailed: boolean;
  readonly manifestsSettled: boolean;
  readonly modules: readonly BoardModule[];
  readonly counts: BoardCounts;
  readonly noProject?: boolean | undefined;
  readonly pending?: boolean | undefined;
}

export function boardCountsOf(units: readonly BoardUnitView[] | null): BoardCounts {
  const list = units ?? [];
  return { units: list.length, carded: list.filter((unit) => unit.hasCard !== false).length };
}

export function boardStateOf(input: BoardInput): BoardState {
  if (input.noProject === true) return { kind: 'empty', variant: 'no-project' };
  if (input.pending === true) return { kind: 'reading-config' };
  if (input.modules.length > 0) {
    return { kind: 'cards', modules: input.modules.map((module) => ({ key: module.id, module })) };
  }
  if (input.manifestsFailed) return { kind: 'read-failed' };
  if (input.configFailed) return { kind: 'read-failed' };
  if (!input.configRead) return { kind: 'reading-config' };
  if (!input.manifestsSettled) return { kind: 'reading-manifests' };
  if (input.counts.units === 0) return { kind: 'empty', variant: 'none-installed' };
  if (input.counts.carded === 0) return { kind: 'empty', variant: 'background-only' };
  return { kind: 'empty', variant: 'off-board' };
}
