import type { DshHostContext, DshToolDefinition, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import type { DebugMove, DebugRefusal, DebugState, DebugStore } from '@dsh-workbench/shared/host';
import { asRecord, asText, OUTPUT, plainJson, unitTool, unitsOf, workspaceOf } from '../diy/diy-context';
import { pageAt } from './diy-page';
import {
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_DEBUG_STOP_TOOL,
} from '../../unit';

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

function debugToolOf(
  name: string,
  description: string,
  run: (exec: DshToolRunContext) => Promise<unknown>,
): DshToolDefinition {
  return {
    name,
    description,
    parameters: EMPTY,
    output: OUTPUT,
    execute: (_raw, exec) => run(exec),
  };
}

export function registerDebugTools(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  store: DebugStore,
): readonly (() => void)[] {
  const startTool = unitTool({
    name: DIY_DEBUG_START_TOOL,
    description: '开始调试：占用用户当前页面，需用户批准一次。没有调试约定时页面工具一律拒绝。',
    unitHint: '模块标识；不填时仅在只有一个已安装模块时可用。',
    async run(raw: unknown, exec: DshToolRunContext) {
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
  });

  const moveOf = async (
    exec: DshToolRunContext,
    advance: (session: string) => DebugMove,
  ): Promise<{ root: string; state: DebugState }> => {
    const { root } = await workspaceOf(ctx, exec);
    const held = store.live(Date.now());
    const state = moveOrThrow(advance(sessionIdOf(exec) ?? ''), held);
    return { root, state };
  };

  const pauseTool = debugToolOf(
    DIY_DEBUG_PAUSE_TOOL,
    '暂停调试（无需批准）：页面工具全部停用，不再以页面为目标；继续查看用 workbench_diy_debug_resume。',
    async (exec) => {
      const { root, state } = await moveOf(exec, (session) => store.pause(session, Date.now()));
      return plainJson({
        workspace: root,
        unit: state.unit,
        phase: state.phase,
        state,
        text: renderDebugPause(state),
      });
    },
  );

  const resumeTool = debugToolOf(
    DIY_DEBUG_RESUME_TOOL,
    '继续调试（需要批准一次）：让用户回到该场调试所在的当前页面。',
    async (exec) => {
      const held = store.live(Date.now());
      const page = await pageAt(ctx, exec, { unit: held?.unit ?? '' }, {
        requireBoard: false,
        requirePact: false,
        requireUnit: false,
      });
      const { root, state } = await moveOf(exec, (session) => store.resume(session, Date.now()));
      return plainJson({
        workspace: root,
        unit: state.unit,
        board: page.boardPath,
        phase: state.phase,
        state,
        text: renderDebugResume(state),
      });
    },
  );

  const stopTool = debugToolOf(
    DIY_DEBUG_STOP_TOOL,
    '结束调试（无需批准）：清除「占用用户当前页面」的状态与观察项。',
    async (exec) => {
      const { root, state } = await moveOf(exec, (session) => store.stop(session, Date.now()));
      await store.settle?.();
      return plainJson({
        workspace: root,
        unit: state.unit,
        phase: 'idle',
        text: `${renderDebugStop(state)}同时结束该场调试的观察项（网络捕获 / 日志钩子；未启用的无需处理）。`,
      });
    },
  );

  return [
    tools.register(startTool),
    tools.register(pauseTool),
    tools.register(resumeTool),
    tools.register(stopTool),
  ];
}
