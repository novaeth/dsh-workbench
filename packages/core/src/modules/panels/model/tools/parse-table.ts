import type { ParseTable, Parsed } from '@dsh-workbench/shared/host';
import { ok, refuse } from '@dsh-workbench/shared/host';
import { hasPlanContent, planArgsProblemOf } from '../flow/plan-draft';
import { BOARD_TARGETS } from '../config';
import {
  DIY_BUILD_TOOL,
  DIY_GATE_TOOL,
  DIY_DEBUG_PAUSE_TOOL,
  DIY_DEBUG_RESUME_TOOL,
  DIY_DEBUG_START_TOOL,
  DIY_DEBUG_STOP_TOOL,
  DIY_INSTALL_TOOL,
  DIY_PLAN_TOOL,
  DIY_PUBLISH_TOOL,
  DIY_RECORD_PREPARE_TOOL,
  DIY_SHOW_TOOL,
  LONG_TASKS_STOP_TOOL,
  MARKET_DISABLE_TOOL,
  MARKET_ENABLE_TOOL,
  MODULES_INSTALL_BUNDLE_TOOL,
  MODULES_INSTALL_TOOL,
  MODULES_UNINSTALL_PLUGIN_TOOL,
  MODULES_UNINSTALL_TOOL,
  MODULES_UPDATE_DEPENDENCY_TOOL,
  MODULES_UPDATE_PLUGIN_TOOL,
  MODULES_UPDATE_TOOL,
  MODULES_UPDATE_WORKBENCH_TOOL,
  PANELS_FOLLOW_TOOL,
  PANELS_HIDE_TOOL,
  PANELS_MOVE_TOOL,
  PANELS_RESET_TOOL,
  PANELS_SHOW_TOOL,
} from '../../unit';

function recordOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}

function textOf(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value.trim() : '';
}

function pass(raw: unknown): Parsed<unknown> {
  return ok(raw);
}

function scopeProblemOf(record: Record<string, unknown>): string | undefined {
  const scope = record['scope'];
  if (scope === undefined) return undefined;
  if (typeof scope === 'string' && (BOARD_TARGETS as readonly string[]).includes(scope)) return undefined;
  return `无法识别的 scope：${String(scope)}（可用值：workspace / machine）`;
}

function requiredText(tool: string, key: string, hint: string) {
  return (raw: unknown): Parsed<unknown> => {
    const record = recordOf(raw);
    return textOf(record, key) === '' ? refuse(`${tool} 缺少 ${key}（${hint}）。`) : ok(raw);
  };
}

function panelSwitchParse(tool: string) {
  return (raw: unknown): Parsed<unknown> => {
    const record = recordOf(raw);
    if (textOf(record, 'id') === '') return refuse(`${tool} 缺少 id（模块标识，如 issues）。`);
    const scopeProblem = scopeProblemOf(record);
    return scopeProblem === undefined ? ok(raw) : refuse(scopeProblem);
  };
}

function panelMoveParse(raw: unknown): Parsed<unknown> {
  const record = recordOf(raw);
  if (textOf(record, 'id') === '') return refuse(`${PANELS_MOVE_TOOL} 缺少 id（模块标识，如 issues）。`);
  const scopeProblem = scopeProblemOf(record);
  if (scopeProblem !== undefined) return refuse(scopeProblem);
  if (textOf(record, 'scope') === 'machine') {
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
  if (textOf(record, 'scope') === 'machine') {
    return refuse('机器级默认值没有"恢复跟随"这一操作；它本身就是默认值，直接用 show / hide 写入。');
  }
  return ok(raw);
}

function bundleParse(raw: unknown): Parsed<unknown> {
  return textOf(recordOf(raw), 'spec') === ''
    ? refuse('缺少 spec（包名，可带版本，如 @scope/module@1.2.3）；也可以是 git 地址 / tarball / 本地绝对路径。')
    : ok(raw);
}

function recordPrepareParse(raw: unknown): Parsed<unknown> {
  return textOf(recordOf(raw), 'url') === ''
    ? refuse(
        '需要该页面的 url（用户访问系统的入口）。先用 workbench_diy_recon 探测，或询问用户通常在哪里查看；不要猜测站点。',
      )
    : ok(raw);
}

function planParse(raw: unknown): Parsed<unknown> {
  const problem = planArgsProblemOf(recordOf(raw));
  return problem === null ? ok(raw) : refuse(problem);
}

export function panelsParseTable(): ParseTable {
  const idHint = '模块标识，如 issues';
  const unitHint = '模块标识；已安装与可用见 workbench_diy_status';
  const unitEntry = (name: string) => ({ parse: requiredText(name, 'unit', unitHint) });
  return new Map([
    [DIY_PLAN_TOOL, { parse: planParse }],
    [PANELS_SHOW_TOOL, { parse: panelSwitchParse(PANELS_SHOW_TOOL) }],
    [PANELS_HIDE_TOOL, { parse: panelSwitchParse(PANELS_HIDE_TOOL) }],
    [PANELS_MOVE_TOOL, { parse: panelMoveParse }],
    [PANELS_RESET_TOOL, { parse: panelResetParse }],
    [PANELS_FOLLOW_TOOL, { parse: panelFollowParse }],
    [MODULES_INSTALL_TOOL, { parse: requiredText(MODULES_INSTALL_TOOL, 'id', idHint) }],
    [MODULES_UPDATE_TOOL, { parse: requiredText(MODULES_UPDATE_TOOL, 'id', idHint) }],
    [MODULES_UNINSTALL_TOOL, { parse: requiredText(MODULES_UNINSTALL_TOOL, 'id', idHint) }],
    [MODULES_INSTALL_BUNDLE_TOOL, { parse: bundleParse }],
    [
      MODULES_UPDATE_DEPENDENCY_TOOL,
      { parse: requiredText(MODULES_UPDATE_DEPENDENCY_TOOL, 'id', '共用依赖 id，如 extension:demo / lib:demo') },
    ],
    [
      MODULES_UPDATE_PLUGIN_TOOL,
      { parse: requiredText(MODULES_UPDATE_PLUGIN_TOOL, 'plugin', '插件包名，如 inventory；名字见模块市场「已安装插件」') },
    ],
    [
      MODULES_UNINSTALL_PLUGIN_TOOL,
      { parse: requiredText(MODULES_UNINSTALL_PLUGIN_TOOL, 'plugin', '插件包名，如 inventory；名字见模块市场「已安装插件」') },
    ],
    [MODULES_UPDATE_WORKBENCH_TOOL, { parse: pass }],
    [MARKET_ENABLE_TOOL, { parse: pass }],
    [MARKET_DISABLE_TOOL, { parse: pass }],
  [DIY_BUILD_TOOL, unitEntry(DIY_BUILD_TOOL)],
  [DIY_PUBLISH_TOOL, unitEntry(DIY_PUBLISH_TOOL)],
  [DIY_GATE_TOOL, unitEntry(DIY_GATE_TOOL)],
  [DIY_INSTALL_TOOL, unitEntry(DIY_INSTALL_TOOL)],
  [DIY_SHOW_TOOL, unitEntry(DIY_SHOW_TOOL)],
    [DIY_RECORD_PREPARE_TOOL, { parse: recordPrepareParse }],
    [DIY_DEBUG_START_TOOL, { parse: pass }],
    [DIY_DEBUG_PAUSE_TOOL, { parse: pass }],
    [DIY_DEBUG_RESUME_TOOL, { parse: pass }],
    [DIY_DEBUG_STOP_TOOL, { parse: pass }],
    [LONG_TASKS_STOP_TOOL, { parse: pass }],
  ]);
}

export { hasPlanContent };
