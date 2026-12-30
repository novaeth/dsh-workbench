import { readFileSync } from 'node:fs';
import semver from 'semver';

export function compareVersions(left: string, right: string): number | undefined {
  const a = semver.valid(left.trim());
  const b = semver.valid(right.trim());
  if (a === null || b === null) return undefined;
  return semver.compare(a, b);
}

export function isValidVersion(value: string): boolean {
  return semver.valid(value.trim()) !== null;
}

export function majorOf(version: string | undefined): number | undefined {
  if (version === undefined) return undefined;
  const normalized = semver.valid(version.trim());
  return normalized === null ? undefined : semver.major(normalized);
}

export function bumpedVersionOf(version: string, kind: string): string | undefined {
  if (kind !== 'major' && kind !== 'minor' && kind !== 'patch') return undefined;
  const normalized = semver.valid(version.trim());
  if (normalized === null) return undefined;
  return semver.inc(normalized, kind) ?? undefined;
}

export function highestVersionOf(versions: readonly string[]): string | undefined {
  let latest: string | undefined;
  let latestNormalized: string | undefined;
  for (const version of versions) {
    const normalized = semver.valid(version.trim());
    if (normalized === null) continue;
    if (latestNormalized !== undefined && semver.compare(normalized, latestNormalized) <= 0) continue;
    latest = version;
    latestNormalized = normalized;
  }
  return latest;
}

export function isNewerVersion(latest: string, installed: string): boolean {
  if (latest === installed) return false;
  const compared = compareVersions(latest, installed);
  return compared === undefined ? true : compared > 0;
}

export function runningVersionOf(moduleUrl: string): string | undefined {
  for (const depth of ['../../package.json', '../package.json']) {
    try {
      const read = JSON.parse(readFileSync(new URL(depth, moduleUrl), 'utf8')) as {
        readonly version?: unknown;
        readonly name?: unknown;
      };
      if (typeof read.name !== 'string' || !read.name.startsWith('@dsh-workbench/')) continue;
      return typeof read.version === 'string' && read.version !== '' ? read.version : undefined;
    } catch {
      continue;
    }
  }
  return undefined;
}
