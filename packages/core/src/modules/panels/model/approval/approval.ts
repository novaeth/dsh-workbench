import type { ApprovalCall, ApprovalDetail, ApprovalVerdict } from '@dsh-workbench/shared/host-internal';
import { APPROVAL_HEADLINE_TITLE_LIMIT } from '@dsh-workbench/shared/contract/approval';
import type { LongTaskRunsLookup } from '../tools/tool-descriptor';
import { LONG_TASKS_STOP_TOOL } from '../../unit';

export type { MarketSourceLookup, PanelsToolApprovalDeps } from '../tools/tool-descriptor';

export { publishVerdictFor } from '../publish/publish-approval';
export type {
  PublishApprovalPreview,
  PublishPreflightAsk,
  PublishPreflightLookup,
  PublishPreviewAsk,
  PublishPreviewLookup,
} from '../publish/publish-approval';

const SPEC_LIMIT = 80;

const TARGET_LIMIT = 20;

interface Pair {
  readonly zh: string;
  readonly en: string;
}

function missing(id: string | undefined): boolean {
  return id === undefined || id === '';
}

export function missingSourceVerdict(id: string | undefined): ApprovalVerdict {
  return {
    kind: 'deny',
    reason:
      id === undefined
        ? '这台机器上还没有选中的模块来源。先在「模块市场 → 发现」中添加并选中一个。'
        : `没有这个模块来源：${id}；先看可用的模块来源（模块市场 → 发现），再重试。`,
  };
}

function pad(token: string): string {
  return token.startsWith('[') ? ` ${token} ` : token;
}

export function pair(zh: string, en: string): ApprovalDetail {
  return { zh, en };
}

export function workbenchModule(id: string | undefined): Pair {
  return missing(id)
    ? { zh: '工作台模块', en: 'the workbench module' }
    : { zh: `工作台${pad(`[${id}]`)}模块`, en: `the workbench [${id}] module` };
}

export function workbenchPlugin(id: string | undefined): Pair {
  return missing(id)
    ? { zh: '工作台的插件', en: 'a workbench plugin' }
    : { zh: `工作台${pad(`[${id}]`)}插件`, en: `the workbench [${id}] plugin` };
}

export function workbenchDependency(id: string | undefined): Pair {
  return missing(id)
    ? { zh: '工作台共用依赖', en: 'a workbench shared dependency' }
    : { zh: `工作台共用依赖 [${id}]`, en: `the workbench shared dependency [${id}]` };
}

export function workbenchPanelRow(id: string | undefined): Pair {
  return missing(id)
    ? { zh: '工作台在当前项目的面板', en: 'the workbench panel for this project' }
    : { zh: `工作台${pad(`[${id}]`)}模块条目`, en: `the workbench [${id}] module entry` };
}

export function specOf(raw: Record<string, unknown>): string {
  const spec = typeof raw['spec'] === 'string' ? raw['spec'].replace(/\s+/g, ' ').trim() : '';
  if (spec === '') return '';
  return spec.length > SPEC_LIMIT ? `${spec.slice(0, SPEC_LIMIT)}…` : spec;
}

export function boardName(scope: string | undefined): Pair {
  return scope === 'machine'
    ? { zh: '机器级默认值', en: 'the machine-level defaults' }
    : { zh: '当前项目的面板', en: "this project's panel" };
}

export function argsOf(call: ApprovalCall): Record<string, unknown> {
  const raw = call.arguments;
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}

export function askOf(
  reason: string,
  question: ApprovalDetail,
  fallback: ApprovalDetail,
  headline?: ApprovalDetail,
): ApprovalVerdict {
  return { kind: 'ask', reason, question, fallback, ...(headline === undefined ? {} : { headline }) };
}

export function headlineOf(zh: string, en: string): ApprovalDetail {
  return { zh, en };
}

export function shortHeadline(zh: string, en: string, id: string | undefined): ApprovalDetail {
  const suffix = id === undefined || id === '' ? '' : ` ${id}`;
  const headline = { zh: `${zh}${suffix}`, en: `${en}${suffix}` };
  return [...headline.zh].length <= APPROVAL_HEADLINE_TITLE_LIMIT ? headline : headlineOf(zh, en);
}

export function panelHeadline(actionZh: string, actionEn: string, id: string | undefined): ApprovalDetail {
  const base = headlineOf(`${actionZh}面板`, `${actionEn} panel`);
  if (id === undefined || id === '') return base;
  const headline = headlineOf(`${actionZh} ${id} 面板`, `${actionEn} ${id} panel`);
  return [...headline.zh].length <= APPROVAL_HEADLINE_TITLE_LIMIT ? headline : base;
}

export function updateAsk(
  tool: string,
  id: string | undefined,
  noun: string,
  target: Pair,
  headline: ApprovalDetail,
): ApprovalVerdict {
  return askOf(
    `${tool} ${id ?? ''} updates ${noun} on this machine`,
    pair(`会更新${target.zh}，允许吗？`, `it updates ${target.en}. Allow?`),
    pair(`agent 想更新${target.zh}，允许吗？`, `The agent wants to update ${target.en}. Allow?`),
    headline,
  );
}

export function textOf(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function presentTextOf(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function clipped(text: string): string {
  const chars = [...text];
  return chars.length > TARGET_LIMIT ? `${chars.slice(0, TARGET_LIMIT).join('')}…` : text;
}

function stopVerdict(call: ApprovalCall, runs: LongTaskRunsLookup | undefined): ApprovalVerdict {
  const raw = argsOf(call);
  const unit = textOf(raw, 'unit');
  const id = textOf(raw, 'id');
  if (unit === '' || id === '') return { kind: 'allow' };
  const run = runs?.().get(unit)?.snapshot(id) ?? null;
  if (runs !== undefined && run === null) return { kind: 'allow' };
  const session = run?.session ?? '';
  if (session !== '' && session === call.session) return { kind: 'allow' };
  const target = run === null ? '' : run.target.trim();
  const where =
    target === ''
      ? `工作台 [${unit}] 的一个长任务`
      : `工作台 [${unit}] 的「${clipped(target)}」长任务`;
  const whereEn =
    target === ''
      ? `a long-running workbench job [${unit}]`
      : `a long-running workbench job [${unit}] "${clipped(target)}"`;
  const origin = session === '' ? '由用户发起' : '由其他会话发起';
  const originEn = session === '' ? 'the user started' : 'another session started';
  return askOf(
    `${LONG_TASKS_STOP_TOOL} ${unit} stops a long run someone else started`,
    pair(`会停止${where}，${origin}，允许吗？`, `it stops ${whereEn} ${originEn}. Allow?`),
    pair(
      `agent 想停止${where}，${origin}，允许吗？`,
      `The agent wants to stop ${whereEn} ${originEn}. Allow?`,
    ),
    headlineOf('停止长任务', 'Stop long task'),
  );
}

export function stopVerdictFor(call: ApprovalCall, longTaskRuns: LongTaskRunsLookup | undefined): ApprovalVerdict | undefined {
  return stopVerdict(call, longTaskRuns);
}
