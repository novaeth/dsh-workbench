import { basename } from 'node:path';
import {
  type BundleManager,
  type EnvSupplyPort,
  type SupplyPort,
} from '@dsh-workbench/shared/host-internal/adapters';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { dshVersionIn } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { WorkbenchMigrationFollowUp } from '../migrate/migration-follow-up.js';
import { dependencyReader } from '../workbench/profile-dependencies.js';
import { dshBlockOf, judgedBlockOf, latestIfReleaseReady } from './bundle-version-blocks.js';
import { updateCandidateOf } from './update-candidate.js';

export function brokenWorkbench(
  supply: Pick<EnvSupplyPort, 'recoveryCommand'>,
  dir: string,
  spec: string | undefined,
): WorkbenchVersion {
  return {
    pkg: PLUGIN_ID,
    installed: '',
    broken: true,
    rescue: supply.recoveryCommand({ profile: basename(dir), version: 'latest' }),
    ...(spec === undefined ? {} : { spec }),
  };
}

export async function workbenchVersion(supply: SupplyPort, input: {
  readonly dir: string | null;
  readonly installAnchor?: string | null | undefined;
  readonly seam: Seam | undefined;
  readonly fallback: string | undefined;
  readonly force: boolean;
  readonly check: boolean;
  readonly prereleaseChannels: readonly string[];
  readonly manager?: BundleManager | undefined;
  readonly running?: string | undefined;
  readonly followUp?: WorkbenchMigrationFollowUp | undefined;
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly holdLog: Map<string, string>;
}): Promise<WorkbenchVersion | undefined> {
  const roster = supply.modules.installedRoster(input.dir);
  const read = roster.packageOf(PLUGIN_ID).profilePackage;
  if (read === undefined) {
    if (input.dir === null || !roster.declaresPackage(PLUGIN_ID)) return undefined;
    return brokenWorkbench(supply.env, input.dir, dependencyReader(input.dir)(PLUGIN_ID));
  }
  const spec = dependencyReader(input.dir)(PLUGIN_ID);
  const registry = read.registry ?? input.fallback;
  const seam = input.seam;
  const probeable = read.local !== true;
  const dshVersion = dshVersionIn(input.installAnchor);
  const { latest, latestBlocked: blocked } = await updateCandidateOf(
    supply,
    {
      pkg: read.pkg,
      installed: read.version,
      registry,
      seam,
      force: input.force,
      prereleaseChannels: input.prereleaseChannels,
      check: input.check,
      probe: probeable,
      list: probeable,
      manager: input.manager,
    },
    {
      latestOf: (seen) =>
        seen.candidate === undefined ||
        seam === undefined ||
        registry === undefined ||
        !supply.modules.isNewerVersion(seen.candidate, read.version)
          ? undefined
          : latestIfReleaseReady(supply.env, {
              pkg: read.pkg,
              version: seen.candidate,
              registry,
              seam,
              force: input.force,
              ...(seen.candidate === seen.probed ? { rootReady: true } : {}),
              logger: input.logger,
              holdLog: input.holdLog,
            }),
      blockedOf: (one, seen) => {
        const listedEntry = seen.visible.find((entry) => entry.version === one);
        if (listedEntry !== undefined) return dshBlockOf(listedEntry.incompatible);
        if (!supply.modules.isNewerVersion(one, read.version)) return undefined;
        return judgedBlockOf(supply.env, {
          seam,
          name: read.pkg,
          version: one,
          registry,
          force: input.force,
          dshVersion,
        });
      },
    },
  );
  const diskOlder =
    read.local !== true &&
    input.running !== undefined &&
    input.running !== read.version &&
    supply.modules.isNewerVersion(input.running, read.version);
  return {
    pkg: read.pkg,
    installed: read.version,
    ...(read.local !== true ? { registryManaged: true } : {}),
    ...(latest === undefined ? {} : { latest }),
    ...(blocked === undefined ? {} : { latestBlocked: blocked }),
    ...(input.running === undefined ? {} : { running: input.running }),
    ...(diskOlder ? { diskOlder: true } : {}),
    ...(read.local === true ? { local: true } : {}),
    ...(input.followUp === undefined ? {} : { followUp: input.followUp }),
    ...(spec === undefined ? {} : { spec }),
    ...(registry === undefined || read.local === true ? {} : { registry }),
    ...(dshVersion === undefined ? {} : { dshVersion }),
  };
}
