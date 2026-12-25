import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext, LongTaskTreeRegistry, RecordStore, UnitOwnedFace } from '@dsh-workbench/shared/host';
import { DIY_DEBUG_SERVICE, DIY_RECORD_SERVICE, MCP_TOOLS_SERVICE, TOOLBOX_SERVICE, adaptersOf, createDebugStore, createRecordStore, dshInstallAnchorOf, hostSurface, supplyNeedsOf, PANELS_SERVICE, SHELL_PACKAGE, dshHome, seamOf, supplyPortOf, userRegistryOf, workbenchRoot } from '@dsh-workbench/shared/host';
import type { McpToolsPort, ToolboxPort, ToolScopeContext } from '@dsh-workbench/shared/host';
import { basename, join } from 'node:path';
import { registeredWorkspacePathOf } from '@/shared/api/host/workbench/workspace-root';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host';
import { cliCommandOf } from '@dsh-workbench/shared/host';
import { panelsApprovalFor } from './model/approval/approval-policy';
import { panelsParseTable } from './model/tools/parse-table';
import type { PanelApprovalProbes } from './model/approval/approval-prechecks';
import { resolveScope } from './model/config';
import { registerLongTaskTools } from './model/tools/long-task-tools';
import { registerDiyTools } from './model/diy/diy-tools';
import { unitsOf } from './model/diy/diy-context';
import { foreignDomainText } from './model/diy-record/diy-record';
import { readDesignOfModule } from '@/shared/api/host/diy/diy-modules';
import { inferredAuthorOf, publishPreviewOf } from '@/shared/api/host/diy-recon/diy-publish-preview';
import { stopObservers, withObserverCleanup } from './model/diy-browser/diy-observers';
import { diyDebugRoutes } from './model/diy-browser/diy-debug-routes';
import { diyRecordRoutes } from './model/diy-record/diy-record-routes';
import { registerRecordTools } from './model/diy-record/diy-record-tools';
import { releaseQuietly } from './model/diy-record/diy-record';
import { createMarketService } from './model/market-routes/market';
import { createProfileReconcile } from './model/market-update/market-reconcile';
import { createMarketDiscover } from './model/market-routes/market-discover';
import { marketDiscoverRoutes } from './model/market-routes/market-discover-routes';
import { marketInstalledPortsOf, marketInstalledRoutes, transportOfSpec } from './model/market-install/market-installed';
import { dependencyReader } from '@/shared/api/host/workbench/profile-dependencies';
import { probeGitAddressCached } from '@/shared/api/host/git/git-probe';
import { createGitRunner, runGitProcess } from '@/shared/api/host/git/git-process';
import { toolchainStampOf } from '@/shared/api/host/diy-recon/diy-surface';
import { markSourceReadOnly, marketSourcesAction, marketSourcesRoutes } from './model/market-routes/market-sources-act';
import { packageRegistryAction } from './model/market-routes/package-registry-act';
import { publishPreviewRoutes } from './model/publish/publish-preview-routes';
import { createPublishPreflight } from './model/publish/publish-preflight';
import { createMarketIndexReader } from '@/shared/api/host/market/market-index-fetch';
import { createMarketDocReader } from '@/shared/api/host/market/market-doc';
import { createInstalledPackageReader } from '@/shared/api/host/module/installed-package';
import { createMarketSourcesStore } from '@/shared/api/host/market/market-sources-store';
import { createMarketSourceInitializer } from '@/shared/api/host/market/market-source-init';
import { affectedUnitsOf } from './model/market-install/market-dependency';
import { dispatchMarket } from './model/market-routes/market-dispatch';
import { wireMarketJournal } from './model/market-install/market-journal-wire';
import { withMarketJournal } from './model/market-install/market-journal-write';
import { marketActionRoutes } from './model/market-routes/market-action-routes';
import { marketSnapshotRoutes } from './model/market-routes/market-snapshot-routes';
import { createMarketSnapshotSource } from './model/market-update/market-snapshot-source';
import { registerMarketTools } from './model/market-routes/market-tools';
import { applyPanelsPref, PANELS_PREF_RESOURCE } from './model/tools/prefs';
import { panelsFactsOf } from './model/unit/handoff';
import { createPanelsService } from './model/service';
import { panelRoutes } from './model/routes';
import { WORKBENCH_SETTINGS_SERVICE, type WorkbenchSettingsStore } from '@/shared/api/host/workbench/workbench-settings';
import { createPluginLedger } from './model/publish/plugin-ledger';
import { pluginPanelRefs } from './model/publish/plugin-panel';
import { installedPlugins, pluginRoutes } from './model/publish/plugin-section';
import { createMarketLanding } from './model/market-install/market-landing';
import { pluginDirOf } from './model/publish/plugin-name';
import { installedPackageRoutes } from './model/market-routes/installed-package-routes';
import { registerPanelTools } from './model/tools/tools';
import { createToolbox, flowPacksOf } from './model/tools/toolbox';
import { createFlowHost } from '@dsh-workbench/shared/host';
import { DIY_BOARD_FLOW } from './model/flow/definitions';
import { BEFORE_FLOW, deniedAtStep } from './model/flow/gate';
import { registerDiyPlanTool } from './model/flow/plan-tool';
import { registerDiyStepTool } from './model/flow/step-tool';
import { createDiyFlowRuns } from './model/flow/runs';
import { recordFlowOf } from './model/flow/record-flow';
import { diyFlowRoutes } from './model/flow/routes';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { absentScreenReason, diyManageAbsentReason, offBoardReason, packClosedReason } from './model/tools/closed-tool';
import { registerToolboxTools } from './model/tools/toolbox-tools';
import { registerDiagnoseTools } from './model/tools/diag-tool';
import { installRunLogStore } from '@/shared/api/host/diag/run-log';
import { createReleaseBinInstaller, createReleaseBinRemover } from '@/shared/api/host/release/bin-release-install';
import { registerUnitSkills } from './model/unit/unit-skills';
import { unitSkillsDepsOf } from './model/unit/unit-catalog';
import { panelsUnit, screenOnlyToolsFor } from './unit';
import { createWorkbenchState, mountWorkbenchState, WORKBENCH_STATE, type WorkbenchState } from './model/runtime-state';

