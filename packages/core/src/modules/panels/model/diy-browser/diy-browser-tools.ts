import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/base';
import type { BrowserToolKind } from '@dsh-workbench/shared/host-internal/adapters';
import { BROWSER_READ_SESSION, BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { pathsWrite, productWrite, type WriteIntent } from '@dsh-workbench/shared/host-internal/seam';
import { dirname } from 'node:path';
import { objectSchemaOf } from '../tools/tool-registry-guard';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { cropPngFile } from '@/shared/api/host/diy/png-crop';
import { recordOf } from '@dsh-workbench/shared/host-internal/base';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { asNumber } from '../tools/tool-params';
import { text as asText } from '@dsh-workbench/shared/host-internal/base';
import { browserBridgeOf } from '@/shared/api/host/workbench/runtime-surface';
import { requireBridge } from './browser-door';
import { hostOfUrl } from '@dsh-workbench/shared/host-internal/base';
import { LOOK_TIMEOUT_MS, runBrowserStep, wireOf, type Wire } from './diy-browser';
import { payloadOf } from './browser-result';
import { createRecordSession, type RecordSession } from '../diy-record/diy-record-tab';
import { clipNote, clipOf, defaultShotPath, deviceClipRect } from './diy-browser-clip';
import { ensureDirOf } from '@/shared/api/host/diy/diy-artifacts';
import { pageAt, type PageHandle } from './diy-page';
import { UNIT_PROP } from '../diy/diy-schema';
import { cardSelectorOf } from '../diy/diy-scripts';
import {
  DIY_CLICK_TOOL,
  DIY_DIALOG_TOOL,
  DIY_EVAL_TOOL,
  DIY_FILL_TOOL,
  DIY_FIND_TOOL,
  DIY_HOVER_TOOL,
  DIY_HTML_TOOL,
  DIY_KEYS_TOOL,
  DIY_NETWORK_TOOL,
  DIY_SCREENSHOT_TOOL,
  DIY_SCROLL_TOOL,
  DIY_STATE_TOOL,
  DIY_TYPE_TOOL,
  DIY_WAIT_TOOL,
  type PanelsToolName,
} from '../../unit';

const DEFAULT_TIMEOUT_MS = 30000;
const CARD_TAIL = ' .wb-card';
const VIEWPORT_SCRIPT = '({ dpr: window.devicePixelRatio, width: window.innerWidth, height: window.innerHeight })';

export const CARD_TOKEN = '$card';

export interface BrowserToolRow {
  readonly tool: PanelsToolName;
  readonly kind: BrowserToolKind;
  readonly description: string;
  readonly card?: boolean | undefined;
  readonly clip?: boolean | undefined;
  readonly in?: boolean | undefined;
}

export function cardSelectorIn(unit: string): string {
  return `${cardSelectorOf(unit)}${CARD_TAIL}`;
}

function stringsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((one) => asText(one)).filter((one) => one !== '');
}

function withToken(argv: readonly string[], card: string): string[] {
  return argv.map((one) => one.split(CARD_TOKEN).join(card));
}

export function evalWrapped(script: string, card: string): string {
  return `(() => { const root = document.querySelector(${JSON.stringify(card)}); if (root === null) return null;\n${script}\n})()`;
}

function wrapFirst(argv: readonly string[], card: string): string[] {
  const first = argv[0];
  if (first === undefined || first.startsWith('-')) return [...argv];
  return [evalWrapped(first, card), ...argv.slice(1)];
}

export interface BrowserToolCall {
  readonly args: readonly string[];
  readonly card?: string | undefined;
}

export function toolCallOf(row: BrowserToolRow, raw: Record<string, unknown>, unit: string): BrowserToolCall {
  const card = cardSelectorIn(unit);
  const declared = stringsOf(raw['args']);
  const script = row.in === true && asText(raw['in']) === 'card' ? wrapFirst(declared, card) : declared;
  const args = withToken(script, card);
  return row.card === true && asText(raw['scope']) === 'card' ? { args, card } : { args };
}

