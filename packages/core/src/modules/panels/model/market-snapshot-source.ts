import type { MarketSnapshotFacts } from '@dsh-workbench/shared/contract/protocol/market-activity';
import type { ModuleVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type {
  GitProbeStatus,
  MarketIndex,
  MarketSourcesPayload,
} from '@dsh-workbench/shared/contract/protocol/market-index';
import type { ProfileModule } from '@dsh-workbench/shared/host';
import { installedFromIndexes } from './market-installed';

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
  readonly plugins: () => readonly { readonly package: string; readonly name?: string | undefined }[];
  readonly selfUpdate: () => MarketSnapshotFacts['selfUpdate'];
}

export interface MarketSnapshotSource {
  installed(): Promise<MarketSnapshotFacts['installed']>;
  facts(): Promise<MarketSnapshotFacts>;
  verify(targets: readonly string[]): readonly { readonly target: string; readonly installed: boolean; readonly usable?: boolean }[];
}

export function createMarketSnapshotSource(deps: MarketSnapshotSourceDeps): MarketSnapshotSource {
  const installedOptions = () => {
    const read = deps.readSources();
    return {
      sources: read.sources,
      cached: deps.cached,
      modules: deps.modules(),
      dependencyOf: deps.dependencyOf,
      isNewer: deps.isNewer,
      preferred: deps.preferred,
      probe: deps.probeGit,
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
      return {
        installed: installedRows,
        versions,
        plugins: deps.plugins().map((entry) => ({
          kind: 'runtime-plugin' as const,
          pkg: entry.package,
          ...(entry.name === undefined ? {} : { name: entry.name }),
        })),
        workbenchVersion: deps.readWorkbench(),
        selfUpdate: deps.selfUpdate(),
        capabilities,
      };
    },
    verify(targets) {
      const modules = deps.modules();
      const plugins = deps.plugins();
      return targets.map((target) => {
        if (target.startsWith('unit:')) {
          const unit = target.slice('unit:'.length);
          return { target, installed: modules.some((module) => module.unit === unit), usable: true };
        }
        if (target.startsWith('plugin:')) {
          const name = target.slice('plugin:'.length);
          return { target, installed: plugins.some((plugin) => plugin.package === name || plugin.name === name), usable: true };
        }
        return { target, installed: false, usable: false };
      });
    },
  };
}
