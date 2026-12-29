import { marketInstallTarget, marketText, sourceCapabilitiesOf } from '@dsh-workbench/shared';
import type { WriteOutcome } from '@dsh-workbench/shared';
import type {
  DiscoverSourceRow,
  GitTransportKind,
  MarketSourceConfig,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import type { AddModulePreset } from './add/add-module-session-types';
import { sameFields, sameNullable, sameRecord } from '@/kernel/client/store-kit';
import { displayTitleOf } from './discover/discover-view';
import type {
  DiscoverProblemView,
  DiscoverUninitialized,
  InstallTarget,
} from './discover-session-types';

export interface KnownSources {
  readonly sources: readonly DiscoverSourceRow[];
  readonly selected: string | null;
  readonly transports: Readonly<Record<string, GitTransportKind>>;
}

export interface KnownSourcesNext {
  readonly sources: readonly DiscoverSourceRow[];
  readonly selected: string | null;
  readonly transports?: Readonly<Record<string, GitTransportKind>> | undefined;
}

export function mergeKnownSources(previous: KnownSources | null, next: KnownSourcesNext): KnownSources {
  return {
    sources: next.sources,
    selected: next.selected,
    transports: { ...(previous?.transports ?? {}), ...(next.transports ?? {}) },
  };
}

export function sourceRowsOf(sources: readonly MarketSourceConfig[]): readonly DiscoverSourceRow[] {
  return sources.map((source) => ({
    ...source,
    writable: sourceCapabilitiesOf(source).writable,
  }));
}

export function selectedOf(outcome: WriteOutcome<unknown>): string | null | undefined {
  if (!outcome.ok) return undefined;
  const value = outcome.value;
  if (typeof value !== 'object' || value === null) return undefined;
  const selected = (value as Readonly<Record<string, unknown>>)['selected'];
  return typeof selected === 'string' || selected === null ? selected : undefined;
}

const sameProblemView = (
  left: DiscoverProblemView | null,
  right: DiscoverProblemView | null,
): boolean => sameNullable(left, right, (a, b) => sameFields(a, b));

const sameUninitializedView = (
  left: DiscoverUninitialized | null,
  right: DiscoverUninitialized | null,
): boolean => sameNullable(left, right, (a, b) => sameFields(a, b));

export const snapshotComparators = {
  transports: sameRecord,
  problem: sameProblemView,
  uninitialized: sameUninitializedView,
};

export function installPresetOf(
  current: InstallTarget,
  url: string | undefined,
  locale: string,
): AddModulePreset {
  const source = current.version.source;
  const target = marketInstallTarget(
    current.entry.name,
    current.version.version,
    source.type === 'git' && url !== undefined ? { ...source, url } : source,
  );
  const description = marketText(current.entry.description, locale);
  return {
    spec: target.spec,
    ...(target.registry === undefined ? {} : { registry: target.registry }),
    name: displayTitleOf(current.entry, locale),
    version: current.version.version,
    ...(description === '' ? {} : { description }),
    autoInstall: true,
    route: 'module',
    pkg: current.entry.name,
  };
}
