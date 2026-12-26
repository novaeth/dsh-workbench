import type { ApprovalCall, DshHostContext, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import type { DebugMove, DebugRefusal, DebugState, DebugStore } from '@dsh-workbench/shared/host';
import { asRecord, asText, OUTPUT, plainJson, unitsOf, workspaceOf } from '../diy/diy-context';
import { pageAt } from './diy-page';
import {
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_DEBUG_STOP_TOOL,
} from '../../unit';
import { passParse, recordOf, argumentTextOf } from '../tools/tool-params';
import type {
  PanelApprovalProbes,
  PanelsToolApprovalDeps,
  PanelsToolDescriptor,
} from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';
import { argsOf, askOf, pair, shortHeadline } from '../approval/approval';

const EMPTY: Record<string, unknown> = { type: 'object', properties: {}, additionalProperties: false };

export function debugRefusalText(code: DebugRefusal, held?: DebugState): string {
  switch (code) {
    case 'held-by-other':
      return (
        `另一场调试仍占用该页面（${held === undefined ? '另一个会话' : held.sessionId}）。` +
        '一台机器同时只允许一场：让该会话先调用 workbench_diy_debug_stop，或等它结束。'
      );
    case 'already-held':
      return (
        `当前会话已持有一场调试（${held === undefined ? '' : `${held.unit}，${held.phase}`}）。` +
        '要换目标先调用 workbench_diy_debug_stop；暂停中要继续查看调 workbench_diy_debug_resume。'
      );
    case 'not-owner':
      return '该调试状态不属于当前会话，由发起调试的会话结束（workbench_diy_debug_stop）；本会话不要重试。';
    case 'none':
      return '当前没有调试状态。需要查看页面时先调用 workbench_diy_debug_start。';
    case 'already-paused':
      return '调试已暂停。要继续查看调用 workbench_diy_debug_resume，会再次请求用户批准。';
    case 'already-debugging':
      return '正在调试中，无需再次开启。';
  }
}

export function debugPrecheckOf(
  call: { readonly name?: string | undefined; readonly session?: string | undefined },
  debugOf: (() => DebugState | null) | undefined,
): string | undefined {
  if (debugOf === undefined) return undefined;
  const held = debugOf();
  const session = call.session ?? '';
  if (call.name === DIY_DEBUG_START_TOOL) {
    if (held === null) return undefined;
    return debugRefusalText(held.sessionId === session ? 'already-held' : 'held-by-other', held);
  }
  if (
    call.name !== DIY_DEBUG_RESUME_TOOL &&
    call.name !== DIY_DEBUG_PAUSE_TOOL &&
    call.name !== DIY_DEBUG_STOP_TOOL
  ) {
    return undefined;
  }
  if (held === null) return debugRefusalText('none');
  if (held.sessionId !== session) return debugRefusalText('not-owner', held);
  if (call.name === DIY_DEBUG_RESUME_TOOL && held.phase === 'debugging') {
    return debugRefusalText('already-debugging', held);
  }
  if (call.name === DIY_DEBUG_PAUSE_TOOL && held.phase === 'paused') {
    return debugRefusalText('already-paused', held);
  }
  return undefined;
}

export function renderDebugStart(state: DebugState): string {
  return [
    `开始调试 ${state.unit}（目标：${state.board === '' ? '用户当前页面' : state.board}）。`,
    '查看、操作、网络与日志类页面工具只在调试约定内可用；没有约定时一律拒绝。',
    '不查看页面时先调用 workbench_diy_debug_pause；结束时调用 workbench_diy_debug_stop。',
  ].join('\n');
}

export function renderDebugPause(state: DebugState): string {
  return [
    `调试已暂停（${state.unit}）。查看、操作、网络与日志类页面工具全部停用，不再以页面为目标。`,
    '修改源码、执行 build 与运行门禁不受影响；要查看页面调用 workbench_diy_debug_resume（会再次请求用户批准）。',
  ].join('\n');
}

export function renderDebugResume(state: DebugState): string {
  return [
    `继续调试 ${state.unit}。让用户回到「${state.title}」页面。`,
    '模块界面不在该页面上时直接拒绝，不会以其他面板为目标。',
  ].join('\n');
}

export function renderDebugStop(state: DebugState): string {
  return `调试已结束：${state.unit} 的调试状态已清除，页面占用已解除。`;
}

function moveOrThrow(move: DebugMove, held: DebugState | null): DebugState {
  if (move.ok) return move.state;
  throw new Error(debugRefusalText(move.code, held ?? undefined));
}

function debugUnitDenyOf(call: ApprovalCall, probes: PanelApprovalProbes | undefined): string | undefined {
  if (call.name !== DIY_DEBUG_START_TOOL || probes?.debugUnitsOf === undefined) return undefined;
  if (argumentTextOf(recordOf(call.arguments), 'unit') !== '') return undefined;
  const units = probes.debugUnitsOf(call.workspace, call.session);
  if (units.length === 1) return undefined;
  return `需要一个 unit（已安装的：${units.join(', ') || '（空）'}）`;
}

function debugPrecheck(call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined {
  return debugPrecheckOf(call, deps.probes?.debugOf);
}

function debugStartPrecheck(call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined {
  return debugPrecheckOf(call, deps.probes?.debugOf) ?? debugUnitDenyOf(call, deps.probes);
}

function debugAskApproval(starting: boolean) {
  return (call: ApprovalCall) => {
    if (call.name === undefined) return undefined;
    const unit = argsOf(call)['unit'];
    const target = typeof unit === 'string' && unit !== '' ? ` [${unit}]` : '';
    return askOf(
      `${call.name}${target} takes over the user's screen to debug a workbench module`,
      pair(
        starting
          ? '要占用当前页面开始调试工作台模块，调试期间请留在该页面，允许吗？'
          : '要继续调试并再次占用当前页面，请回到该页面，允许吗？',
        starting
          ? "it takes over your screen to debug on this workspace's board — please stay on that screen. Allow?"
          : 'it needs your screen again to keep debugging — please go back to that screen. Allow?',
      ),
      pair(
        starting
          ? 'agent 要占用你的屏幕，开始调试一个工作台模块，允许吗？'
          : 'agent 要再次占用你的屏幕，继续调试工作台模块，允许吗？',
        starting
          ? 'The agent wants to take over your screen to start debugging a workbench module. Allow?'
          : 'The agent wants your screen again to keep debugging a workbench module. Allow?',
      ),
      starting
        ? shortHeadline('开始调试', 'Start debugging', typeof unit === 'string' ? unit : undefined)
        : shortHeadline('继续调试', 'Resume debugging', typeof unit === 'string' ? unit : undefined),
    );
  };
}

export interface DebugToolRuntime {
  readonly ctx: DshHostContext;
  readonly store: DebugStore;
}

async function moveOf(
  ctx: DshHostContext,
  store: DebugStore,
  exec: DshToolRunContext,
  advance: (session: string) => DebugMove,
): Promise<{ root: string; state: DebugState }> {
  const { root } = await workspaceOf(ctx, exec);
  const held = store.live(Date.now());
  const state = moveOrThrow(advance(sessionIdOf(exec) ?? ''), held);
  return { root, state };
}

export const debugToolDescriptors: readonly PanelsToolDescriptor<DebugToolRuntime>[] = [
  {
    name: DIY_DEBUG_START_TOOL,
    writes: true,
    description: '开始调试：占用用户当前页面，需用户批准一次。没有调试约定时页面工具一律拒绝。',
    parameters: {
      type: 'object',
      properties: { unit: { type: 'string', description: '模块标识；不填时仅在只有一个已安装模块时可用。' } },
      required: [],
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: passParse,
    precheck: debugStartPrecheck,
    approval: debugAskApproval(true),
    async execute(raw: unknown, exec: DshToolRunContext, runtime: DebugToolRuntime) {
      const { ctx, store } = runtime;
      const { root, title } = await workspaceOf(ctx, exec);
      const { units } = unitsOf(ctx, root);
      const asked = asText(asRecord(raw)['unit']);
      const unit = asked !== '' ? asked : units.length === 1 ? (units[0]?.unit ?? '') : '';
      if (unit === '') {
        throw new Error(`需要一个 unit（已安装的：${units.map((one) => one.unit).join(', ') || '（空）'}）`);
      }
      const held = store.live(Date.now());
      const page = await pageAt(ctx, exec, raw, { requireBoard: false, requirePact: false });
      const move = store.begin({
        sessionId: sessionIdOf(exec) ?? '',
        workspacePath: root,
        title,
        board: page.boardPath,
        unit,
        name: units.find((one) => one.unit === unit)?.name ?? unit,
        now: Date.now(),
      });
      const state = moveOrThrow(move, held);
      return plainJson({
        workspace: root,
        unit,
        board: state.board,
        phase: state.phase,
        state,
        text: renderDebugStart(state),
      });
    },
  },
  {
    name: DIY_DEBUG_PAUSE_TOOL,
    writes: true,
    description: '暂停调试（无需批准）：页面工具全部停用，不再以页面为目标；继续查看用 workbench_diy_debug_resume。',
    parameters: EMPTY,
    output: OUTPUT,
    parse: passParse,
    precheck: debugPrecheck,
    approval() {
      return { kind: 'allow' };
    },
    async execute(_raw: unknown, exec: DshToolRunContext, runtime: DebugToolRuntime) {
      const { ctx, store } = runtime;
      const { root, state } = await moveOf(ctx, store, exec, (session) => store.pause(session, Date.now()));
      return plainJson({
        workspace: root,
        unit: state.unit,
        phase: state.phase,
        state,
        text: renderDebugPause(state),
      });
    },
  },
  {
    name: DIY_DEBUG_RESUME_TOOL,
    writes: true,
    description: '继续调试（需要批准一次）：让用户回到该场调试所在的当前页面。',
    parameters: EMPTY,
    output: OUTPUT,
    parse: passParse,
    precheck: debugPrecheck,
    approval: debugAskApproval(false),
    async execute(_raw: unknown, exec: DshToolRunContext, runtime: DebugToolRuntime) {
      const { ctx, store } = runtime;
      const held = store.live(Date.now());
      const page = await pageAt(ctx, exec, { unit: held?.unit ?? '' }, {
        requireBoard: false,
        requirePact: false,
        requireUnit: false,
      });
      const { root, state } = await moveOf(ctx, store, exec, (session) => store.resume(session, Date.now()));
      return plainJson({
        workspace: root,
        unit: state.unit,
        board: page.boardPath,
        phase: state.phase,
        state,
        text: renderDebugResume(state),
      });
    },
  },
  {
    name: DIY_DEBUG_STOP_TOOL,
    writes: true,
    description: '结束调试（无需批准）：清除「占用用户当前页面」的状态与观察项。',
    parameters: EMPTY,
    output: OUTPUT,
    parse: passParse,
    precheck: debugPrecheck,
    approval() {
      return { kind: 'allow' };
    },
    async execute(_raw: unknown, exec: DshToolRunContext, runtime: DebugToolRuntime) {
      const { ctx, store } = runtime;
      const { root, state } = await moveOf(ctx, store, exec, (session) => store.stop(session, Date.now()));
      await store.settle?.();
      return plainJson({
        workspace: root,
        unit: state.unit,
        phase: 'idle',
        text: `${renderDebugStop(state)}同时结束该场调试的观察项（网络捕获 / 日志钩子；未启用的无需处理）。`,
      });
    },
  },
];

export function registerDebugTools(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  store: DebugStore,
): readonly (() => void)[] {
  return debugToolDescriptors
    .map((descriptor) => panelsToolDefinitionOf(descriptor, { ctx, store }))
    .map((tool) => tools.register(tool));
}
