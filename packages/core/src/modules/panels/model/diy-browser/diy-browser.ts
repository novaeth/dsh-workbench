import { text as textOf } from '@dsh-workbench/shared/host-internal/base';
export { textOf };
import { PLUGIN_ID, type DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { productWrite, type Seam, type WriteIntent } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BrowserBridgeOp,
  BrowserBridgePort,
  BrowserBridgeResult,
  BrowserWindowMode,
} from '@dsh-workbench/shared/host-internal/adapters';
import { browserBridgeOf } from '@/shared/api/host/workbench/runtime-surface';
import { PAGE_PROBE } from '../diy/diy-scripts';
import { evalPayloadOf } from '../diy/diy-eval';

export const LOOK_TIMEOUT_MS = 30000;

export interface BrowserStep extends BrowserBridgeResult {
  readonly payload?: Record<string, unknown> | undefined;
}

export interface BrowserCall {
  readonly op: BrowserBridgeOp;
  readonly tab?: string | undefined;
}

export function plainLine(command: string, argv: readonly string[]): string {
  return [command, ...argv].map(quoteShellArg).join(' ');
}

export function jsonOf(raw: string): Record<string, unknown> | undefined {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export type WireRead = (stdout: string) => unknown;

export interface Wire {
  readonly bridge?: BrowserBridgePort | undefined;
}

export function wireOf(ctx: DshHostContext): Wire {
  const bridge = browserBridgeOf(ctx);
  return bridge === undefined ? {} : { bridge };
}

export function payloadOf(raw: string, read?: WireRead): Record<string, unknown> | undefined {
  const text = raw.trim();
  if (text === '') return undefined;
  let value: unknown;
  try {
    value = read?.(text);
  } catch {
    value = undefined;
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  return jsonOf(text);
}

function withPayload(result: BrowserBridgeResult): BrowserStep {
  const value = result.value;
  const payload =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : typeof value === 'string'
        ? jsonOf(value)
        : jsonOf(result.stdout);
  return payload === undefined ? { ...result } : { ...result, payload };
}

async function runBrowserWindow(
  wire: Wire | undefined,
  session: string,
  call: BrowserCall,
  window: BrowserWindowMode,
  timeoutMs: number,
  intent: WriteIntent,
): Promise<BrowserStep> {
  const bridge = wire?.bridge;
  if (bridge === undefined) throw new Error('当前运行时没有浏览器桥，无法驱动浏览器');
  const result = await bridge.run({
    op: call.op,
    session,
    window,
    ...(call.tab === undefined ? {} : { tab: call.tab }),
    timeoutMs,
    intent,
  });
  return withPayload(result);
}

function stepperOf(window: BrowserWindowMode) {
  return (
    wire: Wire | undefined,
    session: string,
    call: BrowserCall,
    timeoutMs: number = LOOK_TIMEOUT_MS,
    intent: WriteIntent = productWrite(),
  ): Promise<BrowserStep> => runBrowserWindow(wire, session, call, window, timeoutMs, intent);
}

export const runBrowserStep = stepperOf('background');

export const runForegroundStep = stepperOf('foreground');

export interface BoundTab {
  readonly ok: boolean;
  readonly url: string;
  readonly title: string;
  readonly reason: string;
}

export async function bindCurrentTab(
  wire: Wire | undefined,
  session: string,
  timeoutMs?: number,
): Promise<BoundTab> {
  const step = await runBrowserStep(wire, session, { op: { kind: 'bind' } }, timeoutMs);
  const parsed = step.payload;
  if (parsed === undefined) {
    return { ok: false, url: '', title: '', reason: step.timedOut ? '没在 30 秒内返回' : step.stderr || step.stdout };
  }
  const error = parsed['error'];
  if (typeof error === 'object' && error !== null) {
    const message = textOf((error as Record<string, unknown>)['message']);
    return { ok: false, url: '', title: '', reason: message === '' ? '运行时报了个错' : message };
  }
  return { ok: true, url: textOf(parsed['url']), title: textOf(parsed['title']), reason: '' };
}

export interface WorkbenchPage {
  readonly ok: boolean;
  readonly url: string;
  readonly title: string;
  readonly where: string;
  readonly board: string;
  readonly open: boolean | null;
  readonly shown: boolean;
}

export async function workbenchPageOf(
  wire: Wire | undefined,
  session: string,
): Promise<WorkbenchPage> {
  const step = await runBrowserStep(wire, session, { op: { kind: 'eval', script: evalPayloadOf(PAGE_PROBE) } });
  const parsed = step.payload;
  if (parsed === undefined) return { ok: false, url: '', title: '', where: '', board: '', open: null, shown: false };
  const raw = parsed['open'];
  return {
    ok: textOf(parsed['plugin']) === PLUGIN_ID,
    url: textOf(parsed['url']),
    title: textOf(parsed['title']),
    where: textOf(parsed['where']),
    board: textOf(parsed['board']),
    open: typeof raw === 'boolean' ? raw : null,
    shown: parsed['shown'] === true,
  };
}

export async function writeShotsDir(seam: Seam, dir: string): Promise<boolean> {
  const line = ['mkdir', '-p', dir].map((one) => `'${one}'`).join(' ');
  const result = await seam.run({ command: line, intent: productWrite(), timeoutMs: LOOK_TIMEOUT_MS });
  return result.exitCode === 0 && !result.timedOut;
}

export interface PageHandshake {
  readonly ok: boolean;
  readonly bound: boolean;
  readonly page: WorkbenchPage;
  readonly reason: string;
}

export async function readyPageOf(
  wire: Wire | undefined,
  session: string,
): Promise<PageHandshake> {
  const already = await workbenchPageOf(wire, session);
  if (already.ok) return { ok: true, bound: false, page: already, reason: '' };
  const bound = await bindCurrentTab(wire, session);
  if (!bound.ok) {
    return { ok: false, bound: false, page: already, reason: bound.reason };
  }
  const after = await workbenchPageOf(wire, session);
  return { ok: after.ok, bound: true, page: after, reason: '' };
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}
