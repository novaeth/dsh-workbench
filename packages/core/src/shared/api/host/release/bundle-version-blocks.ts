import type { EnvSupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { declarationApiVersionOf, SUPPORTED_API_VERSIONS } from '@dsh-workbench/shared/host-internal/unit';
import {
  dshCompatibilityOf,
  dshRequirementRecordOf,
  dshRequirementsOf,
} from '@dsh-workbench/shared/host-internal/runtime';
import type { BundleIncompatible, ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

export function updateBlockOf(raw: unknown, problems: readonly string[]): ModuleUpdateBlock | undefined {
  if (problems.length === 0) return undefined;
  const declared = declarationApiVersionOf(raw);
  const newest = Math.max(...SUPPORTED_API_VERSIONS);
  return { kind: declared !== undefined && declared > newest ? 'needs-workbench' : 'incompatible' };
}

export async function judgedBlockOf(
  supply: Pick<EnvSupplyPort, 'versionManifestOf'>,
  input: {
    readonly seam: Seam | undefined;
    readonly name: string;
    readonly version: string;
    readonly registry: string | undefined;
    readonly force: boolean;
    readonly dshVersion: string | undefined;
  },
): Promise<ModuleUpdateBlock | undefined> {
  if (input.seam === undefined || input.registry === undefined || input.dshVersion === undefined) {
    return { kind: 'unverified' };
  }
  const manifest = await supply.versionManifestOf({
    seam: input.seam,
    name: input.name,
    version: input.version,
    registry: input.registry,
    force: input.force,
  });
  if (manifest === undefined) return { kind: 'unverified' };
  const verdict = dshCompatibilityOf({
    requirements: dshRequirementsOf(manifest),
    dshVersion: input.dshVersion,
  });
  if (verdict.verdict === 'incompatible') {
    const requirements = dshRequirementRecordOf(verdict.requirements);
    return { kind: 'incompatible', requirements, runtimeVersion: input.dshVersion };
  }
  return verdict.verdict === 'unknown' ? { kind: 'unverified' } : undefined;
}

export function dshBlockOf(incompatible: BundleIncompatible | undefined): ModuleUpdateBlock | undefined {
  if (incompatible === undefined) return undefined;
  return {
    kind: 'incompatible',
    requirements: incompatible.requirements,
    runtimeVersion: incompatible.runtimeVersion,
  };
}

export async function latestIfReleaseReady(
  supply: Pick<EnvSupplyPort, 'missingReleaseParts'>,
  input: {
    readonly pkg: string;
    readonly version: string;
    readonly registry: string;
    readonly seam: Seam;
    readonly force: boolean;
    readonly rootReady?: boolean | undefined;
    readonly logger?: { warn?(message: string): void } | undefined;
    readonly holdLog: Map<string, string>;
  },
): Promise<string | undefined> {
  const check = await supply.missingReleaseParts({
    seam: input.seam,
    name: input.pkg,
    registry: input.registry,
    version: input.version,
    force: input.force,
    ...(input.rootReady === true ? { rootReady: true } : {}),
  });
  if (check.missing.length === 0 && check.unconfirmed.length === 0) {
    input.holdLog.delete(input.pkg);
    return input.version;
  }
  const line =
    check.missing.length > 0
      ? `missing|${input.version}|${check.missing.join('、')}`
      : `unconfirmed|${input.version}|${check.unconfirmed.join('、')}`;
  if (input.holdLog.get(input.pkg) !== line) {
    input.holdLog.set(input.pkg, line);
    hostLogOf(input).warn(
      check.missing.length > 0
        ? `源上已经有 ${input.pkg}@${input.version}，但这一份发布还不完整（${check.missing.join('、')} 在这个版本上还拉不到）—— 先不提示更新；点「重新检查」可以再探一次。`
        : `源上已经有 ${input.pkg}@${input.version}，但这次没探通 ${check.unconfirmed.join('、')}（超时或网络问题，不代表没铺开）—— 先不提示更新；稍后或点「重新检查」再探。`,
    );
  }
  return undefined;
}
