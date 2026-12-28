import type {
  DebugStore,
  DshHostContext,
  DshToolRegistry,
  LongTaskTreeRegistry,
  RecordStore,
  ValueHandoff,
} from '@dsh-workbench/shared/host';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PanelsToolDescriptor, PanelsToolRuntimeDeps, AnyPanelsToolDescriptor, LongTaskRunsLookup } from './tool-descriptor';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { panelsToolDefinitionsOf, registerDefinitions, withToolRegistry } from './tool-registry-guard';
import { panelToolDescriptors } from './tools';
import { marketToolDescriptors } from '../market-routes/market-tools';
import { planToolDescriptors } from '../flow/plan';
import { stepToolDescriptors } from '../flow/step-tool';
import { diyToolDescriptors, diyResolveOf, diyToolRuntimeOf } from '../diy/diy-tools';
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

const FAMILY_DESCRIPTORS: Readonly<Record<PanelsToolFamilyId, readonly unknown[]>> = {
  panel: panelToolDescriptors,
  market: marketToolDescriptors,
  plan: planToolDescriptors,
  step: stepToolDescriptors,
  diy: diyToolDescriptors,
  surface: surfaceToolDescriptors,
  spec: specToolDescriptors,
  logs: logToolDescriptors,
  build: buildToolDescriptors,
  gate: gateToolDescriptors,
  publish: publishToolDescriptors,
  browser: browserToolDescriptors,
  debug: debugToolDescriptors,
  record: recordToolDescriptors,
  longTask: longTaskToolDescriptors,
  toolbox: toolboxToolDescriptors,
  diag: diagToolDescriptors,
  diagnoseLog: diagnoseLogToolDescriptors,
};

export const PANELS_TOOL_FAMILY_IDS: readonly PanelsToolFamilyId[] = Object.keys(
  FAMILY_DESCRIPTORS,
) as PanelsToolFamilyId[];

export const PANELS_TOOL_FAMILIES = FAMILY_DESCRIPTORS as Readonly<
  Record<PanelsToolFamilyId, readonly AnyPanelsToolDescriptor[]>
>;

function bindDescriptor<Runtime>(
  descriptor: PanelsToolDescriptor<Runtime>,
  deps: PanelsToolRuntimeDeps,
): PanelsToolDescriptor<Runtime> {
  const runtime = deps as unknown as Runtime;
  return {
    ...descriptor,
    description:
      typeof descriptor.description === 'function' ? descriptor.description(runtime) : descriptor.description,
    parameters:
      typeof descriptor.parameters === 'function' ? descriptor.parameters(runtime) : descriptor.parameters,
    execute: (raw, exec) => descriptor.execute(raw, exec, runtime),
  };
}

export function panelsToolDescriptorsOf(deps?: PanelsToolRuntimeDeps): readonly AnyPanelsToolDescriptor[] {
  const families = PANELS_TOOL_FAMILY_IDS.map((id) => PANELS_TOOL_FAMILIES[id]);
  if (deps === undefined) return families.flat();
  return families.flatMap((family) =>
    (family as readonly PanelsToolDescriptor<PanelsToolRuntimeDeps>[]).map((descriptor) => bindDescriptor(descriptor, deps)),
  );
}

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
}

export interface PanelsToolSurfaceRuntimeEntry {
  readonly family: PanelsToolFamilyId;
  readonly descriptors: readonly AnyPanelsToolDescriptor[];
  readonly runtimeOf: (ctx: DshHostContext, deps: PanelsToolSurfaceDeps) => unknown;
  readonly enabledOf?: (ctx: DshHostContext) => boolean;
}

function marketRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): unknown {
  return {
    ctx,
    market: deps.market,
    readPrereleaseChannels: deps.readPrereleaseChannels,
    ...(deps.marketSourceGateway === undefined
      ? {}
      : { sources: deps.marketSourceGateway, readSources: () => deps.marketSourceGateway?.read() }),
    ...(deps.categories === undefined
      ? {}
      : { categories: deps.categories, readCategories: deps.categories }),
  };
}

function diyRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): unknown {
  return diyToolRuntimeOf(ctx, {
    market: deps.market,
    panels: deps.panels,
    previewOf: deps.previewOf,
    gates: deps.state.gates,
    ...(deps.installRuns === undefined ? {} : { installRuns: deps.installRuns }),
  });
}

