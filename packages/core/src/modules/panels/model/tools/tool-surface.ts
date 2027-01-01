import type { DshHostContext, DshToolDefinition } from '@dsh-workbench/shared/host-internal/dsh';
import type { LongTaskTreeRegistry } from '@dsh-workbench/shared/host-internal/longtask';
import type { MarketToolRuntime } from '../market-routes/market-tool-support';
import type { DiyToolRuntime } from '../diy/diy-tools';
import type { PanelToolRuntime } from './tools';
import type { DebugStore, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { ValueHandoff } from '@dsh-workbench/shared/host-internal/unit';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { AnyPanelsToolDescriptor, LongTaskRunsLookup } from './tool-descriptor';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { defineFamily, registerDefinitions, withToolRegistry, type ToolFamilySpec } from './tool-registry-guard';
import { panelToolDescriptors } from './tools';
import { marketToolDescriptors } from '../market-routes/market-tools';
import { planToolDescriptors } from '../flow/plan';
import { stepToolDescriptors, type DiyModuleDirectoryOf } from '../flow/step-tool';
import { diyResolveOf, diyToolRuntimeOf, diyToolSlotDescriptors } from '../diy/diy-tools';
import { browserBridgeOn, browserRecordOn } from '../browser-capability';
import { surfaceToolDescriptors, surfaceToolRuntimeOf } from '../diy/diy-surface';
import { specToolDescriptors, specToolRuntimeOf } from '../diy/diy-spec';
import { logToolDescriptors, logToolRuntimeOf } from '../diy/diy-logs';
import { buildToolDescriptors, buildToolRuntimeOf } from '../diy/diy-build';
import { gateToolDescriptors, gateToolRuntimeOf } from '../diy/diy-gate';
import { publishToolDescriptors, publishToolRuntimeOf } from '../diy/diy-publish';
import { browserToolDescriptors, browserToolRuntimeOf } from '../diy-browser/diy-browser-tools';
import { debugToolDescriptors, debugToolRuntimeOf } from '../diy-browser/diy-debug-tools';
import { recordToolDescriptors, recordToolRuntimeOf } from '../diy-record/diy-record-tools';
import { longTaskToolDescriptors } from './long-task-tools';
import { toolboxToolDescriptors } from './toolbox-tools';
import { diagToolDescriptors } from './diag-tool';
import { logToolDescriptors as diagnoseLogToolDescriptors } from './log-tool';
import type { Toolbox } from './toolbox';
import type { PanelsService } from '../service';
import type { MarketWriter } from '../market-write/intent';
import type { MarketSourceGateway } from '../market-routes/market-source-tools';
import type { DiyState } from '../runtime-state';
import type { DiyFlowRuns } from '../flow/runs';
import type { RecordFlowPort } from '../diy-record/record-flow-port';

export type PanelsToolFamilyId =
  | 'panel'
  | 'market'
  | 'plan'
  | 'step'
  | 'diy'
  | 'surface'
  | 'spec'
  | 'logs'
  | 'build'
  | 'gate'
  | 'publish'
  | 'browser'
  | 'debug'
  | 'record'
  | 'longTask'
  | 'toolbox'
  | 'diag'
  | 'diagnoseLog';

export interface PanelsToolSurfaceDeps {
  readonly toolbox: Toolbox;
  readonly panels: PanelsService;
  readonly values?: ValueHandoff | undefined;
  readonly market: MarketWriter;
  readonly marketSourceGateway?: MarketSourceGateway | undefined;
  readonly categories?: (() => Promise<DiscoverPayload>) | undefined;
  readonly readPrereleaseChannels: PrereleaseChannelsOf;
  readonly debug: DebugStore;
  readonly previewOf: (root: string, unit: string, options?: { readonly source?: string | undefined }) => PublishPreview | null;
  readonly inferredAuthorOf: (root: string, unit: string) => Promise<string | undefined>;
  readonly state: DiyState;
  readonly installRuns?: LongTaskTreeRegistry | undefined;
  readonly record: RecordStore;
  readonly recordFlow?: RecordFlowPort | undefined;
  readonly deployment: 'web' | 'desktop';
  readonly longTaskRuns?: LongTaskRunsLookup | undefined;
  readonly diyRuns: DiyFlowRuns;
  readonly moduleDirectoryOf?: DiyModuleDirectoryOf | undefined;
}

export interface PanelsToolFamilyEntry {
  readonly family: PanelsToolFamilyId;
  readonly descriptors: readonly AnyPanelsToolDescriptor[];
  readonly definitionsOf: (ctx: DshHostContext, deps: PanelsToolSurfaceDeps) => readonly DshToolDefinition[];
  readonly enabledOf?: (ctx: DshHostContext) => boolean;
}

function marketRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): MarketToolRuntime {
  const gateway = deps.marketSourceGateway;
  return {
    ctx,
    market: deps.market,
    readPrereleaseChannels: deps.readPrereleaseChannels,
    ...(gateway === undefined ? {} : { sources: gateway, readSources: () => gateway.read() }),
    ...(deps.categories === undefined
      ? {}
      : { categories: deps.categories, readCategories: deps.categories }),
  };
}

function diyRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): DiyToolRuntime {
  return diyToolRuntimeOf(ctx, {
    market: deps.market,
    panels: deps.panels,
    previewOf: deps.previewOf,
    gates: deps.state.gates,
    ...(deps.installRuns === undefined ? {} : { installRuns: deps.installRuns }),
  });
}

function panelRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): PanelToolRuntime {
  return {
    ctx,
    panels: deps.panels,
    ...(deps.values === undefined ? {} : { values: deps.values }),
  };
}

function surfaceFamily<Runtime>(
  family: PanelsToolFamilyId,
  spec: ToolFamilySpec<Runtime, PanelsToolSurfaceDeps>,
  enabledOf?: (ctx: DshHostContext) => boolean,
): PanelsToolFamilyEntry {
  return { family, ...defineFamily(spec), ...(enabledOf === undefined ? {} : { enabledOf }) };
}

export const PANELS_TOOL_SURFACE: readonly PanelsToolFamilyEntry[] = [
  surfaceFamily('toolbox', {
    descriptors: toolboxToolDescriptors,
    runtimeOf: (ctx, deps) => ({ ctx, toolbox: deps.toolbox }),
  }),
  surfaceFamily('diag', { descriptors: diagToolDescriptors, runtimeOf: (ctx) => ({ ctx }) }),
  surfaceFamily('diagnoseLog', { descriptors: diagnoseLogToolDescriptors, runtimeOf: (ctx) => ({ ctx }) }),
  surfaceFamily('panel', { descriptors: panelToolDescriptors, runtimeOf: panelRuntimeOf }),
  surfaceFamily('market', { descriptors: marketToolDescriptors, runtimeOf: marketRuntimeOf }),
  surfaceFamily('diy', { descriptors: diyToolSlotDescriptors('inspect'), runtimeOf: diyRuntimeOf }),
  surfaceFamily('surface', { descriptors: surfaceToolDescriptors, runtimeOf: (ctx) => surfaceToolRuntimeOf(ctx) }),
  surfaceFamily('diy', { descriptors: diyToolSlotDescriptors('recon'), runtimeOf: diyRuntimeOf }),
  surfaceFamily('spec', { descriptors: specToolDescriptors, runtimeOf: (ctx) => specToolRuntimeOf(ctx) }),
  surfaceFamily('logs', { descriptors: logToolDescriptors, runtimeOf: (ctx) => logToolRuntimeOf(ctx) }),
  surfaceFamily(
    'browser',
    { descriptors: browserToolDescriptors, runtimeOf: (ctx, deps) => browserToolRuntimeOf(ctx, deps.state.record) },
    browserBridgeOn,
  ),
  surfaceFamily('debug', {
    descriptors: debugToolDescriptors,
    runtimeOf: (ctx, deps) => debugToolRuntimeOf(ctx, deps.debug),
  }),
  surfaceFamily('diy', { descriptors: diyToolSlotDescriptors('manage'), runtimeOf: diyRuntimeOf }),
  surfaceFamily('build', {
    descriptors: buildToolDescriptors,
    runtimeOf: (ctx) => buildToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }),
  }),
  surfaceFamily('gate', {
    descriptors: gateToolDescriptors,
    runtimeOf: (ctx, deps) => gateToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }, deps.state.gates),
  }),
  surfaceFamily('publish', {
    descriptors: publishToolDescriptors,
    runtimeOf: (ctx, deps) =>
      publishToolRuntimeOf(ctx, {
        gates: deps.state.gates,
        resolve: diyResolveOf(ctx),
        previewOf: deps.previewOf,
        inferredAuthorOf: deps.inferredAuthorOf,
      }),
  }),
  surfaceFamily('plan', {
    descriptors: planToolDescriptors,
    runtimeOf: (ctx, deps) => ({ ctx, runs: deps.diyRuns }),
  }),
  surfaceFamily('step', {
    descriptors: stepToolDescriptors,
    runtimeOf: (ctx, deps) => ({
      ctx,
      runs: deps.diyRuns,
      ...(deps.moduleDirectoryOf === undefined ? {} : { moduleDirectoryOf: deps.moduleDirectoryOf }),
    }),
  }),
  surfaceFamily(
    'record',
    {
      descriptors: recordToolDescriptors,
      runtimeOf: (ctx, deps) =>
        recordToolRuntimeOf(
          ctx,
          deps.record,
          deps.state.live,
          deps.state.record,
          deps.recordFlow,
          deps.deployment,
          deps.state.held,
        ),
    },
    browserRecordOn,
  ),
  surfaceFamily('longTask', {
    descriptors: longTaskToolDescriptors,
    runtimeOf: (ctx, deps) => ({
      ctx,
      ...(deps.longTaskRuns === undefined ? {} : { longTaskRuns: deps.longTaskRuns }),
    }),
  }),
];

