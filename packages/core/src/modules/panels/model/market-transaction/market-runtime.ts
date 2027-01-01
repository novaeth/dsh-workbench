import type { UnitManifest } from '@dsh-workbench/shared';
import type { BinNeed } from '@dsh-workbench/shared/host-internal/unit';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import type {
  BundleManager,
  InstalledModule,
  ProfileModule,
  ProfilePackage,
  RegistryNotebook,
  SelfUpdateRequest,
  SelfUpdateStart,
  SupplyPort,
} from '@dsh-workbench/shared/host-internal/adapters';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import type { RunLogStore } from '@/shared/api/host/diag/run-log';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import type { PluginReferences } from '../publish/plugin-actions';
import type { PluginLedger } from '../publish/plugin-ledger';
import { approvalDirsOf, type BuildApproval } from './market-pending-builds';
import { createInstallRunner, type InstallRunner } from './market-install-run';
import type { MigrationRunInput, MigrationRunResult } from '@/shared/api/host/migrate/migrate-workbench';

export interface WorkbenchFollowUpDeps {
  readonly dshHome: (() => string) | undefined;
  readonly profileName: (() => string | null) | undefined;
  readonly workbench: ((pkg: string) => ProfilePackage | undefined) | undefined;
  readonly seam?: Seam | undefined;
  readonly runMigration?: ((input: MigrationRunInput) => Promise<MigrationRunResult>) | undefined;
}

export interface MarketProfileSupply {
  readonly command: string;
  readonly supply: SupplyPort;
  readonly manifests: readonly UnitManifest[];
  readonly manifestsNow?: (() => readonly UnitManifest[]) | undefined;
  readonly probe?: UnitMountDeps['probe'];
  readonly seam?: Seam | undefined;
  readonly installed?: ((pkg: string) => InstalledModule) | undefined;
  readonly modules?: (() => readonly ProfileModule[]) | undefined;
  readonly workbench?: ((pkg: string) => ProfilePackage | undefined) | undefined;
  readonly registries?: RegistryNotebook | undefined;
  readonly profileDir?: string | null | undefined;
  readonly installAnchor?: string | null | undefined;
  readonly ledger?: PluginLedger | undefined;
  readonly references?: (() => PluginReferences) | undefined;
  readonly dshHome?: (() => string) | undefined;
  readonly profileName?: (() => string | null) | undefined;
  readonly bundles?: BundleManager | undefined;
  readonly selfUpdate?: ((request: SelfUpdateRequest, onError: (message: string) => void) => SelfUpdateStart) | undefined;
  readonly reconcile?: ((rows: readonly string[]) => Promise<ProfileReload>) | undefined;
  readonly runMigration?: WorkbenchFollowUpDeps['runMigration'];
  readonly isReleased?: ((unit: string) => boolean) | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
}

export interface MarketInstallPorts {
  readonly installRelease?: ((need: BinNeed, version?: string) => Promise<string>) | undefined;
  readonly removeReleaseBin?: ((name: string) => Promise<boolean>) | undefined;
  readonly runLog?: RunLogStore | undefined;
  readonly run: InstallRunner['run'];
  readonly runAll: InstallRunner['runAll'];
  readonly outputOf: () => string;
}

export interface MarketApprovalBuild {
  readonly buildApproval: BuildApproval;
  readonly beforeLib: () => void;
  readonly afterLib: () => void;
}

export interface MarketLogging {
  readonly logger?: { info?(message: string): void; warn?(message: string): void } | undefined;
  readonly onInstalled?: ((unit: string) => void) | undefined;
  readonly onUninstalled?: ((unit: string) => void) | undefined;
}

export function releaseInstallPortOf(
  ports: Pick<MarketInstallPorts, 'installRelease'>,
): (need: BinNeed, version?: string) => Promise<string> {
  const install = ports.installRelease;
  if (install === undefined) {
    throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
  }
  return install;
}

export interface MarketWriteRuntime {
  readonly profileSupply: MarketProfileSupply;
  readonly installPorts: MarketInstallPorts;
  readonly approvalBuild: MarketApprovalBuild;
  readonly logging: MarketLogging;
}

export interface MarketWriteRuntimeSeed {
  readonly profileSupply: MarketProfileSupply;
  readonly ports: Pick<MarketInstallPorts, 'installRelease' | 'removeReleaseBin' | 'runLog'>;
  readonly logging: MarketLogging;
}

export function createMarketWriteRuntime(seed: MarketWriteRuntimeSeed): MarketWriteRuntime {
  const { profileSupply, logging } = seed;
  const { seam, supply, profileDir } = profileSupply;
  const runner = createInstallRunner({ seam, supply: supply.modules, runLog: seed.ports.runLog });
  const buildApproval = approvalDirsOf(profileDir, supply.modules.buildPolicyDirs?.() ?? []);
  return {
    profileSupply,
    installPorts: {
      ...(seed.ports.installRelease === undefined ? {} : { installRelease: seed.ports.installRelease }),
      ...(seed.ports.removeReleaseBin === undefined ? {} : { removeReleaseBin: seed.ports.removeReleaseBin }),
      ...(seed.ports.runLog === undefined ? {} : { runLog: seed.ports.runLog }),
      run: runner.run,
      runAll: runner.runAll,
      outputOf: runner.outputOf,
    },
    approvalBuild: {
      buildApproval,
      beforeLib: () => supply.modules.beforeLibInstall(),
      afterLib: () => supply.modules.afterLibInstall(),
    },
    logging,
  };
}
