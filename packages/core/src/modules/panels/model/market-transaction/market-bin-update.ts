import type { BinNeed, UnitManifest } from '@dsh-workbench/shared/host-internal/base';
import type { SupplyInstallOptions } from './market-types';
import type { SharedDependency, DependencyTarget } from './market-dependency';
import { updateDependencyRow, type DependencyUpdateDeps } from './market-dependency-update';
import { releaseBinOf } from './market-needs-install';
import type { BuildApproval } from './market-pending-builds';

export interface DependencyUpdateInput {
  readonly id: string;
  readonly options: SupplyInstallOptions | undefined;
  readonly catalog: () => readonly UnitManifest[];
  readonly requireDependency: (id: string) => DependencyTarget;
  readonly capabilityOf: DependencyUpdateDeps['capabilityOf'];
  readonly runAll: DependencyUpdateDeps['runAll'];
  readonly snapshot: DependencyUpdateDeps['snapshot'];
  readonly buildApproval: BuildApproval;
  readonly installRelease: ((need: BinNeed, version?: string) => Promise<string>) | undefined;
  readonly reprobe: () => Promise<void>;
  readonly logger?: DependencyUpdateDeps['logger'];
}

async function wantedVersionOf(
  input: DependencyUpdateInput,
  unit: string,
  name: string,
): Promise<string | undefined> {
  const capability = await input.capabilityOf(unit, true);
  const state = capability.needs.find((need) => need.kind === 'bin' && need.name === name);
  return state?.installed === undefined ? undefined : state.latest;
}

export async function updateDependency(
  input: DependencyUpdateInput,
): Promise<readonly SharedDependency[]> {
  const release = releaseBinOf(input.catalog(), input.id);
  const approvedBuilds = input.options?.approvedBuilds;
  const target = release === undefined ? undefined : await wantedVersionOf(input, release.unit, release.need.name);
  return updateDependencyRow(release === undefined ? input.requireDependency(input.id) : undefined, {
    capabilityOf: input.capabilityOf,
    runAll: input.runAll,
    ...(input.options?.report === undefined ? {} : { report: input.options.report }),
    snapshot: input.snapshot,
    buildApproval: input.buildApproval,
    ...(release === undefined ? {} : { release: release.need }),
    ...(input.installRelease === undefined ? {} : { installRelease: input.installRelease }),
    ...(target === undefined ? {} : { targetVersion: target }),
    reprobe: input.reprobe,
    ...(approvedBuilds === undefined ? {} : { approvedBuilds }),
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
}
