import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { UnitOwnedFace } from '@dsh-workbench/shared/host-internal/unit';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { PANELS_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { isShippedApplication } from '@dsh-workbench/shared/host-internal/profile';
import { seamOf } from '@dsh-workbench/shared/host-internal/seam';
import { userRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import type { SupplyPort } from '@dsh-workbench/shared/host-internal/adapters';
import type { InstalledRoster } from '@dsh-workbench/shared/host-internal/supply';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { providePort } from '@/kernel/host/host-ports';
import { basename, join } from 'node:path';
import { registeredWorkspacePathOf } from '@/shared/api/host/workbench/workspace-root';
import { panelsApprovalFor } from './model/approval/approval-policy';
import { panelsParseTable } from './model/tools/parse-table';
import type { PanelApprovalProbes } from './model/approval/approval-policy';
import { unitsOf } from './model/diy/diy-units';
import { readDesignOfModule } from '@/shared/api/host/diy/diy-modules';
import { publishPreviewOf } from '@/shared/api/host/diy-recon/diy-publish-preview';
import { inferredAuthorOf } from '@/shared/api/host/publish/publish-readiness';
import { diyDebugRoutes, diyRecordRoutes } from './model/diy/diy-live-routes';
import { createProfileReconcile } from './model/market-transaction/market-reconcile';
import { transportOfSpec } from './model/market-transaction/market-installed';
import { dependencyReader } from '@/shared/api/host/workbench/profile-dependencies';
import { createGitRunner, runGitProcess } from '@/shared/api/host/git/git-process';
import { marketSourcesAction } from './model/market-routes/market-sources-act';
import { packageRegistryAction } from './model/market-routes/package-registry-act';
import { publishPreviewRoutes } from './model/publish/publish-preview-routes';
import { createInstalledPackageReader } from '@/shared/api/host/module/installed-package';
import { dispatchMarket } from './model/market-routes/market-dispatch';
import { applyPanelsPref, PANELS_PREF_RESOURCE } from './model/tools/prefs';
import { panelsFactsOf } from './model/unit/handoff';
import { createPanelsService } from './model/service';
import { panelRoutes } from './model/routes';
import { prereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { createPluginLedger } from './model/publish/plugin-ledger';
import { pluginPanelRefs } from './model/publish/plugin-panel';
import { pluginRoutes } from './model/publish/plugin-section';
import { pluginDirOf } from './model/publish/plugin-name';
import { installedPackageRoutes } from './model/market-routes/installed-package-routes';
import { registerDiyFlowPrompt } from './model/flow/diy-flow-prompt';
import { diyFlowRoutes } from './model/flow/step-tool';
import {
  affectedUnitsOf,
  denyReasonOf,
  hiddenUnitToolsOf,
  moduleDenyReasonOf,
  moduleManifestsOf,
  pluginDenyReasonOf,
  publishApprovalOf,
  recordUrlDenyReasonOf,
  type ToolDenySets,
} from './model/policy/panels-policy';
import { panelsUnit, screenOnlyToolsFor } from './unit';
import { mountWorkbenchState } from './model/runtime-state';
import { assembleDiy } from './model/diy-wiring';
import { assembleMarket } from './model/market-wiring';
import { assembleTools } from './model/tools-wiring';

export const workbenchStateHost = { mount: mountWorkbenchState };
export const diyFlowPromptHost = { register: registerDiyFlowPrompt };
export const panelsHost: UnitOwnedFace = {
  unit: panelsUnit.id,
  manifest: panelsUnit,
  mount({ ctx: moduleCtx, logger, manifests, ownedUnits, installable, probe, store, values, bumpFacts, longTasks, longTaskRuns }) {
    const ctx = moduleCtx as unknown as DshHostContext;
    const supply: SupplyPort = adaptersOf(ctx).supply;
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
    const diy = assembleDiy({ ctx, logger, manifests, ownedUnits, panels, longTasks });
    const { diyState, toolbox, diyRuns, installRuns, debug, record } = diy;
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
    const market = assembleMarket({
      ctx,
      logger,
      probe,
      bumpFacts,
      moduleManifests,
      supply,
      panels,
      ledger,
      bundles,
      seam,
      git,
      profileDir,
      roster,
      readPrereleaseChannels,
      reconcile,
      installedPackages,
      gates: diyState.gates,
      inferredAuthor,
    });
    const tools = assembleTools({
      ctx,
      logger,
      manifests,
      profileDir,
      toolbox,
      panels,
      values,
      market: market.tools,
      debug,
      state: diyState,
      readPrereleaseChannels,
      installRuns,
      record,
      diyRuns,
      longTaskRuns,
      inferredAuthor,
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
        ...pluginRoutes({ ledger, readRegistry: (pkg) => userRegistryOf(profileDir, pkg), supply: supply.env, journal: market.reads, ...(seam === undefined ? {} : { seam }), readPrereleaseChannels }),
        ...diyDebugRoutes(debug),
        ...diyFlowRoutes(diyRuns),
        ...diyRecordRoutes(record),
        ...market.routes,
        ...installedPackageRoutes((pkg) => installedPackages.info(pkg)),
        ...publishPreviewRoutes(
          { registered: (workspace, session) => registeredWorkspacePathOf(ctx, workspace, session) },
          inferredAuthor,
        ),
      },
      registerTools: tools,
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
        marketSources: market.sources,
        planStepOf: (session) => diyRuns.stepOf(session),
        publishPreflight: market.publishPreflight,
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
        marketSourcesAction(market.sources, market.init),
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
          const result = await dispatchMarket(market.market, request);
          const application = (result as { readonly change?: { readonly application?: string } }).change
            ?.application;
          if (
            request.spec !== undefined &&
            isShippedApplication(application)
          ) {
            const used = transportOfSpec(request.spec);
            if (used !== undefined) await market.sources.rememberTransport(used.host, used.kind);
          }
          return result;
        },
        affectedUnits: (request) => affectedUnitsOf(manifests(), request),
      },
    };
  },
};
