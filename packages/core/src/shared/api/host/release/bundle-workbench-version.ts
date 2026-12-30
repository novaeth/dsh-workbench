import { basename } from 'node:path';
import {
  type BundleManager,
  type EnvSupplyPort,
  type SupplyPort,
} from '@dsh-workbench/shared/host-internal/adapters';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/base';
import {
  dshVersionIn,
  visibleLatestVersionOf,
  visibleVersionsOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { WorkbenchMigrationFollowUp } from '../migrate/migration-follow-up.js';
import { dependencyReader } from '../workbench/profile-dependencies.js';
import { dshBlockOf, judgedBlockOf, latestIfReleaseReady } from './bundle-version-blocks.js';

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
  const queried =
    read.local === true || !input.check || seam === undefined || registry === undefined
      ? undefined
      : await supply.env.latestVersion({
          seam,
          name: read.pkg,
          registry,
          force: input.force,
          prereleaseChannels: input.prereleaseChannels,
        });
  const listed =
    read.local === true ||
    !input.check ||
    queried === undefined ||
    seam === undefined ||
    registry === undefined ||
    !supply.modules.isNewerVersion(queried, read.version) ||
    input.manager?.listVersions === undefined
      ? null
      : await input.manager.listVersions(read.pkg, registry).then((value) => value, () => null);
  const versions = listed?.status === 'listed' ? listed.versions : [];
  const visible = visibleVersionsOf(versions, input.prereleaseChannels);
  const newest = visibleLatestVersionOf(versions.map((entry) => entry.version), input.prereleaseChannels);
  const chosen =
    newest !== undefined && (queried === undefined || supply.modules.isNewerVersion(newest, queried))
      ? newest
      : queried;
  const latest =
    chosen === undefined ||
    seam === undefined ||
    registry === undefined ||
    !supply.modules.isNewerVersion(chosen, read.version)
      ? undefined
      : await latestIfReleaseReady(supply.env, {
          pkg: read.pkg,
          version: chosen,
          registry,
          seam,
          force: input.force,
          logger: input.logger,
        });
  const dshVersion = dshVersionIn(input.installAnchor);
  const listedEntry = latest === undefined ? undefined : visible.find((entry) => entry.version === latest);
  const blocked =
    latest === undefined
      ? undefined
      : listedEntry !== undefined
        ? dshBlockOf(listedEntry.incompatible)
        : await judgedBlockOf(supply.env, {
            seam,
            name: read.pkg,
            version: latest,
            registry,
            force: input.force,
            dshVersion,
          });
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
