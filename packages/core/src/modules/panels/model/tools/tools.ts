import { panelsToolDefinitionsOf, registerTools } from './tool-registry-guard';
import type { ApprovalCall, DshHostContext, DshToolRunContext, Parsed } from '@dsh-workbench/shared/host';
import type { ValueHandoff } from '@dsh-workbench/shared/host';
import { ok, refuse } from '@dsh-workbench/shared/host';
import { panelsHandoffEntry } from '../unit/handoff';
import { textOutput } from './tool-output';
import { effectiveWorkspaceOf } from '@/shared/api/host/workbench/workspace-root';
import { BOARD_TARGETS, DEFAULT_BOARD_TARGET, type BoardTarget, type PanelEntry } from '../config';
import type { PanelsService } from '../service';
import { argumentTextOf, recordOf } from './tool-params';
import {
  PANELS_FOLLOW_TOOL,
  PANELS_HIDE_TOOL,
  PANELS_LIST_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_SHOW_TOOL,
} from '../../unit';
import {
  argsOf,
  askOf,
  boardName,
  panelHeadline,
  pair,
  presentTextOf,
  textOf,
  workbenchPanelRow,
} from '../approval/approval';
import type { PanelsToolApprovalDeps, PanelsToolDescriptor } from './tool-descriptor';

const MACHINE_LABEL = '机器级默认值（尚未配置过的工作区默认启用以下模块）：';

const MACHINE_CAVEAT = '机器级默认值只影响尚未配置过的工作区；已经配置过的工作区保持自己的选择。';

const SCOPE_PARAM = {
  type: 'string',
  description: 'workspace（默认）当前工作区；machine 机器级默认值，只影响尚未配置过的工作区。',
  enum: [...BOARD_TARGETS],
};

const ID_PARAM = { type: 'string', description: '模块标识（如 inventory）。' };

const ID_SCOPE_PARAMS = {
  type: 'object',
  properties: { id: ID_PARAM, scope: SCOPE_PARAM },
  required: ['id'],
  additionalProperties: false,
};

function listed(entries: readonly PanelEntry[]): string {
  return entries
    .map(
      (entry, index) =>
        `${index + 1}. ${entry.id} · ${entry.shown ? '已启用' : '已停用'}` +
        `${entry.hasCard ? '' : '（无模块界面）'}${entry.source === 'user' ? ' · 用户改过' : ''}`,
    )
    .join('\n');
}

function render(entries: readonly PanelEntry[], workspace: string | null, scope: BoardTarget): string {
  if (scope === 'machine') {
    if (entries.length === 0) return '机器级默认值为空。尚未配置过的工作区默认不启用任何模块。先调用 workbench_panels_show 添加一项。';
    return `${MACHINE_LABEL}\n${listed(entries)}`;
  }
  const where = workspace === null ? '（不知道当前会话在哪个工作区）' : workspace;
  if (entries.length === 0) return `当前工作区的面板为空（${where}）。先调用 workbench_panels_show 添加一项。`;
  return `当前工作区：${where}\n${listed(entries)}`;
}

function parseScope(raw: unknown): BoardTarget {
  if (raw === undefined) return DEFAULT_BOARD_TARGET;
  if (typeof raw === 'string' && BOARD_TARGETS.includes(raw as BoardTarget)) return raw as BoardTarget;
  throw new Error(`无法识别的 scope：${String(raw)}（可用值：workspace / machine）`);
}

const panelsOutput = () =>
  textOutput({
    units: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          shown: { type: 'boolean' },
          order: { type: 'integer' },
          hasCard: { type: 'boolean' },
          source: { type: 'string' },
        },
        additionalProperties: true,
      },
    },
  });

const OUTPUT = panelsOutput();

function idOf(raw: unknown): string | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const value = (raw as Record<string, unknown>)['id'];
  return typeof value === 'string' ? value : undefined;
}

function scopeOf(raw: unknown): BoardTarget {
  if (typeof raw !== 'object' || raw === null) return parseScope(undefined);
  return parseScope((raw as Record<string, unknown>)['scope']);
}

