import type { Need } from '@dsh-workbench/shared';
import type { BinNeed } from '@dsh-workbench/shared/host-internal/unit';

export function releaseBinNeedOf(declared: readonly Need[] | undefined, name: string): BinNeed | undefined {
  return (declared ?? []).find(
    (item): item is BinNeed => item.kind === 'bin' && item.name === name && item.install?.kind === 'release',
  );
}

export function releaseBinNeedsOf(declared: readonly Need[] | undefined): BinNeed[] {
  return (declared ?? []).filter((item): item is BinNeed => item.kind === 'bin' && item.install?.kind === 'release');
}
