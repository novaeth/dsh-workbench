import type { UnitManifest } from '@dsh-workbench/shared';
import { type DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { MARKET_JOURNAL_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/unit';
import { basename } from 'node:path';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import type { BundleManager, SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import { dshHome, workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { dshInstallAnchorOf, cliCommandOf } from '@dsh-workbench/shared/host-internal/runtime';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import { SHELL_PACKAGE } from '@dsh-workbench/shared/host-internal/shell';
import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import type { InstalledRoster } from '@dsh-workbench/shared/host-internal/supply';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import type { GitRunner } from '@/shared/api/host/git/git-process';
import { hostRuntimeOf } from '@/shared/api/host/runtime/host-runtime';
import { registeredWorkspacePathOf } from '@/shared/api/host/workbench/workspace-root';
import { dependencyReader } from '@/shared/api/host/workbench/profile-dependencies';
import { publishPreviewOf } from '@/shared/api/host/diy-recon/diy-publish-preview';
import { createMarketIndexReader } from '@/shared/api/host/market/market-index-fetch';
import { createMarketDocReader } from '@/shared/api/host/market/market-doc';
import { createInstalledPackageReader } from '@/shared/api/host/module/installed-package';
import { createMarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import { effectiveRegistryOf, managerDefaultRegistryOf } from '@/shared/api/host/market/effective-registry';
import { createNpmPackumentReader } from '@/shared/api/host/market/npm-packument';
import { createMarketSourceInitializer } from '@/shared/api/host/market/market-source-init';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import { reconcileProfileRows } from '@dsh-workbench/shared/host-internal/profile';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type { MarketJournal } from '@/shared/api/host/market/market-journal';
import { createMarketJournalStore } from '@/shared/api/host/market/market-journal-store';
import { portOf, providePort } from '@/kernel/host/host-ports';
import { installRunLogStore } from '@/shared/api/host/diag/run-log';
import { createReleaseBinInstaller, createReleaseBinRemover } from '@/shared/api/host/release/bin-release-install';
import type { GatePassStore } from './diy/diy-gate';
import type { PluginLedger } from './publish/plugin-ledger';
import type { PanelsService } from './service';
import { createMarketService } from './market-routes/market';
import { createMarketWriteRuntime } from './market-transaction/market-runtime';
import { createPublishPreflight } from './publish/publish-preflight';
import { createMarketLanding } from './market-transaction/market-landing';
import { marketDiscoverRoutes } from './market-routes/market-discover-routes';
import { marketSourcesRoutes, markSourceReadOnly } from './market-routes/market-sources-act';
import { marketActionRoutes } from './market-routes/market-action-routes';
import { marketSnapshotRoutes } from './market-routes/market-snapshot-routes';
import { createMarketSnapshotSource } from './market-transaction/market-snapshot-source';
import { marketInstalledPortsOf, marketInstalledRoutes } from './market-transaction/market-installed';
import { withMarketJournal } from './market-transaction/market-journal-write';
import { createMarketDiscover } from './market-routes/market-discover';
import { installedPlugins } from './publish/plugin-section';

export interface MarketJournalWireInput {
  readonly ctx: DshHostContext;
  readonly bumpFacts?: ((facts: readonly string[]) => void) | undefined;
}

export function wireMarketJournal(input: MarketJournalWireInput): MarketJournal {
  const journal = createMarketJournalStore(workbenchRoot()).journal;
  providePort(input.ctx, MARKET_JOURNAL_SERVICE, journal);
  input.ctx.effect?.(
    () =>
      journal.store.subscribe((reason) =>
        input.bumpFacts?.(reason === 'progress' ? [MARKET_JOURNAL_FACT] : [MARKET_FACT, MARKET_JOURNAL_FACT]),
      ),
    'panels: 市场 journal 变了就记市场事实',
  );
  return journal;
}

export function createProfileReconcile(
  ctx: DshHostContext,
): (rows: readonly string[]) => Promise<ProfileReload> {
  return async (rows) => {
    try {
      return await reconcileProfileRows(ctx, rows);
    } finally {
      portOf(ctx, UNITS_SERVICE)?.refreshNeeds();
    }
  };
}

export interface MarketWiringInput {
  readonly ctx: DshHostContext;
  readonly logger?: UnitMountDeps['logger'];
  readonly probe?: UnitMountDeps['probe'];
  readonly bumpFacts?: UnitMountDeps['bumpFacts'];
  readonly moduleManifests: () => readonly UnitManifest[];
  readonly supply: SupplyPort;
  readonly panels: PanelsService;
  readonly ledger: PluginLedger;
  readonly bundles: BundleManager | undefined;
  readonly seam: Seam | undefined;
  readonly git: GitRunner;
  readonly profileDir: string | null;
  readonly roster: () => InstalledRoster;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly reconcile: ReturnType<typeof createProfileReconcile>;
  readonly installedPackages: ReturnType<typeof createInstalledPackageReader>;
  readonly gates: GatePassStore;
  readonly inferredAuthor: (root: string, unit: string) => Promise<string | undefined>;
}

export function assembleMarket(input: MarketWiringInput) {
  const { ctx, supply, panels, ledger, profileDir, roster, readPrereleaseChannels, bundles, seam, probe } = input;
  const runtime = createMarketWriteRuntime({
    profileSupply: {
      command: cliCommandOf(ctx),
      supply,
      manifests: input.moduleManifests(),
      manifestsNow: input.moduleManifests,
      probe,
      seam,
      bundles,
      installed: (pkg) => roster().packageOf(pkg).module,
      modules: () => roster().modules(),
      workbench: (pkg) => roster().packageOf(pkg).profilePackage,
      readPrereleaseChannels,
      reconcile: input.reconcile,
      registries: supply.modules.createRegistryNotebook(profileDir),
      profileDir,
      installAnchor: dshInstallAnchorOf(ctx),
      ledger,
      references: () => {
        const gaps = roster().gaps();
        return gaps === undefined
          ? { trustworthy: false, unreadable: [] }
          : { trustworthy: gaps.length === 0, unreadable: gaps.map((gap: { pkg: string }) => gap.pkg) };
      },
      isReleased: (unit) => panels.isReleased(unit),
      dshHome: () => dshHome(),
      profileName: () => (profileDir === null ? null : basename(profileDir)),
    },
    ports: {
      installRelease: createReleaseBinInstaller(),
      removeReleaseBin: createReleaseBinRemover(),
      runLog: installRunLogStore(profileDir),
    },
    logging: {
      logger: input.logger,
      onUninstalled: (unit) => {
        panels.release(unit);
      },
      onInstalled: (unit) => {
        panels.accept(unit);
      },
    },
  });
  const market = createMarketService(runtime);
  const marketRoot = workbenchRoot();
  const marketJournal = wireMarketJournal({ ctx, bumpFacts: input.bumpFacts });
  const marketWithJournal = withMarketJournal(market, marketJournal.write);
  const marketSources = createMarketSourcesStore({ root: marketRoot, ...(input.logger === undefined ? {} : { logger: input.logger }) });
  const marketIndex = createMarketIndexReader({ root: marketRoot, runGit: input.git, ...(input.logger === undefined ? {} : { logger: input.logger }) });
  const marketPackuments = createNpmPackumentReader({ ...(input.logger === undefined ? {} : { logger: input.logger }) });
  const marketDocs = createMarketDocReader({
    root: marketRoot,
    runGit: input.git,
    packuments: marketPackuments,
    registryOf: (explicit, pkg) =>
      effectiveRegistryOf({
        explicit,
        pkg,
        profileDir,
        installed: roster().modules().find((one) => one.pkg === pkg),
        managerDefault: bundles === undefined ? async () => undefined : managerDefaultRegistryOf(bundles),
      }),
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
  const marketInit = createMarketSourceInitializer({ root: marketRoot, store: marketSources, runGit: input.git });
  const discover = createMarketDiscover({
    store: marketSources,
    reader: marketIndex,
    docs: marketDocs,
    installedDocs: (name, version, kind) => input.installedPackages.doc(name, version, kind),
    modules: () => roster().modules(),
    ...(profileDir === null ? {} : { profilePath: profileDir }),
    root: marketRoot,
    runGit: input.git,
    packuments: marketPackuments,
    defaultRegistry: bundles === undefined ? async () => undefined : managerDefaultRegistryOf(bundles),
    readPrereleaseChannels,
    ...(input.logger === undefined ? {} : { logger: input.logger }),
  });
  const snapshotSource = createMarketSnapshotSource({
    profileDir,
    modules: () => roster().modules(),
    readWorkbench: () => {
      const found = roster().packageOf(SHELL_PACKAGE).profilePackage;
      return found === undefined ? null : { pkg: found.pkg, installed: found.version, ...(found.local === true ? { local: true } : {}) };
    },
    readSources: () => marketSources.read(),
    cached: (source) => marketIndex.cached(source)?.index,
    dependencyOf: dependencyReader(profileDir),
    isNewer: supply.modules.isNewerVersion,
    preferred: (host) => marketSources.read().transports?.[host],
    readPrereleaseChannels,
    probeGit: (url) => hostRuntimeOf(input.ctx).gitProbe.probe(url, { timeoutMs: 4000, runGit: input.git }).then((one) => one.status),
    probeUnit: probe === undefined ? undefined : (unit) => probe(unit, { force: false }),
    plugins: () => installedPlugins({ ledger, check: false, supply: supply.env, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), ...(seam === undefined ? {} : { seam }) }),
    selfUpdate: () => adaptersOf(ctx).profile?.selfUpdateView(profileDir === null ? '' : basename(profileDir)) ?? null,
  });
  const marketLanding = createMarketLanding(marketJournal, () => snapshotSource.facts(), (targets) => snapshotSource.verify(targets));
  ctx.effect?.(() => marketLanding.start(), 'panels: 市场落地读按退避调度');
  const publishPreflight = createPublishPreflight(ctx, {
    gates: input.gates,
    root: (workspace, session) =>
      workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session),
    previewOf: publishPreviewOf,
    inferredAuthorOf: input.inferredAuthor,
  });
  const routes = {
    ...marketDiscoverRoutes(discover),
    ...marketSourcesRoutes(marketSources),
    ...marketSnapshotRoutes(marketJournal, () => snapshotSource.facts()),
    ...marketActionRoutes(marketJournal.query),
    ...marketInstalledRoutes(
      marketInstalledPortsOf({ sources: marketSources, index: marketIndex, snapshot: snapshotSource }),
      marketJournal.reads,
    ),
  };
  const tools = {
    market: marketWithJournal,
    marketSourceGateway: {
      read: () => marketSources.read(),
      init: marketInit,
      readOnly: (id: string) => markSourceReadOnly(marketSources, id),
    },
    categories: () => discover.snapshot(),
  };
  return {
    market: marketWithJournal,
    sources: marketSources,
    index: marketIndex,
    packuments: marketPackuments,
    docs: marketDocs,
    init: marketInit,
    discover,
    snapshot: snapshotSource,
    publishPreflight,
    reads: marketJournal.reads,
    routes,
    tools,
  };
}

export type MarketWiring = ReturnType<typeof assembleMarket>;
