import { bumpedVersionOf, compareVersions, highestVersionOf, isValidVersion } from './version.js';

export type PublishVersionDecision =
  | { readonly kind: 'resolved'; readonly source: 'bump' | 'absolute'; readonly version: string }
  | {
      readonly kind: 'missing' | 'invalid' | 'below-local' | 'not-above-published';
      readonly asked: string;
      readonly local: string;
      readonly latestPublished?: string;
      readonly source?: 'bump' | 'absolute';
    };

type FailureKind = 'missing' | 'invalid' | 'below-local' | 'not-above-published';
type VersionSource = 'bump' | 'absolute';

function versionOrUndefined(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return isValidVersion(trimmed) ? trimmed : undefined;
}

function isBumpKind(value: string): value is 'patch' | 'minor' | 'major' {
  return value === 'patch' || value === 'minor' || value === 'major';
}

function baseVersionOf(local: string, latestPublished: string | undefined): string | undefined {
  const localVersion = versionOrUndefined(local);
  if (localVersion === undefined) return undefined;
  if (latestPublished === undefined) return localVersion;
  const order = compareVersions(latestPublished, localVersion);
  return order !== undefined && order > 0 ? latestPublished : localVersion;
}

function failureOf(input: {
  readonly kind: FailureKind;
  readonly asked: string;
  readonly local: string;
  readonly latestPublished?: string | undefined;
  readonly source?: VersionSource | undefined;
}): PublishVersionDecision {
  return {
    kind: input.kind,
    asked: input.asked,
    local: input.local,
    ...(input.latestPublished === undefined ? {} : { latestPublished: input.latestPublished }),
    ...(input.source === undefined ? {} : { source: input.source }),
  };
}

function boundedDecisionOf(input: {
  readonly version: string;
  readonly asked: string;
  readonly local: string;
  readonly latestPublished: string | undefined;
  readonly source: VersionSource;
}): PublishVersionDecision {
  const localVersion = versionOrUndefined(input.local);
  if (localVersion !== undefined) {
    const localOrder = compareVersions(input.version, localVersion);
    if (localOrder !== undefined && localOrder < 0) {
      return failureOf({
        kind: 'below-local',
        asked: input.asked,
        local: input.local,
        latestPublished: input.latestPublished,
        source: input.source,
      });
    }
  }
  if (input.latestPublished !== undefined) {
    const publishedOrder = compareVersions(input.version, input.latestPublished);
    if (publishedOrder !== undefined && publishedOrder <= 0) {
      return failureOf({
        kind: 'not-above-published',
        asked: input.asked,
        local: input.local,
        latestPublished: input.latestPublished,
        source: input.source,
      });
    }
  }
  return { kind: 'resolved', source: input.source, version: input.version };
}

function decidedOf(
  input: { readonly asked: string; readonly local: string },
  latestPublished: string | undefined,
  version: string | undefined,
  source: VersionSource,
): PublishVersionDecision {
  if (version === undefined) {
    return failureOf({
      kind: 'invalid',
      asked: input.asked,
      local: input.local,
      latestPublished,
      source,
    });
  }
  return boundedDecisionOf({
    version,
    asked: input.asked,
    local: input.local,
    latestPublished,
    source,
  });
}

export function publishVersionOf(input: {
  readonly local: string;
  readonly latestPublished?: string | undefined;
  readonly asked: string;
}): PublishVersionDecision {
  const askedText = input.asked.trim();
  const latestPublished = versionOrUndefined(input.latestPublished);
  if (askedText === '') {
    return failureOf({
      kind: 'missing',
      asked: input.asked,
      local: input.local,
      latestPublished,
    });
  }
  if (isBumpKind(askedText)) {
    const base = baseVersionOf(input.local, latestPublished);
    const version = base === undefined ? undefined : bumpedVersionOf(base, askedText);
    return decidedOf(input, latestPublished, version, 'bump');
  }
  return decidedOf(input, latestPublished, versionOrUndefined(askedText), 'absolute');
}

export function nextPublishVersionOf(input: {
  readonly local: string;
  readonly published: readonly string[];
  readonly taken?: ((version: string) => boolean) | undefined;
}): string | undefined {
  const latestPublished = versionOrUndefined(highestVersionOf(input.published));
  const base = baseVersionOf(input.local, latestPublished);
  if (base === undefined) return undefined;
  const allowed = (version: string): boolean => {
    if (input.taken?.(version) === true) return false;
    if (latestPublished === undefined) return true;
    const order = compareVersions(version, latestPublished);
    return order !== undefined && order > 0;
  };
  if (allowed(base)) return base;
  for (const kind of ['patch', 'minor', 'major'] as const) {
    const candidate = bumpedVersionOf(base, kind);
    if (candidate !== undefined && allowed(candidate)) return candidate;
  }
  return undefined;
}