export const PANELS_TOOL_SURFACE: readonly PanelsToolSurfaceRuntimeEntry[] = [
  {
    family: 'toolbox',
    descriptors: PANELS_TOOL_FAMILIES.toolbox,
    runtimeOf: (ctx, deps) => ({ ctx, toolbox: deps.toolbox }),
  },
  { family: 'diag', descriptors: PANELS_TOOL_FAMILIES.diag, runtimeOf: (ctx) => ({ ctx }) },
  { family: 'diagnoseLog', descriptors: PANELS_TOOL_FAMILIES.diagnoseLog, runtimeOf: (ctx) => ({ ctx }) },
  {
    family: 'panel',
    descriptors: PANELS_TOOL_FAMILIES.panel,
    runtimeOf: (ctx, deps) => ({
      ctx,
      panels: deps.panels,
      ...(deps.values === undefined ? {} : { values: deps.values }),
    }),
  },
  { family: 'market', descriptors: PANELS_TOOL_FAMILIES.market, runtimeOf: marketRuntimeOf },
  { family: 'diy', descriptors: PANELS_TOOL_FAMILIES.diy.slice(0, 2), runtimeOf: diyRuntimeOf },
  {
    family: 'surface',
    descriptors: PANELS_TOOL_FAMILIES.surface,
    runtimeOf: (ctx) => surfaceToolRuntimeOf(ctx),
  },
  { family: 'diy', descriptors: PANELS_TOOL_FAMILIES.diy.slice(2, 3), runtimeOf: diyRuntimeOf },
  { family: 'spec', descriptors: PANELS_TOOL_FAMILIES.spec, runtimeOf: (ctx) => specToolRuntimeOf(ctx) },
  { family: 'logs', descriptors: PANELS_TOOL_FAMILIES.logs, runtimeOf: (ctx) => logToolRuntimeOf(ctx) },
  {
    family: 'browser',
    descriptors: PANELS_TOOL_FAMILIES.browser,
    runtimeOf: (ctx, deps) => browserToolRuntimeOf(ctx, deps.state.record),
    enabledOf: browserBridgeOn,
  },
  {
    family: 'debug',
    descriptors: PANELS_TOOL_FAMILIES.debug,
    runtimeOf: (ctx, deps) => debugToolRuntimeOf(ctx, deps.debug),
  },
  { family: 'diy', descriptors: PANELS_TOOL_FAMILIES.diy.slice(3), runtimeOf: diyRuntimeOf },
  {
    family: 'build',
    descriptors: PANELS_TOOL_FAMILIES.build,
    runtimeOf: (ctx) => buildToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }),
  },
  {
    family: 'gate',
    descriptors: PANELS_TOOL_FAMILIES.gate,
    runtimeOf: (ctx, deps) => gateToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }, deps.state.gates),
  },
  {
    family: 'publish',
    descriptors: PANELS_TOOL_FAMILIES.publish,
    runtimeOf: (ctx, deps) =>
      publishToolRuntimeOf(ctx, {
        gates: deps.state.gates,
        resolve: diyResolveOf(ctx),
        previewOf: deps.previewOf,
        inferredAuthorOf: deps.inferredAuthorOf,
      }),
  },
  {
    family: 'plan',
    descriptors: PANELS_TOOL_FAMILIES.plan,
    runtimeOf: (ctx, deps) => ({ ctx, runs: deps.diyRuns }),
  },
  {
    family: 'step',
    descriptors: PANELS_TOOL_FAMILIES.step,
    runtimeOf: (ctx, deps) => ({ ctx, runs: deps.diyRuns }),
  },
  {
    family: 'record',
    descriptors: PANELS_TOOL_FAMILIES.record,
    enabledOf: browserRecordOn,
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
  {
    family: 'longTask',
    descriptors: PANELS_TOOL_FAMILIES.longTask,
    runtimeOf: (ctx, deps) => ({
      ctx,
      ...(deps.longTaskRuns === undefined ? {} : { longTaskRuns: deps.longTaskRuns }),
    }),
  },
];

interface PanelsToolSurfaceEntry {
  readonly descriptors?: readonly AnyPanelsToolDescriptor[] | undefined;
  readonly runtime?: unknown;
  readonly register?: ((tools: DshToolRegistry) => readonly (() => void)[]) | undefined;
}

export function compilePanelsToolSurface(
  ctx: DshHostContext,
  skip: string,
  entries: readonly PanelsToolSurfaceEntry[],
): Array<() => void> {
  return withToolRegistry(ctx, skip, (tools) =>
    entries.flatMap((entry) => {
      if (entry.register !== undefined) return [...entry.register(tools)];
      const descriptors = (entry.descriptors ?? []) as readonly PanelsToolDescriptor<unknown>[];
      return registerDefinitions(tools, panelsToolDefinitionsOf(descriptors, entry.runtime));
    }),
  );
}

function surfaceEntriesOf(
  ctx: DshHostContext,
  deps: PanelsToolSurfaceDeps,
  families?: readonly PanelsToolFamilyId[],
): readonly PanelsToolSurfaceEntry[] {
  const wanted = families === undefined ? undefined : new Set(families);
  return PANELS_TOOL_SURFACE.filter(
    (entry) => (wanted === undefined || wanted.has(entry.family)) && (entry.enabledOf?.(ctx) ?? true),
  ).map((entry) => ({ descriptors: entry.descriptors, runtime: entry.runtimeOf(ctx, deps) }));
}

export function registerPanelsToolSurface(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): Array<() => void> {
  return compilePanelsToolSurface(ctx, '跳过面板工具注册', surfaceEntriesOf(ctx, deps));
}

export function registerPanelsToolFamilies(
  ctx: DshHostContext,
  deps: PanelsToolSurfaceDeps,
  families: readonly PanelsToolFamilyId[],
): Array<() => void> {
  return compilePanelsToolSurface(ctx, '跳过面板工具注册', surfaceEntriesOf(ctx, deps, families));
}
