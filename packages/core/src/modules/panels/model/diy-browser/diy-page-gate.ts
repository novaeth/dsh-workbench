import { noBridgeText } from './browser-door';
import type { BoardFactState, BoardSituation } from '@dsh-workbench/shared/host-internal/workspace';
import { debugRefusalOf } from '@dsh-workbench/shared/host-internal/diy';
import type { DebugState } from '@dsh-workbench/shared/host-internal/diy';
import type { PageHandshake, WorkbenchPage } from './diy-browser';
import { unitRequiredText } from '../diy/diy-units';

export interface PageOptions {
  readonly requireWorkbench?: boolean | undefined;
  readonly requireUnit?: boolean | undefined;
  readonly requireBoard?: boolean | undefined;
  readonly requirePact?: boolean | undefined;
}

export interface PageGateFacts {
  readonly options: PageOptions;
  readonly pageDebug: boolean;
  readonly bridge: boolean;
  readonly held: DebugState | null;
  readonly sessionId: string | null;
  readonly unit: string;
  readonly pool: readonly string[];
  readonly title: string;
  readonly handshake?: PageHandshake | undefined;
  readonly board?: BoardFactState | undefined;
  readonly situation?: BoardSituation | undefined;
}

export type PageGateRefusal =
  | 'unit-required'
  | 'no-bridge'
  | 'no-pact'
  | 'desktop'
  | 'foreign-pact'
  | 'paused'
  | 'connect-failed'
  | 'not-workbench'
  | 'off-board'
  | 'board-gate';

export type PageGateResult =
  | { readonly verdict: 'allow'; readonly code: 'allow'; readonly text: undefined }
  | { readonly verdict: 'refuse'; readonly code: PageGateRefusal; readonly text: string };

function refuse(code: PageGateRefusal, text: string): PageGateResult {
  return { verdict: 'refuse', code, text };
}

function allow(): PageGateResult {
  return { verdict: 'allow', code: 'allow', text: undefined };
}

function pausedText(held: DebugState): string {
  return (
    `调试已暂停（${held.unit}）：查看、操作、网络与日志等页面工具全部停用，不再以页面为目标。` +
    '要继续查看，调用 workbench_diy_debug_resume（会再次请求用户批准）；在此之前可以修改源码、执行 build 或运行门禁。'
  );
}

function missingPactText(): string {
  return (
    '当前没有调试约定：查看、操作、网络与日志类工具只在约定内可用。' +
    '先调用 workbench_diy_debug_start（unit=…；需用户批准一次，批准后用户被告知调试期间留在该页面），再查看；' +
    '结束时调用 workbench_diy_debug_stop。'
  );
}

export const SINGLE_HOLD_TAIL = '一台机器同时只允许一场：让该会话先调用 workbench_diy_debug_stop，或等它结束。';

function foreignPactText(held: DebugState): string {
  return `另一场调试正在占用该页面（${held.sessionId} 正在调试 ${held.unit}）。${SINGLE_HOLD_TAIL}`;
}

function offBoardText(held: DebugState, situation: BoardSituation): string {
  const where = held.title === '' ? '该场调试所在的工作区' : `「${held.title}」`;
  const what =
    situation === 'off-workspace'
      ? `用户当前不在${where}（工作台选中的是其他工作区）`
      : situation === 'panel-closed'
        ? '工作台看板未显示在页面上（右栏已收起，或该列已让给其他面板）'
        : `当前页面显示的不是${where}的面板`;
  const next =
    situation === 'off-workspace'
      ? `让用户在左栏切回${where}`
      : situation === 'panel-closed'
        ? '让用户把「工作台看板」切回，或展开右栏'
        : `让用户把该页面切回${where}`;
  return (
    `${what}。查看、操作、网络与日志类工具当前不可用，不会以其他面板为目标。` +
    `${held.unit} 的调试仍处于进行中（没有自动将它置为 paused）：${next}。` +
    '要停止调用 workbench_diy_debug_pause（不询问审批）；页面切回后即可继续查看。'
  );
}

