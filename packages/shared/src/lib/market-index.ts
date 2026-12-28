import semver from 'semver';

import type {
  MarketIndexSource,
  MarketLocalizedText,
  MarketSourceConfig,
  MarketSourcesPayload,
} from '../contract/protocol/market-index.js';

const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function currentMarketSourceOf(payload: MarketSourcesPayload): MarketSourceConfig | undefined {
  return payload.sources.find((source) => source.id === payload.selected);
}

export function marketSourceOf(
  payload: MarketSourcesPayload,
  askedId?: string | null,
): MarketSourceConfig | undefined {
  if (typeof askedId === 'string' && askedId !== '') {
    return payload.sources.find((source) => source.id === askedId);
  }
  return currentMarketSourceOf(payload);
}

export function marketBranchOk(value: string): boolean {
  const branch = value.trim();
  return (
    BRANCH.test(branch) &&
    !branch.includes('..') &&
    !branch.endsWith('/') &&
    !branch.endsWith('.') &&
    !branch.includes('@{')
  );
}

export function marketText(value: MarketLocalizedText | undefined, locale: string): string {
  if (value === undefined) return '';
  const zh = value.zh ?? '';
  const en = value.en ?? '';
  return locale.toLowerCase().startsWith('zh') ? zh || en : en || zh;
}

export function bumpedVersionOf(version: string, kind: string): string | undefined {
  if (kind !== 'major' && kind !== 'minor' && kind !== 'patch') return undefined;
  const normalized = semver.valid(version.trim());
  if (normalized === null) return undefined;
  return semver.inc(normalized, kind) ?? undefined;
}

export function prereleaseChannelOf(version: string): string | undefined {
  const parsed = semver.prerelease(version.trim());
  if (parsed === null || parsed.length === 0) return undefined;
  const first = String(parsed[0]).trim().toLowerCase();
  return first === '' ? undefined : first;
}

export function visibleLatestVersionOf(
  versions: readonly string[],
  channels: readonly string[],
): string | undefined {
  const allowed = new Set(
    channels
      .map((one) => one.trim().toLowerCase())
      .filter((one) => one !== ''),
  );
  return highestVersionOf(
    versions.filter((version) => {
      const channel = prereleaseChannelOf(version);
      return channel === undefined || allowed.has(channel);
    }),
  );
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

export function marketInstallTarget(
  name: string,
  version: string,
  source: MarketIndexSource,
): { readonly spec: string; readonly registry?: string } {
  if (source.type !== 'git') {
    const registry = (source.registry ?? '').trim();
    return { spec: `${name}@${version}`, ...(registry === '' ? {} : { registry }) };
  }
  const base = `git+${(source.url ?? '').trim().replace(/^git\+/, '')}#${source.commit}`;
  const path = (source.path ?? '').trim().replace(/^\/+/, '');
  return { spec: path === '' ? base : `${base}&path:/${path}` };
}

export function marketSpecPath(spec: string): string | undefined {
  const at = spec.indexOf('&path:');
  if (at === -1) return undefined;
  const path = spec.slice(at + '&path:'.length).trim().replace(/^\/+/u, '').replace(/\/+$/u, '');
  return path === '' ? undefined : path;
}

export function marketSpecPackage(spec: string): string | undefined {
  const path = marketSpecPath(spec);
  if (path === undefined) return undefined;
  const parts = path.split('/').filter((part) => part !== '');
  const last = parts[parts.length - 1];
  if (last === undefined) return undefined;
  const parent = parts[parts.length - 2];
  return parent !== undefined && parent.startsWith('@') ? `${parent}/${last}` : last;
}