export const BROWSER_TOOL_ROWS: Readonly<Record<BrowserToolKind, Omit<BrowserToolRow, 'kind'>>> = {
  state: { tool: DIY_STATE_TOOL, description: '查看当前页面：URL、标题、可点击元素及其索引。' },
  html: {
    tool: DIY_HTML_TOOL,
    description: '读取 DOM：默认整页 HTML；--as json 返回元素树。',
    card: true,
  },
  find: {
    tool: DIY_FIND_TOOL,
    description: '按 CSS 或语义查找元素；ref 只在当次快照内有效。',
    card: true,
  },
  click: { tool: DIY_CLICK_TOOL, description: '点击一个元素。', card: true },
  hover: { tool: DIY_HOVER_TOOL, description: '鼠标移到元素上。', card: true },
  type: { tool: DIY_TYPE_TOOL, description: '选中元素后输入文字。', card: true },
  fill: { tool: DIY_FILL_TOOL, description: '把值设进输入框。', card: true },
  keys: { tool: DIY_KEYS_TOOL, description: '向焦点元素发送按键。' },
  scroll: { tool: DIY_SCROLL_TOOL, description: '滚动一屏（up|down）。' },
  wait: {
    tool: DIY_WAIT_TOOL,
    description: '等待条件：选择器 / 文字 / 时间 / XHR / 下载。',
    card: true,
  },
  eval: { tool: DIY_EVAL_TOOL, description: '在页面中执行 JS，返回脚本结果。', in: true },
  screenshot: {
    tool: DIY_SCREENSHOT_TOOL,
    description: '截图写入文件；传 clip（CSS px）只截该区域。',
    clip: true,
  },
  network: {
    tool: DIY_NETWORK_TOOL,
    description: '查看捕获的网络请求（URL / 方法 / key）；取不到请求体，要取就用 _eval 发请求。',
  },
  dialog: { tool: DIY_DIALOG_TOOL, description: '接受或关闭 JS 弹窗。' },
};

export const BROWSER_TOOLS: readonly BrowserToolRow[] = Object.entries(BROWSER_TOOL_ROWS).map(([kind, spec]) => ({
  kind: kind as BrowserToolKind,
  ...spec,
}));

function argsHelpOf(ctx: DshHostContext, kind: BrowserToolKind): string {
  return browserBridgeOf(ctx)?.tools().find((one) => one.kind === kind)?.argsHelp ?? '';
}

function parametersOf(row: BrowserToolRow, argsHelp: string): Record<string, unknown> {
  const properties: Record<string, unknown> = {
    unit: UNIT_PROP,
    args: { type: 'array', items: { type: 'string' }, description: argsHelp },
    timeoutMs: { type: 'number', description: '毫秒；默认 30000。' },
    read: {
      type: 'string',
      description: '后台窗口的站点地址（已登录页面，Desktop）。',
    },
  };
  if (row.card === true) {
    properties['scope'] = {
      type: 'string',
      enum: ['page', 'card'],
      description: 'card = 限定在该模块界面内；默认 page。',
    };
  }
  if (row.in === true) {
    properties['in'] = {
      type: 'string',
      enum: ['page', 'card'],
      description: 'card = 在模块根节点中执行（注入 root，自行 return）。',
    };
  }
  if (row.clip === true) {
    properties['clip'] = objectSchemaOf(
      {
        x: { type: 'number', description: '左（CSS px）。' },
        y: { type: 'number', description: '上（CSS px）。' },
        width: { type: 'number', description: '宽（CSS px）。' },
        height: { type: 'number', description: '高（CSS px）。' },
      },
      {
        required: ['x', 'y', 'width', 'height'],
        additionalProperties: false,
        description: '只截该区域：先整屏再本地裁剪；不在视口内时退回整屏。',
      },
    );
  }
  return { type: 'object', properties, additionalProperties: false };
}