function boardGateText(
  situation: BoardSituation,
  unit: string,
  page: WorkbenchPage,
  title: string,
): string {
  const where = title === '' ? '该场调试所在的工作区' : `「${title}」`;
  if (situation === 'off-workspace') {
    return (
      `用户当前不在${where}，工作台选中的是 ${page.where || '（无法确定）'}。` +
      `${where}的面板未显示在页面上，看不到 ${unit} 的模块界面，也不会以其他面板为目标。` +
      `让用户在左栏切回${where}；在此之前可以继续修改源码、执行 build 或运行门禁。`
    );
  }
  if (situation === 'panel-closed') {
    return (
      '工作台看板未显示在页面上（右栏处于收起状态，或该页面已让给其他面板：文件预览、模块市场等）。' +
      `让用户把「工作台看板」切回或展开右栏，再继续查看 ${unit}。`
    );
  }
  return (
    `当前页面显示的是 ${page.board || '（无法确定）'} 的面板，${where}的面板不在当前页面。` +
    `看不到 ${unit} 的模块界面，也不会以其他面板为目标。让用户在左栏切回${where}；` +
    '在此之前可以继续修改源码、执行 build 或运行门禁。'
  );
}

function desktopPageText(page?: WorkbenchPage): string {
  const bound =
    page === undefined || page.url === ''
      ? ''
      : `现在绑到的是 ${page.title || '(没有标题)'} ${page.url}。`;
  return (
    'Desktop 不支持页面调试：工作台页面位于 Electron 窗口（dsh-app://app/），运行时浏览器扩展只能查看 Chrome 标签。' +
    '因此不带 read 的查看、操作、网络与日志工具没有可绑定的目标。这不是扩展未连接：' +
    '扩展已连接，只是看不到 Electron 窗口。' +
    bound +
    '站点探索使用同一工具的 read=<地址> 走后台窗口；录制（_record_*）与' +
    '宿主侧的 diy_status / panel / list 行为不变。'
  );
}

export function pageGateOf(facts: PageGateFacts): PageGateResult {
  const { options, held, handshake } = facts;
  if (facts.unit === '' && options.requireUnit !== false) {
    return refuse('unit-required', unitRequiredText(facts.pool));
  }
  if (!facts.bridge) return refuse('no-bridge', noBridgeText('操作浏览器'));
  if (options.requirePact !== false) {
    if (held === null) {
      return facts.pageDebug
        ? refuse('no-pact', missingPactText())
        : refuse('desktop', desktopPageText());
    }
    const refusal = debugRefusalOf(held, 'pause', facts.sessionId ?? '');
    if (refusal === 'not-owner') return refuse('foreign-pact', foreignPactText(held));
    if (refusal === 'already-paused') return refuse('paused', pausedText(held));
  }
  if (handshake === undefined) return allow();
  if (!handshake.ok && options.requireWorkbench !== false && !facts.pageDebug) {
    return refuse('desktop', desktopPageText(handshake.page));
  }
  if (!handshake.ok && !handshake.bound) {
    return refuse(
      'connect-failed',
      `无法连接浏览器：${handshake.reason}。先让用户把工作台页面切到前台（仅第一次需要）；仍失败就运行一次运行时自检（doctor），确认扩展已连接。`,
    );
  }
  if (!handshake.ok && options.requireWorkbench !== false) {
    const page = handshake.page;
    return refuse(
      'not-workbench',
      `当前页面不是工作台（${page.title || '(没有标题)'} ${page.url}）。让用户把工作台页面切到前台后再调用；只查看用户当前正在查看的页面。`,
    );
  }
  const offBoard = facts.board === 'other' || facts.board === 'hidden';
  const situation = facts.situation ?? 'other-board';
  if (options.requirePact !== false && held !== null && offBoard) {
    return refuse('off-board', offBoardText(held, situation));
  }
  if (options.requireBoard !== false && offBoard) {
    return refuse('board-gate', boardGateText(situation, facts.unit, handshake.page, facts.title));
  }
  return allow();
}
