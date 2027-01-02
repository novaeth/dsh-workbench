import semver from 'semver';
import { type VersionVerdict, versionFloorVerdictOf } from '../../../lib/version-order.js';

export type { VersionVerdict } from '../../../lib/version-order.js';

export type VersionRequirementPolicy = 'release' | 'runtime';

export function satisfiesVersionRequirement(
  requirement: string | undefined,
  version: string,
  policy: VersionRequirementPolicy,
): VersionVerdict {
  const spec = requirement?.trim() ?? '';
  if (spec === '') return 'satisfied';
  const range = semver.validRange(spec);
  if (range === null) return 'malformed';
  if (policy === 'release') {
    const parsed = semver.coerce(version);
    if (parsed === null) return 'malformed';
    return semver.satisfies(parsed, range) ? 'satisfied' : 'unsatisfied';
  }
  const floor = versionFloorVerdictOf(spec, version);
  if (floor !== 'malformed') return floor;
  const plain = version.trim();
  if (plain === '' || semver.valid(plain) === null) return 'malformed';
  return semver.satisfies(plain, range, { includePrerelease: true }) ? 'satisfied' : 'unsatisfied';
}

export function checkVersionRange(contract: string | undefined, version: string): VersionVerdict {
  return satisfiesVersionRequirement(contract, version, 'release');
}
