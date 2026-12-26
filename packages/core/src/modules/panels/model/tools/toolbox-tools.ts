import { panelsToolDefinitionOf, registerTools } from './tool-registry-guard';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host';
import { sessionIdOf } from '@dsh-workbench/shared/host';
import { presetOfSession } from '@/shared/api/host/prompt/preset-scope';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import { toolScopeContextOf } from '@/shared/api/host/tool/tool-scope';
import { effectiveWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';
import { TOOLBOX_CLOSE_TOOL, TOOLBOX_LIST_TOOL, TOOLBOX_OPEN_TOOL } from '../../unit';
import { textOutput } from './tool-output';
import type { PackId, Toolbox } from './toolbox';
import { PACK_TARGET_LIMIT } from './toolbox';
import type { PanelsToolDescriptor } from './tool-descriptor';

const OUTPUT = textOutput();

const TARGETS_PARAM = {
  type: 'array',
  items: { type: 'string' },
  description: `工具包 id，最多 ${String(PACK_TARGET_LIMIT)} 个。`,
};

function targetsOf(raw: unknown): readonly string[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const value = (raw as Record<string, unknown>)['targets'];
  if (!Array.isArray(value)) return [];
  return value.flatMap((one) => (typeof one === 'string' && one.trim() !== '' ? [one.trim()] : []));
}

function presetOf(ctx: DshHostContext, exec: DshToolRunContext | undefined): string | null {
  return toolScopeContextOf(exec?.agent, (handle) => presetOfSession(ctx, handle))?.preset ?? null;
}

function catalogText(
  toolbox: Toolbox,
  session: string | null,
  preset: string | null,
  workspace: string | null,
): string {
  const lines = [
    '工作台工具包：',
    ...toolbox
      .catalog(workspace)
      .filter((pack) => !(preset === DIY_PRESET_ID && pack.id === 'manage'))
      .map((pack) => (pack.hint === '' ? `- ${pack.id}` : `- ${pack.id} — ${pack.hint}`)),
  ];
  const open = [...toolbox.packsOf(session, preset)];
  lines.push(open.length === 0 ? '当前已开启：无' : `当前已开启：${open.join('、')}`);
  return lines.join('\n');
}

function unavailableText(): string {
  return '这个 dsh 版本读不到会话 id。工作台工具包全部可用，直接调用所需工具，无需先开启。';
}

interface TargetPlan {
  readonly session: string;
  readonly packs: readonly PackId[];
}

function targetPlan(
  raw: unknown,
  exec: DshToolRunContext,
  toolbox: Toolbox,
  allowHidden: boolean,
  preset: string | null,
  workspace: string | null,
): TargetPlan | { readonly error: string } {
  const session = sessionIdOf(exec);
  if (session === null) return { error: unavailableText() };
  const targets = targetsOf(raw);
  if (targets.length > PACK_TARGET_LIMIT) {
    return {
      error: `一次最多 ${String(PACK_TARGET_LIMIT)} 个工具包；当前给了 ${String(targets.length)} 个。分批调用。`,
    };
  }
  if (targets.length === 0) return { error: `需要提供 targets（可多个）。${errorText(toolbox, workspace, preset, [])}` };
  const { packs, unknown, hidden } = toolbox.resolve(targets, allowHidden ? undefined : workspace);
  if (unknown.length > 0) return { error: errorText(toolbox, workspace, preset, unknown) };
  if (!allowHidden && hidden.length > 0) return { error: hiddenText(hidden) };
  if (preset === DIY_PRESET_ID && packs.includes('manage')) {
    return {
      error:
        'DIY 模式下不提供 manage 工具包：查看已安装模块、停用面板模块、安装模块、安装模块包、卸载模块、查看或停止长任务，用 diy-flow 与 diy-build；' +
        `当前可用的包见 ${TOOLBOX_LIST_TOOL}。`,
    };
  }
  return { session, packs };
}

function errorText(
  toolbox: Toolbox,
  workspace: string | null,
  preset: string | null,
  unknown: readonly string[],
): string {
  const available = toolbox
    .catalog(workspace)
    .filter((pack) => !(preset === DIY_PRESET_ID && pack.id === 'manage'))
    .map((pack) => pack.id);
  const named = unknown.length === 0 ? '' : `没有这些工具包：${unknown.join('、')}。`;
  return `${named}可用：${available.join(' / ')}；先调用 ${TOOLBOX_LIST_TOOL} 查看用途。`;
}

function hiddenText(hidden: readonly string[]): string {
  return `未在面板上：${hidden.join('、')}。先用 workbench_panels_show 把模块启用到面板，再开启它的工具包。`;
}

function openedText(toolbox: Toolbox, session: string, preset: string | null, newly: readonly PackId[]): string {
  const open = [...toolbox.packsOf(session, preset)];
  const already = open.filter((pack) => !newly.includes(pack));
  const parts = [
    newly.length === 0 ? '这些工具包原本已开启。' : `已开启：${newly.join('、')}`,
    already.length === 0 ? '' : `原本已开启：${already.join('、')}`,
    '下一次调用即可使用。相关事项完成或后续不再需要时，调用 workbench_toolbox_close 关闭。',
  ];
  return parts.filter((line) => line !== '').join('\n');
}

function closedText(toolbox: Toolbox, session: string, preset: string | null, closed: readonly PackId[]): string {
  const open = [...toolbox.packsOf(session, preset)];
  const parts = [
    closed.length === 0 ? '这些工具包原本未开启。' : `已关闭：${closed.join('、')}`,
    open.length === 0 ? '当前没有已开启的工具包。' : `仍已开启：${open.join('、')}`,
  ];
  return parts.join('\n');
}

export interface ToolboxToolRuntime {
  readonly ctx: DshHostContext;
  readonly toolbox: Toolbox;
}

const targetParams = {
  type: 'object',
  properties: { targets: TARGETS_PARAM },
  required: ['targets'],
  additionalProperties: false,
};

export const toolboxToolDescriptors: readonly PanelsToolDescriptor<ToolboxToolRuntime>[] = [
  {
    name: TOOLBOX_LIST_TOOL,
    writes: false,
    description: '列出工作台工具包与当前已开启的包。不确定开哪个包时先调用。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUTPUT,
    async execute(_raw: unknown, exec: DshToolRunContext, runtime: ToolboxToolRuntime) {
      const session = sessionIdOf(exec) ?? null;
      const workspace = await effectiveWorkspaceOf(runtime.ctx, exec);
      return { text: catalogText(runtime.toolbox, session, presetOf(runtime.ctx, exec), workspace) };
    },
  },
  {
    name: TOOLBOX_OPEN_TOOL,
    writes: false,
    description:
      '开启工作台工具包；开启后其中的工具才进入上下文。' +
      `包 id 与用途见 ${TOOLBOX_LIST_TOOL}；MCP 用 mcp:<server>，模块用 unit:<id>。` +
      'DIY 模式默认开启 diy-flow，且不提供 manage。',
    parameters: targetParams,
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext, runtime: ToolboxToolRuntime) {
      const workspace = await effectiveWorkspaceOf(runtime.ctx, exec);
      const plan = targetPlan(raw, exec, runtime.toolbox, false, presetOf(runtime.ctx, exec), workspace);
      if ('error' in plan) return { text: plan.error };
      const newly = runtime.toolbox.open(plan.session, plan.packs, presetOf(runtime.ctx, exec));
      return {
        packs: [...plan.packs],
        newly: [...newly],
        text: openedText(runtime.toolbox, plan.session, presetOf(runtime.ctx, exec), newly),
      };
    },
  },
  {
    name: TOOLBOX_CLOSE_TOOL,
    writes: false,
    description: '关闭工作台工具包，把其中的工具移出本次会话上下文。',
    parameters: targetParams,
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext, runtime: ToolboxToolRuntime) {
      const workspace = await effectiveWorkspaceOf(runtime.ctx, exec);
      const plan = targetPlan(raw, exec, runtime.toolbox, true, presetOf(runtime.ctx, exec), workspace);
      if ('error' in plan) return { text: plan.error };
      const closed = runtime.toolbox.close(plan.session, plan.packs, presetOf(runtime.ctx, exec));
      return {
        packs: [...plan.packs],
        closed: [...closed],
        text: closedText(runtime.toolbox, plan.session, presetOf(runtime.ctx, exec), closed),
      };
    },
  },
];

export function registerToolboxTools(ctx: DshHostContext, toolbox: Toolbox): Array<() => void> {
  return registerTools(
    ctx,
    '跳过工具包控制工具注册',
    toolboxToolDescriptors.map((descriptor) => panelsToolDefinitionOf(descriptor, { ctx, toolbox })),
  );
}