function scopeProblemOf(record: Record<string, unknown>): string | undefined {
  const scope = record['scope'];
  if (scope === undefined) return undefined;
  if (typeof scope === 'string' && (BOARD_TARGETS as readonly string[]).includes(scope)) return undefined;
  return `无法识别的 scope：${String(scope)}（可用值：workspace / machine）`;
}

function panelSwitchParse(tool: string) {
  return (raw: unknown): Parsed<unknown> => {
    const record = recordOf(raw);
    if (argumentTextOf(record, 'id') === '') return refuse(`${tool} 缺少 id（模块标识，如 issues）。`);
    const scopeProblem = scopeProblemOf(record);
    return scopeProblem === undefined ? ok(raw) : refuse(scopeProblem);
  };
}

function panelMoveParse(raw: unknown): Parsed<unknown> {
  const record = recordOf(raw);
  if (argumentTextOf(record, 'id') === '') return refuse(`${PANELS_MOVE_TOOL} 缺少 id（模块标识，如 issues）。`);
  const scopeProblem = scopeProblemOf(record);
  if (scopeProblem !== undefined) return refuse(scopeProblem);
  if (argumentTextOf(record, 'scope') === 'machine') {
    return refuse(
      '机器级默认板没有顺序这一说：它只回答"默认开哪几行"。顺序是每个工作区自己的 —— 要排顺序就用默认作用域的那一次 move（或面板里拖动）。',
    );
  }
  return ok(raw);
}

function panelResetParse(raw: unknown): Parsed<unknown> {
  const scopeProblem = scopeProblemOf(recordOf(raw));
  return scopeProblem === undefined ? ok(raw) : refuse(scopeProblem);
}

function panelFollowParse(raw: unknown): Parsed<unknown> {
  const record = recordOf(raw);
  const scopeProblem = scopeProblemOf(record);
  if (scopeProblem !== undefined) return refuse(scopeProblem);
  if (argumentTextOf(record, 'scope') === 'machine') {
    return refuse('机器级默认值没有"恢复跟随"这一操作；它本身就是默认值，直接用 show / hide 写入。');
  }
  return ok(raw);
}

function switchPrecheck(call: ApprovalCall, deps: PanelsToolApprovalDeps): string | undefined {
  const lookup = deps.probes?.switchDenyOf;
  if (lookup === undefined) return undefined;
  return lookup(textOf(argsOf(call), 'id'));
}

export interface PanelToolRuntime {
  readonly ctx: DshHostContext;
  readonly panels: PanelsService;
  readonly values?: ValueHandoff | undefined;
}

function approvalIdOf(call: ApprovalCall): { readonly raw: Record<string, unknown>; readonly id: string | undefined } {
  const raw = argsOf(call);
  return { raw, id: presentTextOf(raw, 'id') ?? presentTextOf(raw, 'unit') };
}