async function viewportOf(page: PageHandle): Promise<{ dpr: number; width: number; height: number }> {
  const step = await runBrowserStep(
    page.wire,
    page.session,
    { op: { kind: 'eval', script: VIEWPORT_SCRIPT } },
    LOOK_TIMEOUT_MS,
  );
  const parsed = step.payload;
  return {
    dpr: asNumber(parsed?.['dpr']) ?? 1,
    width: asNumber(parsed?.['width']) ?? 0,
    height: asNumber(parsed?.['height']) ?? 0,
  };
}

function needsCardOf(row: BrowserToolRow, raw: Record<string, unknown>): boolean {
  if (row.in === true && asText(raw['in']) === 'card') return true;
  if (row.card === true && asText(raw['scope']) === 'card') return true;
  return stringsOf(raw['args']).some((one) => one.includes(CARD_TOKEN));
}

async function onSiteOnce(wire: Wire | undefined, site: string): Promise<boolean> {
  const step = await runBrowserStep(
    wire,
    BROWSER_READ_SESSION,
    { op: { kind: 'url' } },
    LOOK_TIMEOUT_MS,
  );
  const want = hostOfUrl(site);
  if (want === '' || hostOfUrl(step.stdout.trim()) === want) return false;
  await runBrowserStep(
    wire,
    BROWSER_READ_SESSION,
    { op: { kind: 'open', url: site } },
    LOOK_TIMEOUT_MS,
  );
  return true;
}

function loginHintOf(stdout: string, site: string): string {
  const code = payloadOf(stdout)?.['code'];
  if (code === 'not-logged-in') {
    return `未登录：先在 ${site} 登录，再重新运行（读取模式约定：脚本返回 { ok: false, code: "not-logged-in" }）。`;
  }
  if (code === 'not-on-site') {
    return `当前不在 ${site}：已打开过页面。让用户在该窗口中切换并登录，然后重新运行。`;
  }
  return '';
}

function readRefusalOf(row: BrowserToolRow, raw: Record<string, unknown>): string {
  const cardAsked =
    asText(raw['unit']) !== '' ||
    asText(raw['scope']) === 'card' ||
    asText(raw['in']) === 'card' ||
    stringsOf(raw['args']).some((one) => one.includes(CARD_TOKEN));
  if (cardAsked) {
    return '后台窗口没有「用户模块界面」：unit、scope=card、in=card 与 $card 仅在页面调试模式下可用。';
  }
  const clipAsked = row.clip === true && raw['clip'] !== undefined && raw['clip'] !== null;
  return clipAsked ? '后台窗口不支持截图裁剪：clip 仅在页面调试模式下可用；提供文件路径时截取整屏。' : '';
}

async function runReadTool(
  row: BrowserToolRow,
  ctx: DshHostContext,
  raw: Record<string, unknown>,
  site: string,
  record: RecordSession,
): Promise<Record<string, unknown>> {
  const refused = readRefusalOf(row, raw);
  if (refused !== '') throw new Error(refused);
  const wire = wireOf(ctx);
  requireBridge(wire, '驱动浏览器');
  const requested = asNumber(raw['timeoutMs']);
  const timeoutMs = requested !== undefined && requested > 0 ? requested : DEFAULT_TIMEOUT_MS;
  const args = stringsOf(raw['args']);
  const retained = record.retained();
  const onRetained = retained !== null && retained.site !== '' && hostOfUrl(retained.site) === hostOfUrl(site);
  const session = onRetained ? BROWSER_RECORD_SESSION : BROWSER_READ_SESSION;
  const tab = onRetained && retained !== null ? retained.tab : undefined;
  const opened = onRetained ? false : await onSiteOnce(wire, site);
  const step = await runBrowserStep(
    wire,
    session,
    { op: { kind: 'tool', tool: row.kind, args }, ...(tab === undefined ? {} : { tab }) },
    timeoutMs,
  );
  const hint = row.in === true ? loginHintOf(step.stdout, site) : '';
  return {
    session,
    verb: step.verb ?? row.kind,
    argv: step.args ?? args,
    opened,
    ok: step.ok,
    exitCode: step.exitCode,
    timedOut: step.timedOut,
    truncated: step.truncated,
    stdout: hint === '' ? step.stdout : `${step.stdout}\n${hint}`,
    stderr: step.stderr,
  };
}

