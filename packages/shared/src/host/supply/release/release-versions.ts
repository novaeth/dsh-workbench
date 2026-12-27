import { parseJsonLoose } from '../../../lib/text.js';
import { compareVersions, isValidVersion, prereleaseChannelOf } from '../../runtime/version/version.js';

export function parseLedgerVersion(
  stdout: string,
  name: string,
): string | undefined {
  const parsed = parseJsonLoose(stdout);
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const entry = (parsed as { dependencies?: Record<string, unknown> })
    .dependencies?.[name];
  if (typeof entry !== "object" || entry === null) return undefined;
  const version = (entry as { version?: unknown }).version;
  return typeof version === "string" && isValidVersion(version.trim())
    ? version.trim()
    : undefined;
}

export function parseVersion(stdout: string): string | undefined {
  const value = stdout.trim();
  return isValidVersion(value) ? value : undefined;
}

export function candidatesOf(stdout: string, channels: readonly string[]): readonly string[] {
  if (channels.length === 0) {
    const one = parseVersion(stdout);
    return one === undefined ? [] : [one];
  }
  const parsed = parseJsonLoose(stdout);
  const list = Array.isArray(parsed) ? parsed : typeof parsed === 'string' ? [parsed] : [];
  return list
    .filter((value): value is string => typeof value === 'string' && isValidVersion(value))
    .map((value) => value.trim())
    .filter((value) => {
      const channel = prereleaseChannelOf(value);
      return channel === undefined || channels.includes(channel);
    })
    .sort((left, right) => (compareVersions(right, left) ?? 0));
}
