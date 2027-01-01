import { bridgeOn } from './diy-browser/browser-door';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { LongTaskTreeRegistry } from '@dsh-workbench/shared/host-internal/longtask';
import { DIY_DEBUG_SERVICE, DIY_RECORD_SERVICE, MCP_TOOLS_SERVICE, TOOLBOX_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import type { ToolboxPort } from '@dsh-workbench/shared/host-internal/adapters';
import { createDebugStore, createRecordStore, type RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import { createFlowHost } from '@dsh-workbench/shared/host-internal/flow';
import type { UnitMountDeps } from '@dsh-workbench/shared/host-internal/unit';
import { portOf, providePort } from '@/kernel/host/host-ports';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { stopObservers, withObserverCleanup } from './diy-browser/diy-observers';
import { wireOf } from './diy-browser/diy-browser';
import { releaseQuietly } from './diy-record/diy-record';
import { createDiyFlowRuns } from './flow/runs';
import { BEFORE_FLOW, DIY_BOARD_FLOW, deniedAtStep } from './flow/definitions';
import { flowPacksOf } from './flow/step-guidance';
import { createToolbox } from './tools/toolbox';
import type { PanelsService } from './service';
import { createWorkbenchState, WORKBENCH_STATE } from './runtime-state';
import { visibleUnitsOf } from './policy/panels-policy';

export interface DiyWiringInput {
  readonly ctx: DshHostContext;
  readonly logger?: UnitMountDeps['logger'];
  readonly manifests: () => readonly UnitManifest[];
  readonly ownedUnits: () => readonly string[];
  readonly panels: PanelsService;
  readonly longTasks?: UnitMountDeps['longTasks'];
}

export function assembleDiy(input: DiyWiringInput) {
  const { ctx, logger, manifests, ownedUnits, panels, longTasks } = input;
  const providedState = portOf(ctx, WORKBENCH_STATE);
  const diyState = providedState ?? createWorkbenchState({ ...(logger === undefined ? {} : { logger }) });
  if (providedState === undefined) {
    ctx.effect?.(() => () => diyState.dispose(), 'panels: 卸载时收起 DIY 运行时状态');
  }
  const visibleUnits = (workspace: string | null): ReadonlySet<string> =>
    visibleUnitsOf({ manifests: manifests(), boards: panels.boards(workspace), owned: new Set(ownedUnits()) });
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
      if (bridgeOn(wireNow) === undefined) return Promise.resolve({ tab: false, capture: false });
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
  return { diyState, toolbox, diyRuns, installRuns, debug, record };
}

export type DiyWiring = ReturnType<typeof assembleDiy>;