function familiesOf(
  entries: readonly PanelsToolFamilyEntry[],
): Readonly<Record<PanelsToolFamilyId, readonly AnyPanelsToolDescriptor[]>> {
  const families = {} as Record<PanelsToolFamilyId, AnyPanelsToolDescriptor[]>;
  for (const entry of entries) {
    const members = families[entry.family] ?? [];
    members.push(...entry.descriptors);
    families[entry.family] = members;
  }
  return families;
}

export const PANELS_TOOL_FAMILIES = familiesOf(PANELS_TOOL_SURFACE);

export const PANELS_TOOL_FAMILY_IDS: readonly PanelsToolFamilyId[] = Object.keys(
  PANELS_TOOL_FAMILIES,
) as PanelsToolFamilyId[];

export function panelsToolDescriptorsOf(): readonly AnyPanelsToolDescriptor[] {
  return PANELS_TOOL_FAMILY_IDS.flatMap((id) => PANELS_TOOL_FAMILIES[id]);
}

export function compilePanelsToolSurface(
  ctx: DshHostContext,
  skip: string,
  entries: readonly PanelsToolFamilyEntry[],
  deps: PanelsToolSurfaceDeps,
): Array<() => void> {
  return withToolRegistry(ctx, skip, (tools) =>
    entries.flatMap((entry) => registerDefinitions(tools, entry.definitionsOf(ctx, deps))),
  );
}

function surfaceEntriesOf(
  ctx: DshHostContext,
  families?: readonly PanelsToolFamilyId[],
): readonly PanelsToolFamilyEntry[] {
  const wanted = families === undefined ? undefined : new Set(families);
  return PANELS_TOOL_SURFACE.filter(
    (entry) => (wanted === undefined || wanted.has(entry.family)) && (entry.enabledOf?.(ctx) ?? true),
  );
}

export function registerPanelsToolSurface(
  ctx: DshHostContext,
  deps: PanelsToolSurfaceDeps,
  families?: readonly PanelsToolFamilyId[],
): Array<() => void> {
  return compilePanelsToolSurface(ctx, '跳过面板工具注册', surfaceEntriesOf(ctx, families), deps);
}
