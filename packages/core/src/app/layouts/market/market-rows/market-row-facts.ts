import type {
  CapabilityPayload,
  UnitManifest,
} from '@dsh-workbench/shared';
import type { LatestUnavailable, ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { InstalledWorkbenchModule, ModuleUpdate } from './market-row-types';

export interface MarketRowVerdictFacts {
  readonly id: string;
  readonly manifest: UnitManifest | undefined;
  readonly capability: CapabilityPayload | undefined;
  readonly capabilityRead: boolean;
  readonly refused: readonly string[];
  readonly incompatible: ModuleUpdateBlock | undefined;
  readonly installed: string | undefined;
  readonly latest: string | undefined;
  readonly declared: string | undefined;
  readonly blocked: ModuleUpdateBlock | undefined;
  readonly installedBlocked: ModuleUpdateBlock | undefined;
  readonly latestUnavailable: LatestUnavailable | undefined;
  readonly local: boolean;
  readonly onDisk: boolean;
  readonly spec: string | undefined;
  readonly registry: string | undefined;
  readonly registryManaged: boolean | undefined;
  readonly pkg: string | undefined;
  readonly market: ModuleUpdate['market'] | undefined;
  readonly versions: ModuleUpdate['versions'] | undefined;
  readonly drifted: boolean;
  readonly driftPkg: string | undefined;
  readonly updatePkg: string | undefined;
  readonly held: ReadonlySet<string>;
  readonly removeViaBundle: boolean;
}

export interface CatalogVerdictFactsInput {
  readonly manifest: UnitManifest;
  readonly capability: CapabilityPayload | undefined;
  readonly capabilityRead: boolean;
  readonly entry: ModuleUpdate | undefined;
  readonly held: ReadonlySet<string>;
}

export interface InstalledVerdictFactsInput {
  readonly module: InstalledWorkbenchModule;
  readonly manifest: UnitManifest | undefined;
  readonly capability: CapabilityPayload | undefined;
  readonly capabilityRead: boolean;
  readonly refused: readonly string[];
}

export function catalogFactsOf(input: CatalogVerdictFactsInput): MarketRowVerdictFacts {
  const { manifest, capability, entry } = input;
  return {
    id: manifest.id,
    manifest,
    capability,
    capabilityRead: input.capabilityRead,
    refused: [],
    incompatible: undefined,
    installed: entry?.installed,
    latest: entry?.latest,
    declared: entry?.declared,
    blocked: entry?.blocked,
    installedBlocked: entry?.installedBlocked,
    latestUnavailable: undefined,
    local: entry?.local === true,
    onDisk: entry !== undefined,
    spec: entry?.spec,
    registry: entry?.registry,
    registryManaged: entry?.registryManaged,
    pkg: entry?.pkg,
    market: entry?.market,
    versions: entry?.versions,
    drifted: entry?.declared !== undefined && entry.declared !== entry.installed,
    driftPkg: entry?.pkg ?? entry?.market?.pkg,
    updatePkg: entry?.pkg,
    held: input.held,
    removeViaBundle: entry?.market !== undefined,
  };
}

export function installedFactsOf(input: InstalledVerdictFactsInput): MarketRowVerdictFacts {
  const { module, manifest, capability } = input;
  const latest = module.local === true ? undefined : module.latest;
  const outdated = latest !== undefined && latest !== module.installed;
  const declared = module.local === true ? undefined : module.declared;
  return {
    id: module.unit,
    manifest,
    capability,
    capabilityRead: input.capabilityRead,
    refused: input.refused,
    incompatible: module.incompatible,
    installed: module.installed,
    latest,
    declared,
    blocked: outdated ? module.latestBlocked : undefined,
    installedBlocked: module.installedBlocked,
    latestUnavailable: module.latestUnavailable,
    local: module.local === true,
    onDisk: true,
    spec: module.spec,
    registry: module.registry,
    registryManaged: module.registryManaged,
    pkg: module.pkg,
    market: module.market,
    versions: module.versions,
    drifted: !outdated && declared !== undefined && declared !== module.installed,
    driftPkg: module.pkg,
    updatePkg: module.pkg,
    held: new Set(),
    removeViaBundle: true,
  };
}
