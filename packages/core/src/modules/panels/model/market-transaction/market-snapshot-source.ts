import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ModuleVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  GitProbeStatus,
  MarketIndex,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import { readUserRegistries, sharedNameOfTarget, targetBodyOfKind } from '@dsh-workbench/shared/host-internal';
import type { ProfileModule } from '@dsh-workbench/shared/host-internal';
import type { InstalledPlugin } from '@/shared/api/installed-plugins';
import { installedFromIndexes } from './market-installed';
import { selectedMarketSource } from '@/shared/api/host/market/market-sources-store';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';

type Workbench = NonNullable<MarketSnapshotFacts['workbenchVersion']>;
type Capabilities = NonNullable<MarketSnapshotFacts['capabilities']>;
type Capability = Capabilities[string];

export interface MarketSnapshotSourceDeps {
  readonly profileDir: string | null;
  readonly modules: () => readonly ProfileModule[];
  readonly readWorkbench: () => Workbench | null;
  readonly readSources: () => MarketSourcesPayload;
  readonly cached: (source: MarketSourcesPayload['sources'][number]) => MarketIndex | undefined;
  readonly dependencyOf: (pkg: string) => string | undefined;
  readonly isNewer: (latest: string, installed: string) => boolean;
  readonly preferred: (host: string) => 'https' | 'ssh' | undefined;
  readonly probeGit: (url: string) => Promise<GitProbeStatus>;
  readonly probeUnit: ((unit: string) => Promise<Capability | undefined>) | undefined;
  readonly plugins: () => readonly InstalledPlugin[] | Promise<readonly InstalledPlugin[]>;
  readonly selfUpdate: () => MarketSnapshotFacts['selfUpdate'];
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
}

export interface MarketSnapshotSource {
  installed(): Promise<MarketSnapshotFacts['installed']>;
  facts(): Promise<MarketSnapshotFacts>;
  verify(targets: readonly string[]): Promise<readonly { readonly target: string; readonly installed: boolean }[]>;
}

const SPEC_PATH = 'path:/';
const ARTIFACT_DIR = 'artifacts/';

function specPackageOf(target: string): string | undefined {
  const spec = targetBodyOfKind(target, 'spec');
  if (spec === undefined) return undefined;
  const at = spec.indexOf(SPEC_PATH);
  if (at !== -1) {
    const artifact = spec.slice(at + SPEC_PATH.length).replace(/\/+$/u, '');
    const dir = artifact.startsWith(ARTIFACT_DIR) ? artifact.slice(ARTIFACT_DIR.length) : artifact;
    return dir === '' ? undefined : dir;
  }
  const version = spec.lastIndexOf('@');
  const name = version > 0 ? spec.slice(0, version) : spec;
  return name === '' ? undefined : name;
}

function specInstalled(target: string, modules: readonly ProfileModule[]): boolean {
  const pkg = specPackageOf(target);
  return pkg !== undefined && modules.some((module) => module.pkg === pkg);
}

export function createMarketSnapshotSource(deps: MarketSnapshotSourceDeps): MarketSnapshotSource {
  const installedOptions = () => {
    const read = deps.readSources();
    const dir = deps.profileDir;
    const own = dir === null ? {} : readUserRegistries(dir);
    const selected = selectedMarketSource(read);
    return {
      sources: selected === undefined ? [] : [selected],
      cached: deps.cached,
      modules: deps.modules().filter(
        (one) =>
          dir === null ||
          one.fromRegistry === false ||
          one.local === true ||
          own[one.pkg] === undefined,
      ),
      dependencyOf: deps.dependencyOf,
      isNewer: deps.isNewer,
      preferred: deps.preferred,
      probe: deps.probeGit,
      readPrereleaseChannels: deps.readPrereleaseChannels,
    };
  };

  const installed = () => installedFromIndexes(installedOptions());

  return {
    installed,
    async facts() {
      const profileModules = deps.modules();
      const installedRows = await installed();
      let capabilities: Capabilities | null = null;
      if (deps.probeUnit !== undefined) {
        const map: Record<string, Capability> = {};
        for (const one of profileModules) {
          const capability = await deps.probeUnit(one.unit);
          if (capability !== undefined) map[one.unit] = capability;
        }
        capabilities = map;
      }
      const versions: ModuleVersion[] = profileModules.map((one) => ({
        unit: one.unit,
        pkg: one.pkg,
        installed: one.version,
        ...(one.local === true ? { local: true } : {}),
      }));
      const plugins = await deps.plugins();
      return {
        installed: installedRows,
        versions,
        plugins: plugins.map((entry) => ({
          kind: 'runtime-plugin' as const,
          pkg: entry.pkg,
          ...(entry.name === undefined ? {} : { name: entry.name }),
          ...(entry.installed === undefined ? {} : { installed: entry.installed }),
          ...(entry.latest === undefined ? {} : { latest: entry.latest }),
          ...(entry.local === true ? { local: true } : {}),
          ...(entry.broken === true ? { broken: true } : {}),
          ...(entry.runtimeProblem === undefined ? {} : { runtimeProblem: entry.runtimeProblem }),
        })),
        workbenchVersion: deps.readWorkbench(),
        selfUpdate: deps.selfUpdate(),
        capabilities,
      };
    },
    async verify(targets) {
      const modules = deps.modules();
      const plugins = await deps.plugins();
      const current = targets.some((target) => sharedNameOfTarget(target) !== undefined) ? await this.facts() : undefined;
      return targets.map((target) => {
        const unit = targetBodyOfKind(target, 'unit');
        if (unit !== undefined) {
          return { target, installed: modules.some((module) => module.unit === unit) };
        }
        const pluginName = targetBodyOfKind(target, 'plugin');
        if (pluginName !== undefined) {
          return { target, installed: plugins.some((plugin) => plugin.pkg === pluginName || plugin.name === pluginName) };
        }
        if (targetBodyOfKind(target, 'spec') !== undefined) {
          return { target, installed: specInstalled(target, modules) };
        }
        const name = sharedNameOfTarget(target);
        if (name !== undefined) {
          const needsOk = Object.values(current?.capabilities ?? {}).every((capability) =>
            capability.needs.every((need) => need.name !== name || need.status === 'ok'),
          );
          const pluginOk = (current?.plugins ?? []).every((plugin) => {
            if (plugin.name !== name && plugin.pkg !== name) return true;
            if (plugin.broken === true) return false;
            return !(plugin.installed !== undefined && plugin.latest !== undefined && deps.isNewer(plugin.latest, plugin.installed));
          });
          return { target, installed: needsOk && pluginOk };
        }
        return { target, installed: false };
      });
    },
  };
}
