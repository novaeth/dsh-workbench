import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext, LongTaskTreeRegistry } from '@dsh-workbench/shared/host-internal/base';
import type { RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { UnitOwnedFace } from '@dsh-workbench/shared/host-internal/unit';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import {
  DIY_DEBUG_SERVICE,
  DIY_RECORD_SERVICE,
  MCP_TOOLS_SERVICE,
  TOOLBOX_SERVICE,
  PANELS_SERVICE,
} from '@dsh-workbench/shared/host-internal/base';
import { dshHome, workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { createDebugStore, createRecordStore } from '@dsh-workbench/shared/host-internal/diy';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { isShippedApplication } from '@dsh-workbench/shared/host-internal/profile';
import { dshInstallAnchorOf } from '@dsh-workbench/shared/host-internal/runtime';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { SHELL_PACKAGE } from '@dsh-workbench/shared/host-internal/shell';
import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import type { SupplyPort, ToolboxPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { InstalledRoster } from '@dsh-workbench/shared/host-internal/supply';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { portOf, providePort } from '@/kernel/host/host-ports';
import { basename, join } from 'node:path';
import { registeredWorkspacePathOf } from '@/shared/api/host/workbench/workspace-root';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { cliCommandOf } from '@dsh-workbench/shared/host-internal/runtime';
import { panelsApprovalFor } from './model/approval/approval-policy';
import { panelsParseTable } from './model/tools/parse-table';
import type { PanelApprovalProbes } from './model/approval/approval-policy';
import { unitsOf } from './model/diy/diy-context';
import { readDesignOfModule } from '@/shared/api/host/diy/diy-modules';
import { publishPreviewOf } from '@/shared/api/host/diy-recon/diy-publish-preview';
import { inferredAuthorOf } from '@/shared/api/host/publish/publish-readiness';
import { stopObservers, withObserverCleanup } from './model/diy-browser/diy-observers';
import { diyDebugRoutes, diyRecordRoutes } from './model/diy/diy-live-routes';
import { wireOf } from './model/diy-browser/diy-browser';
import { releaseQuietly } from './model/diy-record/diy-record';
import { createMarketService } from './model/market-routes/market';
import { createProfileReconcile } from './model/market-transaction/market-reconcile';
import { createMarketDiscover } from './model/market-routes/market-discover';
import { marketDiscoverRoutes } from './model/market-routes/market-discover-routes';
import { marketInstalledPortsOf, marketInstalledRoutes, transportOfSpec } from './model/market-transaction/market-installed';
import { dependencyReader } from '@/shared/api/host/workbench/profile-dependencies';
import { probeGitAddressCached } from '@/shared/api/host/git/git-probe';
import { createGitRunner, runGitProcess } from '@/shared/api/host/git/git-process';
import { toolchainStampOf } from '@/shared/api/host/diy/diy-toolchain';
import { markSourceReadOnly, marketSourcesAction, marketSourcesRoutes } from './model/market-routes/market-sources-act';
import { packageRegistryAction } from './model/market-routes/package-registry-act';
import { publishPreviewRoutes } from './model/publish/publish-preview-routes';
import { createPublishPreflight } from './model/publish/publish-preflight';
import { createMarketIndexReader } from '@/shared/api/host/market/market-index-fetch';
import { createMarketDocReader } from '@/shared/api/host/market/market-doc';
import { createInstalledPackageReader } from '@/shared/api/host/module/installed-package';
import { createMarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import { effectiveRegistryOf, managerDefaultRegistryOf } from '@/shared/api/host/market/effective-registry';
import { createNpmPackumentReader } from '@/shared/api/host/market/npm-packument';
import { createMarketSourceInitializer } from '@/shared/api/host/market/market-source-init';
import { dispatchMarket } from './model/market-routes/market-dispatch';
import { wireMarketJournal } from './model/market-transaction/market-journal-wire';
import { withMarketJournal } from './model/market-transaction/market-journal-write';
import { marketActionRoutes } from './model/market-routes/market-action-routes';
import { marketSnapshotRoutes } from './model/market-routes/market-snapshot-routes';
import { createMarketSnapshotSource } from './model/market-transaction/market-snapshot-source';
import { applyPanelsPref, PANELS_PREF_RESOURCE } from './model/tools/prefs';
import { panelsFactsOf } from './model/unit/handoff';
import { createPanelsService } from './model/service';
import { panelRoutes } from './model/routes';
import { prereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { createPluginLedger } from './model/publish/plugin-ledger';
import { pluginPanelRefs } from './model/publish/plugin-panel';
import { installedPlugins, pluginRoutes } from './model/publish/plugin-section';
import { createMarketLanding } from './model/market-transaction/market-landing';
import { pluginDirOf } from './model/publish/plugin-name';
import { installedPackageRoutes } from './model/market-routes/installed-package-routes';
import { createToolbox } from './model/tools/toolbox';
import { flowPacksOf } from './model/flow/step-guidance';
import { registerDiyFlowPrompt } from './model/flow/diy-flow-prompt';
import { createFlowHost } from '@dsh-workbench/shared/host-internal/flow';
import { DIY_BOARD_FLOW } from './model/flow/definitions';
import { BEFORE_FLOW, deniedAtStep } from './model/flow/definitions';
import { createDiyFlowRuns } from './model/flow/runs';
import { recordFlowOf } from './model/flow/runs';
import { diyFlowRoutes } from './model/flow/step-tool';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import {
  affectedUnitsOf,
  denyReasonOf,
  hiddenUnitToolsOf,
  moduleDenyReasonOf,
  moduleManifestsOf,
  pluginDenyReasonOf,
  publishApprovalOf,
  recordUrlDenyReasonOf,
  visibleUnitsOf,
  type ToolDenySets,
} from './model/policy/panels-policy';
import { installRunLogStore } from '@/shared/api/host/diag/run-log';
import { createReleaseBinInstaller, createReleaseBinRemover } from '@/shared/api/host/release/bin-release-install';
import { registerUnitSkills } from './model/unit/unit-skills';
import { registerPanelsToolSurface } from './model/tools/tool-surface';
import { unitSkillsDepsOf } from './model/unit/unit-catalog';
import { panelsUnit, screenOnlyToolsFor } from './unit';
import { createWorkbenchState, mountWorkbenchState, WORKBENCH_STATE } from './model/runtime-state';

export const workbenchStateHost = { mount: mountWorkbenchState };
export const diyFlowPromptHost = { register: registerDiyFlowPrompt };
export const panelsHost: UnitOwnedFace = {
  unit: panelsUnit.id,
  manifest: panelsUnit,
  mount({ ctx: moduleCtx, logger, manifests, ownedUnits, installable, probe, store, values, bumpFacts, longTasks, longTaskRuns }) {
    const ctx = moduleCtx as unknown as DshHostContext;
    const providedState = portOf(ctx, WORKBENCH_STATE);
    const diyState = providedState ?? createWorkbenchState({ ...(logger === undefined ? {} : { logger }) });
    if (providedState === undefined) {
      ctx.effect?.(() => () => diyState.dispose(), 'panels: 卸载时收起 DIY 运行时状态');
    }
    const adapters = adaptersOf(ctx);
    const supply: SupplyPort = { env: adapters.supply, modules: adapters.modules };
    const pluginDir = supply.modules.vendorPluginsDir?.();
    const pluginManifest = supply.modules.pluginManifestFile?.();
    const ledger = createPluginLedger({
      store,
      home: supply.modules.isolatedHome(),
      ...(pluginDir === undefined || pluginManifest === undefined
        ? {}
        : { pluginFiles: { dir: pluginDir, manifest: pluginManifest } }),
    });
    const panels = createPanelsService({
      manifests,
      store,
      owned: ownedUnits,
      plugins: () => pluginPanelRefs(ledger),
      logger,
    });
    providePort(ctx, PANELS_SERVICE, panels);
    const visibleUnits = (workspace: string | null): ReadonlySet<string> =>
      visibleUnitsOf({
        manifests: manifests(),
        boards: panels.boards(workspace),
        owned: new Set(ownedUnits()),
      });
    const diyRuns = createDiyFlowRuns({
      host: createFlowHost(),
      flow: DIY_BOARD_FLOW,
      onEnd: () => {},
    });
    ctx.effect?.(() => () => diyRuns.dispose(), 'panels: 卸载时中止未完成的流程');
    const toolbox = createToolbox({
      manifests,
      visibleUnits,
      mcp: () => portOf(ctx, MCP_TOOLS_SERVICE)?.servers() ?? [],
      flowDenied: (context) => {
        if (context.preset !== DIY_PRESET_ID || context.session === null) return [];
        const step = diyRuns.stepOf(context.session);
        return [...(step === null ? BEFORE_FLOW : deniedAtStep(step))];
      },
    });
    const toolboxPort: ToolboxPort = {
      packsOf: (session, preset) => toolbox.packsOf(session, preset),
    };
    providePort(ctx, TOOLBOX_SERVICE, toolboxPort);
    const offAutoPacks = diyRuns.subscribe((session) => {
        const step = diyRuns.stepOf(session);
        if (step === null) {
          toolbox.clearAuto(session);
          return;
        }
        toolbox.autoOpen(session, flowPacksOf(step.id));
    });
    ctx.effect?.(() => () => offAutoPacks(), 'panels: 流程步自动开 DIY 子包（单调加开，结束收回）');
    const installRuns: LongTaskTreeRegistry | undefined = longTasks?.define({
      key: 'install',
      stoppable: false,
      stages: [
        {
          id: 'install',
          title: '安装并生效',
          run: ({ payload }) =>
            new Promise<void>((resolve, reject) => {
              (payload as { settle: (error?: unknown) => void }).settle = (error) =>
                error === undefined ? resolve() : reject(error);
            }),
        },
      ],
    });
    const debug = withObserverCleanup(createDebugStore(), (workspace) => stopObservers(ctx, workspace, diyState.live), logger);
    providePort(ctx, DIY_DEBUG_SERVICE, debug);
    const base = createRecordStore();
    const record: RecordStore = {
      ...base,
      release: (state) => {
        const wireNow = wireOf(ctx);
        if (wireNow.bridge === undefined) return Promise.resolve({ tab: false, capture: false });
        return releaseQuietly({
          record: diyState.record,
          live: diyState.live,
          session: BROWSER_RECORD_SESSION,
          url: state.url,
          captureFile: state.captureFile,
        });
      },
    };
    providePort(ctx, DIY_RECORD_SERVICE, record);

    const profileDir = supply.modules.profileDirOf(ctx);
    const installedPackages = createInstalledPackageReader({
      profileDir,
      sharedLibsDir: join(supply.modules.isolatedRoot(), 'libs', 'node_modules'),
      pluginDirOf: (pkg) => {
        const entry = ledger.read(pkg);
        return entry === undefined ? undefined : pluginDirOf(entry, ledger.pluginFiles);
      },
    });
    const readPrereleaseChannels = prereleaseChannelsOf(ctx);
    const reconcile = createProfileReconcile(ctx);
    const seam = seamOf(ctx);
    const git = seam === undefined ? runGitProcess : createGitRunner(seam);
    const inferredAuthor = (root: string, unit: string) => inferredAuthorOf(root, unit, git);
    const moduleManifests = (): readonly UnitManifest[] =>
      moduleManifestsOf({ manifests: manifests(), installable: installable === undefined ? undefined : installable() });
    const bundles = supply.modules.readBundleManager(ctx);
    const roster = (): InstalledRoster => supply.modules.installedRoster(profileDir);
    const market = createMarketService({
      manifests: moduleManifests(),
      manifestsNow: moduleManifests,
      ...(probe === undefined ? {} : { probe }),
      seam,
      command: cliCommandOf(ctx),
      supply,
      bundles,
      installRelease: createReleaseBinInstaller(),
      removeReleaseBin: createReleaseBinRemover(),
      installed: (pkg) => roster().packageOf(pkg).module,
      modules: () => roster().modules(),
      workbench: (pkg) => roster().packageOf(pkg).profilePackage,
      readPrereleaseChannels,
      reconcile,
      registries: supply.modules.createRegistryNotebook(profileDir),
      profileDir, installAnchor: dshInstallAnchorOf(ctx),
      ledger,
      references: () => {
        const gaps = roster().gaps();
        return gaps === undefined
          ? { trustworthy: false, unreadable: [] }
          : { trustworthy: gaps.length === 0, unreadable: gaps.map((gap: { pkg: string }) => gap.pkg) };
      },
      onUninstalled: (unit) => {
        panels.release(unit);
      },
      onInstalled: (unit) => {
        panels.accept(unit);
      },
      isReleased: (unit) => panels.isReleased(unit),
      dshHome: () => dshHome(),
      profileName: () => (profileDir === null ? null : basename(profileDir)),
      logger,
      runLog: installRunLogStore(profileDir),
    });

    const marketRoot = workbenchRoot();
    const marketJournal = wireMarketJournal({ ctx, bumpFacts });
    const marketWithJournal = withMarketJournal(market, marketJournal.write);
    const snapshotSource = createMarketSnapshotSource({
      profileDir,
      modules: () => roster().modules(),
      readWorkbench: () => {
        const found = roster().packageOf(SHELL_PACKAGE).profilePackage;
        return found === undefined ? null : { pkg: found.pkg, installed: found.version, ...(found.local === true ? { local: true } : {}) };
      },
      readSources: () => marketSources.read(), cached: (source) => marketIndex.cached(source)?.index,
      dependencyOf: dependencyReader(profileDir), isNewer: supply.modules.isNewerVersion,
      preferred: (host) => marketSources.read().transports?.[host],
      readPrereleaseChannels,
      probeGit: (url) => probeGitAddressCached(url, { timeoutMs: 4000, runGit: git }).then((one) => one.status),
      probeUnit: probe === undefined ? undefined : (unit) => probe(unit, { force: false }),
      plugins: () => installedPlugins({ ledger, check: false, supply: supply.env, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), ...(seam === undefined ? {} : { seam }) }),
      selfUpdate: () => adaptersOf(ctx).profile.selfUpdateView(profileDir === null ? '' : basename(profileDir)) ?? null,
    });
    const marketLanding = createMarketLanding(marketJournal, () => snapshotSource.facts(), (targets) => snapshotSource.verify(targets));
    ctx.effect?.(() => marketLanding.start(), 'panels: 市场落地读按退避调度');
    const marketSources = createMarketSourcesStore({ root: marketRoot, ...(logger === undefined ? {} : { logger }) });
    const marketIndex = createMarketIndexReader({ root: marketRoot, runGit: git, ...(logger === undefined ? {} : { logger }) });
    const marketPackuments = createNpmPackumentReader({ ...(logger === undefined ? {} : { logger }) });
    const marketDocs = createMarketDocReader({
      root: marketRoot,
      runGit: git,
      packuments: marketPackuments,
      registryOf: (explicit, pkg) =>
        effectiveRegistryOf({
          explicit,
          pkg,
          profileDir,
          installed: roster().modules().find((one) => one.pkg === pkg),
          managerDefault: bundles === undefined ? async () => undefined : managerDefaultRegistryOf(bundles),
        }),
      ...(logger === undefined ? {} : { logger }),
    });
    const marketInit = createMarketSourceInitializer({ root: marketRoot, store: marketSources, runGit: git });
    const discover = createMarketDiscover({
      store: marketSources,
      reader: marketIndex,
      docs: marketDocs,
      installedDocs: (name, version, kind) => installedPackages.doc(name, version, kind),
      modules: () => roster().modules(),
      ...(profileDir === null ? {} : { profilePath: profileDir }),
      root: marketRoot,
      runGit: git,
      packuments: marketPackuments,
      defaultRegistry: bundles === undefined ? async () => undefined : managerDefaultRegistryOf(bundles),
      readPrereleaseChannels,
      ...(logger === undefined ? {} : { logger }),
    });

    const publishPreflight = createPublishPreflight(ctx, {
      gates: diyState.gates,
      toolchainStampOf,
      root: (workspace, session) =>
        workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session),
      previewOf: publishPreviewOf,
      inferredAuthorOf: inferredAuthor,
    });
    const approvalProbes: PanelApprovalProbes = {
      switchDenyOf: (id) => panels.switchDenyOf(id),
      moduleDenyOf: (unit) =>
        moduleDenyReasonOf({
          unit,
          moduleIds: moduleManifests().map((manifest) => manifest.id),
          profileUnits: () => roster().modules().map((module) => module.unit),
        }),
      debugOf: () => debug.live(Date.now()),
      pluginDenyOf: (name, updating) => {
        const entry = ledger.read(name) ?? ledger.heldAsPlugin(name);
        return pluginDenyReasonOf({
          name,
          updating,
          entry,
          known: () => ledger.list().map((one) => one.name ?? one.package),
          registry: entry === undefined ? undefined : (userRegistryOf(profileDir, entry.package) ?? entry.registry),
        });
      },
      debugUnitsOf: (workspace, session) => {
        const root = workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session);
        return root === null ? [] : unitsOf(ctx, root).units.map((one) => one.unit);
      },
      recordUrlDenyOf: ({ unit, url, workspace, session }) => {
        const root = workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session);
        if (root === null) return undefined;
        return recordUrlDenyReasonOf({ unit, url, units: unitsOf(ctx, root).units, designOf: readDesignOfModule });
      },
    };

    const deployment = hostSurface({ profile: profileDir === null ? undefined : basename(profileDir) }).deployment;

    const denySets = (context: ToolScopeContext): ToolDenySets => {
      const surface = hostSurface({ profile: profileDir === null ? undefined : basename(profileDir) });
      return {
        packs: toolbox.deniedTools(context),
        hiddenUnitOf: hiddenUnitToolsOf({
          manifests: manifests(),
          boards: panels.boards(context.workspace),
          owned: new Set(ownedUnits()),
        }),
        screen: new Set<string>(screenOnlyToolsFor(surface.capabilities.pageDebug)),
      };
    };

    return {
      routes: {
        ...panelRoutes(panels, values),
        ...pluginRoutes({ ledger, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), supply: supply.env, journal: marketJournal.reads, ...(seam === undefined ? {} : { seam }), readPrereleaseChannels }),
        ...diyDebugRoutes(debug),
        ...diyFlowRoutes(diyRuns),
        ...diyRecordRoutes(record),
        ...marketDiscoverRoutes(discover),
        ...marketSourcesRoutes(marketSources),
        ...marketSnapshotRoutes(marketJournal, () => snapshotSource.facts()),
        ...marketActionRoutes(marketJournal.query),
        ...marketInstalledRoutes(
          marketInstalledPortsOf({ sources: marketSources, index: marketIndex, snapshot: snapshotSource }),
          marketJournal.reads,
        ),
        ...installedPackageRoutes((pkg) => installedPackages.info(pkg)),
        ...publishPreviewRoutes(
          { registered: (workspace, session) => registeredWorkspacePathOf(ctx, workspace, session) },
          inferredAuthor,
        ),
      },
      registerTools: () => [
        ...registerPanelsToolSurface(ctx, {
          toolbox,
          panels,
          ...(values === undefined ? {} : { values }),
          market: marketWithJournal,
          marketSourceGateway: {
            read: () => marketSources.read(),
            init: marketInit,
            readOnly: (id) => markSourceReadOnly(marketSources, id),
          },
          categories: () => discover.snapshot(),
          debug,
          previewOf: publishPreviewOf,
          inferredAuthorOf: inferredAuthor,
          state: diyState,
          readPrereleaseChannels,
          ...(installRuns === undefined ? {} : { installRuns }),
          record,
          recordFlow: recordFlowOf(diyRuns),
          deployment,
          ...(longTaskRuns === undefined ? {} : { longTaskRuns }),
          diyRuns,
        }),
        ...registerUnitSkills(
          unitSkillsDepsOf({
            ctx,
            manifests,
            toolbox,
            panels,
            ...(logger === undefined ? {} : { logger }),
            workspaceOf: (cwd) => registeredWorkspacePathOf(ctx, cwd),
          }),
        ),
      ],
      factsOf: (call) => panelsFactsOf(call, manifests()),
      parses: panelsParseTable(),
      needsApproval: panelsApprovalFor({
        longTaskRuns,
        recording: () => record.live(Date.now()),
        publishPreview: ({ workspace, session, unit, author, source }) =>
          publishApprovalOf(
            {
              root: workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session),
              unit,
              author,
              source,
            },
            { previewOf: publishPreviewOf },
          ),
        marketSources,
        planStepOf: (session) => diyRuns.stepOf(session),
        publishPreflight,
        probes: approvalProbes,
        planInputOf: (session) => diyRuns.inputOf(session),
      }),
      gate: {
        deniedTools: (context) => {
          const sets = denySets(context);
          return [...new Set([...sets.packs, ...sets.hiddenUnitOf.keys(), ...sets.screen])];
        },
        denyReason: (tool, context) =>
          denyReasonOf({
            tool,
            context,
            sets: denySets(context),
            closedPackOf: toolbox.closedPackOf,
          }),
        subscribe: (listener) => {
          const offFlow = diyRuns.subscribe(() => listener());
          const offPanels = panels.subscribe(listener);
          const offBox = toolbox.subscribe(listener);
          return () => {
            offFlow();
            offPanels();
            offBox();
          };
        },
      },
      actions: [
        marketSourcesAction(marketSources, marketInit),
        packageRegistryAction({
          profileDir,
          specOf: (pkg) => dependencyReader(profileDir)(pkg),
          installed: (pkg) => {
            const found = roster().packageOf(pkg).module;
            return found.kind === 'module' ? found : undefined;
          },
          plugin: (pkg) => ledger.read(pkg),
          workbench: (pkg) => roster().packageOf(pkg).profilePackage,
          effective: (pkg) => {
            const plugin = ledger.read(pkg);
            if (plugin !== undefined) return userRegistryOf(profileDir, pkg) ?? plugin.registry;
            const one = roster().packageOf(pkg);
            return one.module.kind === 'module' ? one.module.registry : one.profilePackage?.registry;
          },
        }),
      ],
      prefs: { resource: PANELS_PREF_RESOURCE, handle: (payload: unknown) => applyPanelsPref(panels, payload) },
      provision: {
        handle: async (request) => {
          const result = await dispatchMarket(marketWithJournal, request);
          const application = (result as { readonly change?: { readonly application?: string } }).change
            ?.application;
          if (
            request.spec !== undefined &&
            isShippedApplication(application)
          ) {
            const used = transportOfSpec(request.spec);
            if (used !== undefined) await marketSources.rememberTransport(used.host, used.kind);
          }
          return result;
        },
        affectedUnits: (request) => affectedUnitsOf(manifests(), request),
      },
    };
  },
};