export const workbenchStateHost = { mount: mountWorkbenchState };
export const panelsHost: UnitOwnedFace = {
  unit: panelsUnit.id,
  manifest: panelsUnit,
  mount({ ctx: moduleCtx, logger, manifests, ownedUnits, installable, probe, store, values, bumpFacts, longTasks, longTaskRuns }) {
    const ctx = moduleCtx as unknown as DshHostContext;
    const providedState = ctx.get(WORKBENCH_STATE) as WorkbenchState | undefined;
    const diyState = providedState ?? createWorkbenchState({ ...(logger === undefined ? {} : { logger }) });
    if (providedState === undefined) {
      ctx.effect?.(() => () => diyState.dispose(), 'panels: 卸载时收起 DIY 运行时状态');
    }
    const supply = supplyPortOf(ctx);
    const runtimeLabel = adaptersOf(ctx).runtime.profile?.(ctx)?.label ?? '';
    const runtimeField = supply.pluginRuntimeField?.() ?? '';
    const pluginDir = supply.vendorPluginsDir?.();
    const pluginManifest = supply.pluginManifestFile?.();
    const ledger = createPluginLedger({
      store,
      home: supply.isolatedHome(),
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
    ctx.provide(PANELS_SERVICE, panels);
    const visibleUnits = (workspace: string | null): ReadonlySet<string> => {
      const boards = panels.boards(workspace);
      const owned = new Set(ownedUnits());
      return new Set(
        manifests()
          .filter((manifest) => owned.has(manifest.id) || resolveScope({ id: manifest.id, boards }))
          .map((manifest) => manifest.id),
      );
    };
    const diyRuns = createDiyFlowRuns({
      host: createFlowHost(),
      flow: DIY_BOARD_FLOW,
      onEnd: () => {},
    });
    ctx.effect?.(() => () => diyRuns.dispose(), 'panels: 卸载时中止未完成的流程');
    const toolbox = createToolbox({
      manifests,
      visibleUnits,
      mcp: () => (ctx.get(MCP_TOOLS_SERVICE) as McpToolsPort | undefined)?.servers() ?? [],
      flowDenied: (context) => {
        if (context.preset !== DIY_PRESET_ID || context.session === null) return [];
        const step = diyRuns.stepOf(context.session);
        return [...(step === null ? BEFORE_FLOW : deniedAtStep(step))];
      },
    });
    const toolboxPort: ToolboxPort = {
      packsOf: (session, preset) => toolbox.packsOf(session, preset),
    };
    ctx.provide(TOOLBOX_SERVICE, toolboxPort);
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
    ctx.provide(DIY_DEBUG_SERVICE, debug);
    const base = createRecordStore();
    const record: RecordStore = {
      ...base,
      release: (state) => {
        const seamNow = seamOf(ctx);
        if (seamNow === undefined) return Promise.resolve({ tab: false, capture: false });
        return releaseQuietly({
          record: diyState.record,
          live: diyState.live,
          seam: seamNow,
          command: cliCommandOf(ctx),
          session: BROWSER_RECORD_SESSION,
          url: state.url,
          captureFile: state.captureFile,
        });
      },
    };
    ctx.provide(DIY_RECORD_SERVICE, record);

    const profileDir = supply.profileDirOf(ctx);
    const installedPackages = createInstalledPackageReader({
      profileDir,
      sharedLibsDir: join(supply.isolatedRoot(), 'libs', 'node_modules'),
      pluginDirOf: (pkg) => {
        const entry = ledger.read(pkg);
        return entry === undefined ? undefined : pluginDirOf(entry, ledger.pluginFiles);
      },
    });
    const prereleaseChannels = (): readonly string[] =>
      (ctx.get(WORKBENCH_SETTINGS_SERVICE) as WorkbenchSettingsStore | undefined)?.read().prereleaseChannels ?? [];
    const reconcile = createProfileReconcile(ctx);
    const seam = seamOf(ctx);
    const git = seam === undefined ? runGitProcess : createGitRunner(seam);
    const inferredAuthor = (root: string, unit: string) => inferredAuthorOf(root, unit, git);
    const moduleManifests = (): readonly UnitManifest[] => {
      const list = manifests();
      if (installable === undefined) return list.filter((manifest) => supplyNeedsOf(manifest).length > 0);
      const ids = new Set(installable());
      return list.filter((manifest) => ids.has(manifest.id));
    };
    const bundles = supply.readBundleManager(ctx);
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
      installed: (pkg) => supply.readInstalledModule(profileDir, pkg),
      modules: () => supply.profileModules(profileDir),
      workbench: (pkg) => supply.readProfilePackage(profileDir, pkg),
      prereleaseChannels,
      reconcile,
      registries: supply.createRegistryNotebook(profileDir),
      profileDir, installAnchor: dshInstallAnchorOf(ctx),
      ledger,
      references: () => {
        const gaps = supply.declarationGaps(profileDir);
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
    const marketWithJournal = withMarketJournal(market, marketJournal);
    const snapshotSource = createMarketSnapshotSource({
      profileDir,
      modules: () => supply.profileModules(profileDir) ?? [],
      readWorkbench: () => {
        const found = supply.readProfilePackage(profileDir, SHELL_PACKAGE);
        return found === undefined ? null : { pkg: found.pkg, installed: found.version, ...(found.local === true ? { local: true } : {}) };
      },
      readSources: () => marketSources.read(), cached: (source) => marketIndex.cached(source)?.index,
      dependencyOf: dependencyReader(profileDir), isNewer: supply.isNewerVersion,
      preferred: (host) => marketSources.read().transports?.[host],
      probeGit: (url) => probeGitAddressCached(url, { timeoutMs: 4000, runGit: git }).then((one) => one.status),
      probeUnit: probe === undefined ? undefined : (unit) => probe(unit, { force: false }),
      plugins: () => installedPlugins({ ledger, check: false, supply, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), ...(seam === undefined ? {} : { seam }) }),
      selfUpdate: () => adaptersOf(ctx).profile.selfUpdateView(profileDir === null ? '' : basename(profileDir)) ?? null,
    });
    const marketLanding = createMarketLanding(marketJournal, () => snapshotSource.facts(), (targets) => snapshotSource.verify(targets));
    ctx.effect?.(() => marketLanding.start(), 'panels: 市场落地读按退避调度');
    const marketSources = createMarketSourcesStore({ root: marketRoot, ...(logger === undefined ? {} : { logger }) });
    const marketIndex = createMarketIndexReader({ root: marketRoot, runGit: git, ...(logger === undefined ? {} : { logger }) });
    const marketDocs = createMarketDocReader({ root: marketRoot, runGit: git, ...(logger === undefined ? {} : { logger }) });
    const marketInit = createMarketSourceInitializer({ root: marketRoot, store: marketSources, runGit: git });
    const discover = createMarketDiscover({
      store: marketSources,
      reader: marketIndex,
      docs: marketDocs,
      installedDocs: (name, version, kind) => installedPackages.doc(name, version, kind),
      modules: () => supply.profileModules(profileDir),
      ...(profileDir === null ? {} : { profilePath: profileDir }),
      defaultRegistry: async () => {
        try {
          return (await bundles?.registries())?.resolved ?? undefined;
        } catch {
          return undefined;
        }
      },
      seam,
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
      moduleDenyOf: (unit) => {
        if (moduleManifests().some((manifest) => manifest.id === unit)) return undefined;
        if ((supply.profileModules(profileDir) ?? []).some((module) => module.unit === unit)) return undefined;
        return `没有这个模块：${unit}（可用：${moduleManifests().map((manifest) => manifest.id).join(', ') || '（空）'}）`;
      },
      debugOf: () => debug.live(Date.now()),
      pluginDenyOf: (name, updating) => {
        const entry = ledger.read(name) ?? ledger.heldAsPlugin(name);
        if (entry === undefined) {
          const known = ledger.list().map((one) => one.name ?? one.package);
          return `插件记录中没有「${name}」（包名与插件名均可）；已安装插件：${known.join('、') || '（空）'}`;
        }
        const registry = userRegistryOf(profileDir, entry.package) ?? entry.registry;
        if (updating && (entry.local === true || registry === undefined)) {
          return `「${entry.package}」从本地安装，没有可查询的新版本。`;
        }
        return undefined;
      },
      debugUnitsOf: (workspace, session) => {
        const root = workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session);
        return root === null ? [] : unitsOf(ctx, root).units.map((one) => one.unit);
      },
      recordUrlDenyOf: ({ unit, url, workspace, session }) => {
        const root = workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session);
        if (root === null) return undefined;
        const found = unitsOf(ctx, root).units.find((one) => one.unit === unit);
        if (found === undefined || found.dir === '') return undefined;
        const foreign = foreignDomainText(readDesignOfModule(found.dir), url);
        return foreign === '' ? undefined : foreign;
      },
    };

    const deployment = hostSurface({ profile: profileDir === null ? undefined : basename(profileDir) }).deployment;

    const denySets = (context: ToolScopeContext) => {
      const boards = panels.boards(context.workspace);
      const owned = new Set(ownedUnits());
      const surface = hostSurface({ profile: profileDir === null ? undefined : basename(profileDir) });
      const hiddenUnitOf = new Map<string, string>();
      for (const manifest of manifests()) {
        if (owned.has(manifest.id) || resolveScope({ id: manifest.id, boards })) continue;
        for (const tool of manifest.tools) hiddenUnitOf.set(tool.name, manifest.id);
      }
      return {
        packs: toolbox.deniedTools(context),
        hiddenUnitOf,
        screen: new Set<string>(screenOnlyToolsFor(surface.capabilities.pageDebug)),
      };
    };

    return {
      routes: {
        ...panelRoutes(panels, values),
        ...pluginRoutes({ ledger, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), ...(runtimeLabel === '' ? {} : { runtimeLabel }), ...(runtimeField === '' ? {} : { runtimeField }), supply, journal: marketJournal, ...(seam === undefined ? {} : { seam }), prereleaseChannels }),
        ...diyDebugRoutes(debug),
        ...diyFlowRoutes(diyRuns),
        ...diyRecordRoutes(record),
        ...marketDiscoverRoutes(discover),
        ...marketSourcesRoutes(marketSources),
        ...marketSnapshotRoutes(marketJournal, () => snapshotSource.facts()),
        ...marketActionRoutes(marketJournal),
        ...marketInstalledRoutes(
          marketInstalledPortsOf({ sources: marketSources, index: marketIndex, snapshot: snapshotSource }),
          marketJournal,
        ),
        ...installedPackageRoutes((pkg) => installedPackages.info(pkg)),
        ...publishPreviewRoutes(
          { registered: (workspace, session) => registeredWorkspacePathOf(ctx, workspace, session) },
          inferredAuthor,
        ),
      },
      registerTools: () => [
        ...registerToolboxTools(ctx, toolbox),
        ...registerDiagnoseTools(ctx),
        ...registerPanelTools(ctx, panels, values),
        ...registerMarketTools(
          ctx,
          marketWithJournal,
          {
            read: () => marketSources.read(),
            init: marketInit,
            readOnly: (id) => markSourceReadOnly(marketSources, id),
          },
          () => discover.snapshot(),
        ),
        ...registerDiyTools(
          ctx,
          marketWithJournal,
          panels,
          debug,
          publishPreviewOf,
          inferredAuthor,
          diyState,
          installRuns,
        ),
        ...registerDiyPlanTool(ctx, diyRuns),
        ...registerDiyStepTool(ctx, diyRuns),
        ...registerRecordTools(ctx, record, diyState.live, diyState.record, recordFlowOf(diyRuns), deployment, diyState.held),
        ...registerLongTaskTools(ctx, longTaskRuns),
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
      needsApproval: panelsApprovalFor(
        longTaskRuns,
        () => record.live(Date.now()),
        ({ workspace, session, unit, author, source }) => {
          const root = workspace === undefined ? null : registeredWorkspacePathOf(ctx, workspace, session);
          if (root === null) {
            return { ok: false, reason: '读不到这条会话的登记工作区，发布不会进行。先在左栏选中这个项目再重试；发布只会写当前工作区。' };
          }
          const preview = publishPreviewOf(root, unit, { author, source });
          if (preview === null) {
            return {
              ok: false,
              reason:
                `当前工作区（${root}）里没有模块「${unit}」，发布不会进行。` +
                '先用 workbench_diy_status 确认工作区与模块标识；模块在别的项目里，就切到那个项目再发。',
            };
          }
          return { ok: true, preview };
        },
        marketSources,
        (session) => diyRuns.stepOf(session),
        publishPreflight,
        approvalProbes,
        (session) => diyRuns.inputOf(session),
      ),
      gate: {
        deniedTools: (context) => {
          const sets = denySets(context);
          return [...new Set([...sets.packs, ...sets.hiddenUnitOf.keys(), ...sets.screen])];
        },
        denyReason: (tool, context) => {
          const sets = denySets(context);
          if (sets.screen.has(tool)) return absentScreenReason(tool);
          const diy = context.preset === DIY_PRESET_ID;
          const unit = sets.hiddenUnitOf.get(tool);
          if (unit !== undefined) return offBoardReason(tool, unit, diy);
          const pack = toolbox.closedPackOf(tool, context);
          if (pack === undefined) return undefined;
          if (diy && pack.id === 'manage') return diyManageAbsentReason(tool);
          return packClosedReason(tool, pack);
        },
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
            const found = supply.readInstalledModule(profileDir, pkg);
            return found.kind === 'module' ? found : undefined;
          },
          plugin: (pkg) => ledger.read(pkg),
          workbench: (pkg) => supply.readProfilePackage(profileDir, pkg),
          effective: (pkg) => {
            const plugin = ledger.read(pkg);
            if (plugin !== undefined) return userRegistryOf(profileDir, pkg) ?? plugin.registry;
            const found = supply.readInstalledModule(profileDir, pkg);
            if (found.kind === 'module') return found.registry;
            return supply.readProfilePackage(profileDir, pkg)?.registry;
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
            (application === 'applied' || application === 'restart-required' || application === 'overridden')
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