async function runBrowserTool(
  row: BrowserToolRow,
  ctx: DshHostContext,
  raw: unknown,
  exec: DshToolRunContext,
  record: RecordSession,
): Promise<Record<string, unknown>> {
  const args = recordOf(raw);
  const read = asText(args['read']);
  if (read !== '') return runReadTool(row, ctx, args, read, record);
  const page = await pageAt(ctx, exec, raw, { requireUnit: false });
  if (needsCardOf(row, page.args) && page.unit === '') {
    throw new Error(
      '使用模块作用域（scope=card / $card / in=card）时必须提供 unit；当前工作区有多个模块，无法确定目标模块界面。',
    );
  }
  const requested = asNumber(page.args['timeoutMs']);
  const timeoutMs = requested !== undefined && requested > 0 ? requested : DEFAULT_TIMEOUT_MS;
  const call = toolCallOf(row, page.args, page.unit);
  const clip = row.clip === true ? clipOf(page.args['clip']) : undefined;
  const clipAsked = row.clip === true && page.args['clip'] !== undefined;
  let file = '';
  let injectFile: string | undefined;
  let intent: WriteIntent = productWrite();
  if (row.clip === true) {
    const given = call.args[0] !== undefined && !call.args[0].startsWith('-') ? call.args[0] : '';
    if (given === '') {
      file = defaultShotPath(page.artifactsDir, page.unit, Date.now());
      injectFile = file;
      ensureDirOf(dirname(file));
    } else {
      file = given;
      intent = pathsWrite([file]);
    }
  }
  const step = await runBrowserStep(
    page.wire,
    page.session,
    {
      op: {
        kind: 'tool',
        tool: row.kind,
        args: call.args,
        ...(call.card === undefined ? {} : { card: call.card }),
        ...(injectFile === undefined ? {} : { file: injectFile }),
      },
    },
    timeoutMs,
    intent,
  );
  const shot: Record<string, unknown> = {};
  if (row.clip === true) {
    shot['file'] = step.ok ? file : '';
    if (clipAsked && clip === undefined) {
      shot['cropped'] = false;
      shot['cropReason'] = 'clip 不是完整矩形（需 x/y ≥ 0、width/height > 0），已返回整屏图。';
    } else if (clip !== undefined && step.ok) {
      const viewport = await viewportOf(page);
      const note = clipNote(clip, viewport);
      if (note === '') {
        const crop = cropPngFile(file, file, deviceClipRect(clip, viewport.dpr));
        shot['cropped'] = crop.ok;
        shot['cropReason'] = crop.reason;
      } else {
        shot['cropped'] = false;
        shot['cropReason'] = note;
      }
    }
  }
  return {
    workspace: page.root,
    unit: page.unit,
    verb: step.verb ?? row.kind,
    argv: step.args ?? call.args,
    ok: step.ok,
    exitCode: step.exitCode,
    timedOut: step.timedOut,
    truncated: step.truncated,
    stdout: step.stdout,
    stderr: step.stderr,
    ...shot,
  };
}

export interface BrowserToolRuntime {
  readonly ctx: DshHostContext;
  readonly record: RecordSession;
}

export const browserToolDescriptors: readonly PanelsToolDescriptor<BrowserToolRuntime>[] = BROWSER_TOOLS.map((row) => ({
  name: row.tool,
  writes: false,
  description: row.description,
  parameters: (runtime) => parametersOf(row, argsHelpOf(runtime.ctx, row.kind)),
  output: OUTPUT,
  approval() {
    return { kind: 'allow' };
  },
  async execute(raw: unknown, exec: DshToolRunContext, runtime: BrowserToolRuntime) {
    return plainJson(await runBrowserTool(row, runtime.ctx, raw, exec, runtime.record));
  },
}));

export function browserToolRuntimeOf(
  ctx: DshHostContext,
  record: RecordSession = createRecordSession(),
): BrowserToolRuntime {
  return { ctx, record };
}

export { clipNote, clipOf, defaultShotPath, deviceClipRect, type PngClip } from './diy-browser-clip';
