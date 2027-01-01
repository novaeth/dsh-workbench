import type { CapabilityPayload, UnitManifest } from '@dsh-workbench/shared';
import { moduleSourceFields } from './market-source-fields';
import { finalizeRow, type MarketRowSeed } from './market-row-finalize';
import { catalogFactsOf, installedFactsOf } from './market-row-facts';
import { rowVerdictOf, type MarketRowVerdict } from './market-row-verdict';
import type {
  InstalledWorkbenchModule,
  MarketRow,
  ModuleUpdate,
} from './market-row-types';

export interface CatalogRowSourceFacts {
  readonly source: 'catalog';
  readonly manifest: UnitManifest;
  readonly capabilities: Readonly<Record<string, CapabilityPayload>> | null;
  readonly entry: ModuleUpdate | undefined;
  readonly defaults: ReadonlySet<string>;
  readonly changed: Readonly<Record<string, number>>;
  readonly held: ReadonlySet<string>;
}

export interface InstalledRowSourceFacts {
  readonly source: 'installed';
  readonly module: InstalledWorkbenchModule;
  readonly manifest: UnitManifest | undefined;
  readonly capability: CapabilityPayload | undefined;
  readonly capabilityRead?: boolean | undefined;
  readonly refused: readonly string[];
  readonly fallbackLabel: string | undefined;
  readonly defaults: ReadonlySet<string>;
  readonly changed: Readonly<Record<string, number>>;
}

export type MarketRowProjectionInput = CatalogRowSourceFacts | InstalledRowSourceFacts;

function compactOf<T extends object>(input: T): Partial<T> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function verdictFieldsOf(
  verdict: MarketRowVerdict,
): Partial<MarketRowSeed> & { readonly state: MarketRow['state'] } {
  const { staleDeps, dependencyIds, missingCommands, ...rest } = verdict;
  const fields = compactOf<Partial<MarketRowSeed>>({
    ...rest,
    dependencyIds: dependencyIds.length === 0 ? undefined : dependencyIds,
    missingCommands: missingCommands.length === 0 ? undefined : missingCommands,
  });
  return staleDeps === 0
    ? { ...fields, state: verdict.state }
    : { ...fields, state: verdict.state, staleDeps };
}

function catalogRowOf(input: CatalogRowSourceFacts): MarketRow | undefined {
  const manifest = input.manifest;
  const capability = input.capabilities?.[manifest.id];
  const entry = input.entry;
  if (capability?.released === true && entry !== undefined) return undefined;
  const facts = catalogFactsOf({
    manifest,
    capability,
    capabilityRead: input.capabilities !== null,
    entry,
    held: input.held,
  });
  const verdict = rowVerdictOf(facts);
  const rowPkg = facts.driftPkg;
  return finalizeRow({
    id: manifest.id,
    kind: 'module',
    titleKey: manifest.titleKey,
    ...verdictFieldsOf(verdict),
    ...(entry === undefined
      ? {}
      : { version: { installed: entry.installed, ...(entry.latest === undefined ? {} : { latest: entry.latest }) } }),
    ...(entry?.market === undefined ? {} : { market: entry.market }),
    ...(rowPkg === undefined ? {} : { pkg: rowPkg }),
    ...moduleSourceFields({
      spec: entry?.spec,
      registry: entry?.registry,
      registryManaged: entry?.registryManaged,
    }),
    ...(facts.local ? { local: true } : {}),
    defaultShown: input.defaults.has(manifest.id),
    defaultKind: manifest.card === null ? 'background' : 'panel',
    defaultChanged: input.changed[manifest.id] ?? 0,
  });
}

function installedRowOf(input: InstalledRowSourceFacts): MarketRow | undefined {
  const module = input.module;
  const manifest = input.manifest;
  const capability = input.capability;
  if (capability?.released === true) return undefined;
  const facts = installedFactsOf({
    module,
    manifest,
    capability,
    capabilityRead: input.capabilityRead !== false,
    refused: input.refused,
  });
  const latest = facts.latest;
  const verdict = rowVerdictOf(facts);
  const titleKey = manifest?.titleKey;
  const remembered = titleKey === undefined ? input.fallbackLabel : undefined;
  return finalizeRow({
    id: module.unit,
    kind: 'module',
    titleKey: titleKey ?? module.unit,
    ...(remembered === undefined ? {} : { label: remembered }),
    ...verdictFieldsOf(verdict),
    ...(module.local === true ? { local: true } : {}),
    pkg: module.pkg,
    ...moduleSourceFields(module),
    version: { installed: module.installed, ...(latest === undefined ? {} : { latest }) },
    ...(module.market === undefined ? {} : { market: module.market }),
    defaultShown: input.defaults.has(module.unit),
    defaultKind: manifest?.card === null ? 'background' : 'panel',
    defaultChanged: input.changed[module.unit] ?? 0,
  });
}

export function projectMarketRow(input: MarketRowProjectionInput): MarketRow | undefined {
  return input.source === 'catalog' ? catalogRowOf(input) : installedRowOf(input);
}
