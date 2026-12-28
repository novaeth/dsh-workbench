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
import { diyToolDescriptors } from '../diy/diy-tools';
import { registerDiyTools } from '../diy/diy-tools';
import { surfaceToolDescriptors } from '../diy/diy-surface';
import { specToolDescriptors } from '../diy/diy-spec';
import { logToolDescriptors } from '../diy/diy-logs';
import { buildToolDescriptors } from '../diy/diy-build';
import { gateToolDescriptors } from '../diy/diy-gate';
import { publishToolDescriptors } from '../diy/diy-publish';
import { browserToolDescriptors } from '../diy-browser/diy-browser-tools';
import { debugToolDescriptors } from '../diy-browser/diy-debug-tools';
import { recordToolDescriptors } from '../diy-record/diy-record-tools';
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

export function registerPanelsToolSurface(ctx: DshHostContext, deps: PanelsToolSurfaceDeps): Array<() => void> {
  const marketRuntime = {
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
  return compilePanelsToolSurface(ctx, '跳过面板工具注册', [
    { descriptors: PANELS_TOOL_FAMILIES.toolbox, runtime: { ctx, toolbox: deps.toolbox } },
    { descriptors: PANELS_TOOL_FAMILIES.diag, runtime: { ctx } },
    { descriptors: PANELS_TOOL_FAMILIES.diagnoseLog, runtime: { ctx } },
    {
      descriptors: PANELS_TOOL_FAMILIES.panel,
      runtime: { ctx, panels: deps.panels, ...(deps.values === undefined ? {} : { values: deps.values }) },
    },
    { descriptors: PANELS_TOOL_FAMILIES.market, runtime: marketRuntime },
    {
      register: () =>
        registerDiyTools(
          ctx,
          deps.market,
          deps.panels,
          deps.debug,
          deps.previewOf,
          deps.inferredAuthorOf,
          deps.state,
          deps.installRuns,
        ),
    },
    { descriptors: PANELS_TOOL_FAMILIES.plan, runtime: { ctx, runs: deps.diyRuns } },
    { descriptors: PANELS_TOOL_FAMILIES.step, runtime: { ctx, runs: deps.diyRuns } },
    {
      descriptors: PANELS_TOOL_FAMILIES.record,
      runtime: {
        ctx,
        store: deps.record,
        live: deps.state.live,
        record: deps.state.record,
        flow: deps.recordFlow,
        deployment: deps.deployment,
        notices: deps.state.held,
        segments: new Map<string, number>(),
      },
    },
    {
      descriptors: PANELS_TOOL_FAMILIES.longTask,
      runtime: { ctx, ...(deps.longTaskRuns === undefined ? {} : { longTaskRuns: deps.longTaskRuns }) },
    },
  ]);
}
