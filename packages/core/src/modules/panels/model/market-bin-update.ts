import type { BinNeed, UnitManifest } from '@dsh-workbench/shared/host';
import type { SupplyInstallOptions } from './market-types';
import type { SharedDependency, DependencyTarget } from './market-dependency';
import { updateDependencyRow, type DependencyUpdateDeps } from './market-dependency-update';
import { releaseBinOf } from './market-needs-install';

export interface DependencyUpdateInput {
  readonly id: string;
  readonly options: SupplyInstallOptions | undefined;
  readonly catalog: () => readonly UnitManifest[];
  readonly requireDependency: (id: string) => DependencyTarget;
  readonly capabilityOf: DependencyUpdateDeps['capabilityOf'];
  readonly runAll: DependencyUpdateDeps['runAll'];
  readonly snapshot: DependencyUpdateDeps['snapshot'];
  readonly buildPolicyDirs: readonly string[];
  readonly installRelease: ((need: BinNeed) => Promise<string>) | undefined;
  readonly reprobe: () => Promise<void>;
  readonly logger?: DependencyUpdateDeps['logger'];
}

export function updateDependency(
  input: DependencyUpdateInput,
): Promise<readonly SharedDependency[]> {
  const release = releaseBinOf(input.catalog(), input.id);
  const approvedBuilds = input.options?.approvedBuilds;
  return updateDependencyRow(release === undefined ? input.requireDependency(input.id) : undefined, {
    capabilityOf: input.capabilityOf,
    runAll: input.runAll,
    snapshot: input.snapshot,
    buildPolicyDirs: input.buildPolicyDirs,
    ...(release === undefined ? {} : { release }),
    ...(input.installRelease === undefined ? {} : { installRelease: input.installRelease }),
    reprobe: input.reprobe,
    ...(approvedBuilds === undefined ? {} : { approvedBuilds }),
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
}