export const panelToolDescriptors: readonly PanelsToolDescriptor<PanelToolRuntime>[] = [
  {
    name: PANELS_LIST_TOOL,
    writes: false,
    description:
      '查看面板配置：已启用哪些模块、顺序如何。当前工作区优先，未单独配置的项跟随机器级默认值；' +
      '机器级默认值只影响尚未配置过的工作区。',
    parameters: { type: 'object', properties: { scope: SCOPE_PARAM }, additionalProperties: false },
    output: OUTPUT,
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels, values } = runtime;
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const units = panels.list(workspace, scope);
      if (scope === 'workspace') {
        const entry = panelsHandoffEntry(workspace === null ? {} : { path: workspace });
        if (entry !== undefined) values?.hand(entry, units);
      }
      return { units, text: render(units, workspace, scope) };
    },
  },
  {
    name: PANELS_SHOW_TOOL,
    writes: true,
    description: '启用该模块：恢复此前停用的项，启用模块界面与 agent 工具，并清除机器级默认值中的禁用记录。',
    parameters: ID_SCOPE_PARAMS,
    output: OUTPUT,
    parse: panelSwitchParse(PANELS_SHOW_TOOL),
    precheck: switchPrecheck,
    approval(call) {
      const { raw, id } = approvalIdOf(call);
      const scope = presentTextOf(raw, 'scope');
      const board = boardName(scope);
      const row = workbenchPanelRow(id);
      return askOf(
        `${PANELS_SHOW_TOOL} ${id ?? ''} puts a workbench module row on this project's board`,
        pair(`会把${row.zh}加回${board.zh}，允许吗？`, `it puts ${row.en} back on ${board.en}. Allow?`),
        pair(`agent 想把${row.zh}加到${board.zh}，允许吗？`, `The agent wants to put ${row.en} on ${board.en}. Allow?`),
        panelHeadline('添加', 'Add', id),
      );
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels } = runtime;
      const id = idOf(raw) ?? '';
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const units = panels.show(id, workspace, scope);
      const text =
        scope === 'machine'
          ? `已把 ${id} 写入机器级默认值（同时清除默认值中的「不要」标记）。${MACHINE_CAVEAT}\n${render(units, workspace, scope)}`
          : `已启用 ${id}（当前工作区）。\n${render(units, workspace, scope)}`;
      return { units, text };
    },
  },
  {
    name: PANELS_HIDE_TOOL,
    writes: true,
    description:
      '当前工作区明确不要该模块：模块界面与 agent 工具同时停用，机器级默认启用的模块也同样停用；' +
      '其他项目不受影响，恢复用 workbench_panels_show。scope=machine 写入「不要」标记，优先于已启用列表。',
    parameters: ID_SCOPE_PARAMS,
    output: OUTPUT,
    parse: panelSwitchParse(PANELS_HIDE_TOOL),
    precheck: switchPrecheck,
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels } = runtime;
      const id = idOf(raw) ?? '';
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const units = panels.hide(id, workspace, scope);
      const text =
        scope === 'machine'
          ? `已把 ${id} 写入机器级默认值的「不要」标记（并从已启用列表中清除）。${MACHINE_CAVEAT}\n${render(units, workspace, scope)}`
          : `已停用 ${id}：当前工作区明确不要它。\n${render(units, workspace, scope)}`;
      return { units, text };
    },
  },
  {
    name: PANELS_MOVE_TOOL,
    writes: true,
    description: '调整顺序：移到指定位置（默认最前），新启用的行排在最后；顺序只属于工作区。',
    parameters: {
      type: 'object',
      properties: {
        id: ID_PARAM,
        index: { type: 'integer', description: '位置，从 0 开始计数（按当前已启用的行）。' },
        scope: SCOPE_PARAM,
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: panelMoveParse,
    precheck: switchPrecheck,
    approval(call) {
      const { raw, id } = approvalIdOf(call);
      const scope = presentTextOf(raw, 'scope');
      const board = boardName(scope);
      const row = workbenchPanelRow(id);
      const index = raw['index'];
      const at = typeof index === 'number' && Number.isInteger(index) && index > 0 ? index : 0;
      const place =
        at === 0 ? { zh: '最前面', en: 'the front' } : { zh: `第 ${at + 1} 位`, en: `position ${at + 1}` };
      return askOf(
        `${PANELS_MOVE_TOOL} ${id ?? ''} reorders the workbench panel`,
        pair(
          `会把${row.zh}移到${board.zh}${at === 0 ? '' : '的'}${place.zh}，允许吗？`,
          `it moves ${row.en} to ${place.en} of ${board.en}. Allow?`,
        ),
        pair(`agent 想把${row.zh}移到${place.zh}，允许吗？`, `The agent wants to move ${row.en} to ${place.en}. Allow?`),
        panelHeadline('移动', 'Move', id),
      );
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels } = runtime;
      const id = idOf(raw) ?? '';
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const index = typeof raw === 'object' && raw !== null && typeof (raw as { index?: unknown }).index === 'number'
        ? ((raw as { index: number }).index)
        : 0;
      const units = panels.move(id, index, workspace, scope);
      const text =
        scope === 'machine'
          ? `已把 ${id} 放到机器级默认值第 ${index + 1} 位，只影响尚未配置过的工作区。${MACHINE_CAVEAT}\n${render(units, workspace, scope)}`
          : `已把 ${id} 放到第 ${index + 1} 位。\n${render(units, workspace, scope)}`;
      return { units, text };
    },
  },
  {
    name: PANELS_RESET_TOOL,
    writes: true,
    description: '清除当前工作区修改过的行，全部恢复为跟随机器级默认值；scope=machine 清除整份机器级默认值。',
    parameters: {
      type: 'object',
      properties: { scope: SCOPE_PARAM },
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: panelResetParse,
    approval(call) {
      const { raw } = approvalIdOf(call);
      const scope = presentTextOf(raw, 'scope');
      const board = boardName(scope);
      return askOf(
        `${PANELS_RESET_TOOL} clears the rows this project changed on the workbench panel`,
        pair(
          scope === 'machine' ? '会清空工作台的机器级默认值，允许吗？' : '会清空工作台在当前项目中的面板配置，允许吗？',
          `it clears the rows this project changed on the workbench ${board.en}. Allow?`,
        ),
        pair(
          scope === 'machine'
            ? 'agent 想清空工作台的机器级默认值，允许吗？'
            : 'agent 想清空工作台在当前项目中的面板配置，允许吗？',
          `The agent wants to clear this project's rows on the workbench ${board.en}. Allow?`,
        ),
        { zh: scope === 'machine' ? '重置机器级面板' : '重置项目面板', en: scope === 'machine' ? 'Reset machine panel' : 'Reset project panel' },
      );
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels } = runtime;
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const units = panels.reset(workspace, scope);
      const text =
        scope === 'machine'
          ? `机器级默认值已清空。此后未修改过的工作区默认不启用任何模块。${MACHINE_CAVEAT}\n${render(units, workspace, scope)}`
          : `当前工作区修改过的行已全部清除，每一行都恢复为跟随机器级默认值。\n${render(units, workspace, scope)}`;
      return { units, text };
    },
  },
  {
    name: PANELS_FOLLOW_TOOL,
    writes: true,
    description: '让某一行恢复为跟随机器级默认值（带 id 仅限该行，不带则全部）。',
    parameters: {
      type: 'object',
      properties: { id: ID_PARAM, scope: SCOPE_PARAM },
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: panelFollowParse,
    approval(call) {
      const { id } = approvalIdOf(call);
      const row = workbenchPanelRow(id);
      return askOf(
        `${PANELS_FOLLOW_TOOL} ${id ?? ''} puts a workbench panel row back to following the machine-level board`,
        pair(`会把${row.zh}恢复为跟随机器级默认值，允许吗？`, `it puts ${row.en} back to following the machine-level board. Allow?`),
        pair(`agent 想将${row.zh}恢复为跟随机器级默认值，允许吗？`, `The agent wants to put ${row.en} back to following the machine-level board. Allow?`),
        panelHeadline('恢复', 'Restore', id),
      );
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: PanelToolRuntime) {
      const { ctx, panels } = runtime;
      const id = idOf(raw);
      const scope = scopeOf(raw);
      const workspace = await effectiveWorkspaceOf(ctx, exec);
      const units = panels.follow(workspace, id);
      return {
        units,
        text:
          id === undefined
            ? `当前工作区修改过的行已全部清除，每一行都恢复为跟随机器级默认值。默认值以后修改时，这里随之变化。\n${render(units, workspace, scope)}`
            : `${id} 已恢复跟随：它不再由当前工作区设定，改为跟随机器级默认值。\n${render(units, workspace, scope)}`,
      };
    },
  },
];

export function registerPanelTools(
  ctx: DshHostContext,
  panels: PanelsService,
  values?: ValueHandoff,
): Array<() => void> {
  const runtime: PanelToolRuntime = {
    ctx,
    panels,
    ...(values === undefined ? {} : { values }),
  };
  return registerTools(ctx, '跳过户表面板工具注册', panelsToolDefinitionsOf(panelToolDescriptors, runtime));
}
