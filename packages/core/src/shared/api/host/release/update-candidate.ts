import type { BundleManager, SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { visibleLatestVersionOf, visibleVersionsOf } from '@dsh-workbench/shared/host-internal/runtime';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BundleVersionEntry,
  BundleVersionList,
  ModuleUpdateBlock,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';

export interface UpdateCandidateAsk {
  readonly pkg: string;
  readonly installed: string;
  readonly registry: string | undefined;
  readonly seam: Seam | undefined;
  readonly force: boolean;
  readonly prereleaseChannels: readonly string[];
  readonly check: boolean;
  readonly probe: boolean;
  readonly list: boolean;
  readonly manager: BundleManager | undefined;
}

export interface UpdateCandidateSeen {
  readonly probed: string | undefined;
  readonly list: BundleVersionList | null;
  readonly visible: readonly BundleVersionEntry[];
  readonly newest: string | undefined;
  readonly candidate: string | undefined;
}

export interface UpdateCandidatePolicy {
  latestOf(seen: UpdateCandidateSeen): Promise<string | undefined> | string | undefined;
  blockedOf(
    latest: string,
    seen: UpdateCandidateSeen,
  ): Promise<ModuleUpdateBlock | undefined> | ModuleUpdateBlock | undefined;
}

export interface UpdateCandidateResult {
  readonly seen: UpdateCandidateSeen;
  readonly latest: string | undefined;
  readonly latestBlocked: ModuleUpdateBlock | undefined;
}

export async function updateCandidateOf(
  supply: Pick<SupplyPort, 'env' | 'modules'>,
  ask: UpdateCandidateAsk,
  policy: UpdateCandidatePolicy,
): Promise<UpdateCandidateResult> {
  const { pkg, installed, registry, seam, force, prereleaseChannels, check, probe, list, manager } = ask;
  const probed =
    check && probe && seam !== undefined && registry !== undefined
      ? await supply.env.latestVersion({ seam, name: pkg, registry, force, prereleaseChannels })
      : undefined;
  const managerList = manager?.listVersions;
  const listed =
    check &&
    list &&
    probed !== undefined &&
    supply.modules.isNewerVersion(probed, installed) &&
    manager !== undefined &&
    managerList !== undefined
      ? await managerList.call(manager, pkg, registry).catch(() => null)
      : null;
  const versions = listed?.status === 'listed' ? listed.versions : [];
  const visible = visibleVersionsOf(versions, prereleaseChannels);
  const newest = visibleLatestVersionOf(
    versions.map((entry) => entry.version),
    prereleaseChannels,
  );
  const candidate =
    newest === undefined
      ? probed
      : probed === undefined || supply.modules.isNewerVersion(newest, probed)
        ? newest
        : probed;
  const seen: UpdateCandidateSeen = { probed, list: listed, visible, newest, candidate };
  const [latest, blocked] = await Promise.all([
    policy.latestOf(seen),
    candidate === undefined ? undefined : policy.blockedOf(candidate, seen),
  ]);
  const latestBlocked =
    latest === undefined
      ? undefined
      : candidate !== undefined && latest === candidate
        ? blocked
        : await policy.blockedOf(latest, seen);
  return { seen, latest, latestBlocked };
}
