import { text as textOf } from '@dsh-workbench/shared/host-internal/guards';
import { looseRecordOrUndefined } from '@dsh-workbench/shared/host-internal/guards';
export { textOf };
import { type DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { quoteShellArg } from '@dsh-workbench/shared/host-internal/platform';
import { productWrite, type Seam, type WriteIntent } from '@dsh-workbench/shared/host-internal/seam';
import type {
  BrowserBridgeOp,
  BrowserBridgeResult,
  BrowserWindowMode,
} from '@dsh-workbench/shared/host-internal/adapters';
import { browserBridgeOf } from '@/shared/api/host/workbench/runtime-surface';
import { PAGE_PROBE, pageProbeReadOf } from '../diy/diy-page-script-protocol';
import { evalPayloadOf } from '../diy/diy-eval';
import { payloadOf } from './browser-result';
import { requireBridge, type Wire } from './browser-door';

export type { Wire };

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

export function wireOf(ctx: DshHostContext): Wire {
  const bridge = browserBridgeOf(ctx);
  return bridge === undefined ? {} : { bridge };
}

function withPayload(result: BrowserBridgeResult): BrowserStep {
  const payload = payloadOf(result);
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
  const bridge = requireBridge(wire, '驱动浏览器');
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
  const record = looseRecordOrUndefined(error);
  if (record !== undefined) {
    const message = textOf(record['message']);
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
  const parsed = pageProbeReadOf(step.payload);
  if (parsed === undefined) return { ok: false, url: '', title: '', where: '', board: '', open: null, shown: false };
  return {
    ok: parsed.plugin === PLUGIN_ID,
    url: parsed.url,
    title: parsed.title,
    where: parsed.where,
    board: parsed.board,
    open: parsed.open,
    shown: parsed.shown,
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
