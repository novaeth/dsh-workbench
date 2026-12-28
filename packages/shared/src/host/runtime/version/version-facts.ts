import semver from 'semver';
import { parseJsonLoose } from '../../../lib/text.js';
import { compareVersions, highestVersionOf, isValidVersion } from './version.js';

export function prereleaseChannelOf(version: string): string | undefined {
  const parsed = semver.prerelease(version.trim());
  if (parsed === null || parsed.length === 0) return undefined;
  const first = String(parsed[0]).trim().toLowerCase();
  return first === '' ? undefined : first;
}

export function isBetaVersion(value: string): boolean {
  return prereleaseChannelOf(value) === 'beta';
}

function allowedChannelsOf(channels: readonly string[]): ReadonlySet<string> {
  return new Set(
    channels
      .map((one) => one.trim().toLowerCase())
      .filter((one) => one !== ''),
  );
}

function isVisibleVersionOf(version: string, allowed: ReadonlySet<string>): boolean {
  const channel = prereleaseChannelOf(version);
  return channel === undefined || allowed.has(channel);
}

export function visibleVersionsOf<T extends { readonly version: string }>(
  versions: readonly T[],
  channels: readonly string[],
): readonly T[] {
  const allowed = allowedChannelsOf(channels);
  return versions.filter((entry) => isVisibleVersionOf(entry.version, allowed));
}

export function visibleLatestVersionOf(
  versions: readonly string[],
  channels: readonly string[],
): string | undefined {
  const allowed = allowedChannelsOf(channels);
  return highestVersionOf(versions.filter((version) => isVisibleVersionOf(version, allowed)));
}

export function candidatesOf(stdout: string, channels: readonly string[]): readonly string[] {
  const parsed = parseJsonLoose(stdout);
  const listed =
    Array.isArray(parsed) || typeof parsed === 'string'
      ? (Array.isArray(parsed) ? parsed : [parsed])
          .filter((value): value is string => typeof value === 'string')
          .map((value) => value.trim())
      : [stdout.trim()];
  const allowed = allowedChannelsOf(channels);
  return listed
    .filter((value) => isValidVersion(value))
    .filter((value) => isVisibleVersionOf(value, allowed))
    .sort((left, right) => compareVersions(right, left) ?? 0);
}
