import type { DshHostContext, LongTaskTreeRegistry } from '@dsh-workbench/shared/host-internal/base';
import type { DebugStore, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import type { ValueHandoff } from '@dsh-workbench/shared/host-internal/unit';
import type { DiscoverPayload } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PanelsToolDescriptor, PanelsToolRuntimeDeps, AnyPanelsToolDescriptor, LongTaskRunsLookup } from './tool-descriptor';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { PrereleaseChannelsOf } from '@/shared/api/host/workbench/prerelease-channels';
import { panelsToolDefinitionsOf, registerDefinitions, withToolRegistry } from './tool-registry-guard';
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

function panelRuntimeOf(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): unknown {
  return {
    ctx,
    panels: deps.panels,
    ...(deps.values === undefined ? {} : { values: deps.values }),
  };
}

export const PANELS_TOOL_SURFACE: readonly PanelsToolFamilyEntry[] = [
  {
    family: 'toolbox',
    descriptors: toolboxToolDescriptors,
    runtimeOf: (ctx, deps) => ({ ctx, toolbox: deps.toolbox }),
  },
  { family: 'diag', descriptors: diagToolDescriptors, runtimeOf: (ctx) => ({ ctx }) },
  { family: 'diagnoseLog', descriptors: diagnoseLogToolDescriptors, runtimeOf: (ctx) => ({ ctx }) },
  { family: 'panel', descriptors: panelToolDescriptors, runtimeOf: panelRuntimeOf },
  { family: 'market', descriptors: marketToolDescriptors, runtimeOf: marketRuntimeOf },
  { family: 'diy', descriptors: diyToolSlotDescriptors('inspect'), runtimeOf: diyRuntimeOf },
  {
    family: 'surface',
    descriptors: surfaceToolDescriptors,
    runtimeOf: (ctx) => surfaceToolRuntimeOf(ctx),
  },
  { family: 'diy', descriptors: diyToolSlotDescriptors('recon'), runtimeOf: diyRuntimeOf },
  { family: 'spec', descriptors: specToolDescriptors, runtimeOf: (ctx) => specToolRuntimeOf(ctx) },
  { family: 'logs', descriptors: logToolDescriptors, runtimeOf: (ctx) => logToolRuntimeOf(ctx) },
  {
    family: 'browser',
    descriptors: browserToolDescriptors,
    runtimeOf: (ctx, deps) => browserToolRuntimeOf(ctx, deps.state.record),
    enabledOf: browserBridgeOn,
  },
  {
    family: 'debug',
    descriptors: debugToolDescriptors,
    runtimeOf: (ctx, deps) => debugToolRuntimeOf(ctx, deps.debug),
  },
  { family: 'diy', descriptors: diyToolSlotDescriptors('manage'), runtimeOf: diyRuntimeOf },
  {
    family: 'build',
    descriptors: buildToolDescriptors,
    runtimeOf: (ctx) => buildToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }),
  },
  {
    family: 'gate',
    descriptors: gateToolDescriptors,
    runtimeOf: (ctx, deps) => gateToolRuntimeOf(ctx, { resolve: diyResolveOf(ctx) }, deps.state.gates),
  },
  {
    family: 'publish',
    descriptors: publishToolDescriptors,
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
    descriptors: planToolDescriptors,
    runtimeOf: (ctx, deps) => ({ ctx, runs: deps.diyRuns }),
  },
  {
    family: 'step',
    descriptors: stepToolDescriptors,
    runtimeOf: (ctx, deps) => ({
      ctx,
      runs: deps.diyRuns,
      ...(deps.moduleDirectoryOf === undefined ? {} : { moduleDirectoryOf: deps.moduleDirectoryOf }),
    }),
  },
  {
    family: 'record',
    descriptors: recordToolDescriptors,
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
    descriptors: longTaskToolDescriptors,
    runtimeOf: (ctx, deps) => ({
      ctx,
      ...(deps.longTaskRuns === undefined ? {} : { longTaskRuns: deps.longTaskRuns }),
    }),
  },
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

interface PanelsToolSurfaceEntry {
  readonly descriptors: readonly AnyPanelsToolDescriptor[];
  readonly runtime: unknown;
}

export function compilePanelsToolSurface(
  ctx: DshHostContext,
  skip: string,
  entries: readonly PanelsToolSurfaceEntry[],
): Array<() => void> {
  return withToolRegistry(ctx, skip, (tools) =>
    entries.flatMap((entry) => {
      const descriptors = entry.descriptors as readonly PanelsToolDescriptor<unknown>[];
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
