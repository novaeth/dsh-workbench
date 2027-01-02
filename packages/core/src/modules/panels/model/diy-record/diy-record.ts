import { bridgeOn } from '../diy-browser/browser-door';
import { join } from 'node:path';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { BROWSER_RECORD_SESSION } from '@dsh-workbench/shared/host-internal/data';
import { isBrowserAppName } from '@dsh-workbench/shared/host-internal/platform';
import { now, pollUntil, sleep } from '@dsh-workbench/shared/host-internal/runtime';
import type { RecordState, RecordStore } from '@dsh-workbench/shared/host-internal/diy';
import {
  LIVE_TAIL_LINES,
  keepCaptureFile,
  readCaptureLines,
  readCaptureLinesWithKey,
  readCaptureRound,
  readCaptureText,
  stopLiveCapture,
  type LiveCaptures,
} from '@/shared/api/host/diy/diy-capture-live';
import { workbenchFocusBackOf } from '@/shared/api/host/workbench/workbench-environment';

import { actBrowser, type ActStep } from '../diy-browser/diy-browser-act';
import type { Wire } from '../diy-browser/diy-browser';
import { tabsOf } from '../diy-browser/browser-result';
import { RECORD_ARM_SCRIPTS, RECORD_RESET_SCRIPT } from './diy-record-scripts';
import { RECORD_READ_SCRIPT } from './diy-record-read-scripts';
import { recordEval, type RecordSession } from './diy-record-tab';
import type { CaptureRows } from './diy-record-capture';
import type { CaptureRead } from './diy-record-capture-source';
import type { CaptureEntry } from './diy-record-capture';
import { domainOfUrl } from '@dsh-workbench/shared/host-internal/workspace';
import { readDomainsOf, renderRecordDetail } from './diy-record-text';
import { recordPageOf, type RecordCall, type RecordPageRead } from './diy-record-page-protocol';
import type { RecordDetailFacts } from './diy-record-text';
import { plainJson } from '../tools/tool-output';

export const OPEN_TIMEOUT_MS = 30000;
export const SETTLE_MS = 2000;
export const WAIT_CAP_MS = 15 * 60 * 1000;
export const POLL_MS = 1000;
const BRING_BACK_MS = 350;
const CAPTURE_TAIL_LINES = LIVE_TAIL_LINES;

export { STATIC_URL_PATTERN } from '@/shared/api/host/diy/diy-capture-live';
export const DETAIL_MAX_BYTES = 60000;

export interface ArmOutcome {
  readonly step: ActStep;
  readonly part: number;
  readonly parts: number;
}

export interface ArmOptions {
  readonly reset?: boolean;
}

export async function armRecordPage(
  wire: Wire | undefined,
  session: string,
  options: ArmOptions = {},
  record?: RecordSession,
): Promise<ArmOutcome> {
  if (options.reset === true) {
    await actBrowser(wire, session, recordEval(RECORD_RESET_SCRIPT, record));
  }
  const parts = RECORD_ARM_SCRIPTS.length;
  let out: ArmOutcome | undefined;
  for (const [index, script] of RECORD_ARM_SCRIPTS.entries()) {
    const step = await actBrowser(wire, session, recordEval(script, record));
    out = { step, part: index + 1, parts };
    if (!step.ok) break;
  }
  if (out === undefined) throw new Error('没有可注入的录制条脚本');
  return out;
}

export interface RecordPageSnapshot {
  readonly step: ActStep;
  readonly page: RecordPageRead;
}

export async function readRecordPage(
  wire: Wire | undefined,
  record: RecordSession,
): Promise<RecordPageSnapshot> {
  const step = await actBrowser(wire, BROWSER_RECORD_SESSION, recordEval(RECORD_READ_SCRIPT, record));
  return { step, page: recordPageOf(step.payload) };
}

export interface ReadRecordWait {
  readonly step: ActStep;
  readonly page: RecordPageRead;
  readonly stepOk: boolean;
  readonly timedOut: boolean;
  readonly waitedMs: number;
  readonly over: boolean;
}

export async function readRecordWithWait(input: {
  readonly wire: Wire | undefined;
  readonly record: RecordSession;
  readonly store: RecordStore;
  readonly sessionId: string;
  readonly held: RecordState;
  readonly waitMs: number;
}): Promise<ReadRecordWait> {
  const { wire, record, store, sessionId, held, waitMs } = input;
  const over = held.phase === 'finished';
  const opened = waitMs === 0 ? 0 : now();
  const deadline = opened + waitMs;
  const sync = (page: RecordPageRead): void => {
    if (page.ok && page.phase === 'recording' && page.t0 !== null) {
      if (store.live(now())?.phase === 'armed') store.started(sessionId, page.t0, now());
    }
    if (page.ok && page.phase === 'finished' && page.t1 !== null) {
      if (store.live(now())?.phase === 'armed' && page.t0 !== null) {
        store.started(sessionId, page.t0, now());
      }
      if (store.live(now())?.phase === 'recording') store.finished(sessionId, page.t1, now());
    }
  };
  if (!over) await armRecordPage(wire, BROWSER_RECORD_SESSION, {}, record);
  const first = await readRecordPage(wire, record);
  let step = first.step;
  let page = first.page;
  const stepOk = step.ok;
  sync(page);
  let firstPoll = true;
  const outcome =
    waitMs === 0 || page.phase === 'finished'
      ? 'met'
      : await pollUntil(
          async () => {
            if (firstPoll) {
              firstPoll = false;
              return false;
            }
            const next = await readRecordPage(wire, record);
            step = next.step;
            if (next.page.ok) page = next.page;
            sync(page);
            return page.phase === 'finished';
          },
          { waitMs: Math.max(0, deadline - now()), pollMs: POLL_MS },
        );
  const timedOut = !over && waitMs > 0 && outcome === 'timeout' && page.phase !== 'finished';
  const waitedMs = opened === 0 ? 0 : now() - opened;
  return { step, page, stepOk, timedOut, waitedMs, over };
}

export function rememberWorkbenchApp(session: RecordSession, app: string | undefined): void {
  session.rememberApp(app);
}

export async function frontAppNow(ctx: DshHostContext): Promise<string | undefined> {
  try {
    return await adaptersOf(ctx).runtime.frontApp?.(ctx);
  } catch {
    return undefined;
  }
}

async function bringBackOnce(ctx: DshHostContext, session: RecordSession): Promise<boolean> {
  const app = session.app();
  if (app === undefined) return false;
  try {
    return (await adaptersOf(ctx).runtime.bringToFront?.(ctx, app)) === true;
  } catch {
    return false;
  }
}


export async function raiseBrowserNow(ctx: DshHostContext): Promise<boolean> {
  try {
    return (await adaptersOf(ctx).runtime.raiseBrowser?.(ctx)) === true;
  } catch {
    return false;
  }
}

export async function bringBackWorkbench(
  ctx: DshHostContext,
  session: RecordSession,
  deployment: 'web' | 'desktop',
): Promise<boolean> {
  if (!workbenchFocusBackOf(deployment)) return true;
  const app = session.app();
  if (app === undefined) return false;
  const front = await frontAppNow(ctx);
  if (front === undefined) return false;
  if (front === app) return true;
  if (!isBrowserAppName(front)) return false;
  if (await bringBackOnce(ctx, session)) return true;
  await pauseFor(BRING_BACK_MS);
  return bringBackOnce(ctx, session);
}

export const pauseFor = (ms: number) => sleep(ms);

export function waitOf(value: unknown): number {
  const raw = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.min(Math.max(raw, 0), WAIT_CAP_MS);
}

export function foreignDomainText(design: unknown, url: string): string {
  const known = readDomainsOf(design);
  if (known.length === 0) return '';
  const domain = domainOfUrl(url);
  if (domain === '' || known.includes(domain)) return '';
  return (
    `该页面（${domain}）与本模块已探明的数据来源（${known.join(' / ')}）不在同一个域。` +
    '录制的请求原文只保留在本机（工作台的取证目录），不允许跨域录制。改用对应域的页面，或先说明本模块的数据来源。'
  );
}

export function captureFileOf(artifactsDir: string, unit: string): string {
  return join(artifactsDir, `rec-${unit}.jsonl`);
}

export function lastCaptureFileOf(file: string): string {
  return `${file}.last`;
}

export async function startRecordCapture(
  wire: Wire | undefined,
  session: string,
  file: string,
  live: LiveCaptures,
  rows?: CaptureRows,
): Promise<boolean> {
  const bridge = bridgeOn(wire);
  if (bridge === undefined) return false;
  return live.start({ bridge, session, file, rows });
}




export function captureReadOf(file: string): CaptureRead {
  const totalLines = readCaptureLines(file);
  const text = readCaptureText(file);
  return {
    text: text.text,
    totalLines,
    tailLimit: CAPTURE_TAIL_LINES,
    truncated: text.truncated || totalLines > CAPTURE_TAIL_LINES,
    round: readCaptureRound(file),
  };
}

export function keepCaptureOf(file: string): boolean {
  return keepCaptureFile(file);
}

export function captureLinesWithKeyOf(file: string, key: string): string {
  return readCaptureLinesWithKey(file, key);
}

export function hookCallOf(page: RecordPageRead, key: string): RecordCall | null {
  const want = key.trim();
  const bare = want.replace(/#\d+$/, '');
  for (const one of page.calls) {
    if (one.key !== '' && one.key === want) return one;
    if (`${one.method} ${one.url}` === bare) return one;
  }
  return null;
}

const DETAIL_WHERE_CAPTURE = '会话捕获（浏览器层，快照原文）';
const DETAIL_WHERE_HOOK = '页面钩子（这一段）';

const DETAIL_KEYS = [
  'key',
  'method',
  'url',
  'status',
  'ct',
  'at',
  'request',
  'response',
  'headers',
  'requestFullSize',
  'responseFullSize',
  'requestSizeExact',
  'responseSizeExact',
  'ambiguous',
  'source',
] as const;

function detailFactsOf(input: RecordDetailFacts & { readonly key: string }): Record<string, unknown> {
  const picked = Object.fromEntries(DETAIL_KEYS.map((one) => [one, input[one]]));
  return plainJson({ ok: true, found: true, ...picked, text: renderRecordDetail(input) });
}

type DetailRow = Omit<RecordDetailFacts, 'found' | 'where' | 'source' | 'ambiguous' | 'maxBytes' | 'note'> & {
  readonly key: string;
};

const ROW_KEYS = [
  'key',
  'method',
  'url',
  'status',
  'ct',
  'at',
  'request',
  'response',
  'headers',
  'requestFullSize',
  'responseFullSize',
  'requestSizeExact',
  'responseSizeExact',
] as const;

const rowOf = (one: Record<string, unknown>): DetailRow =>
  Object.fromEntries(ROW_KEYS.map((key) => [key, one[key]])) as DetailRow;

const detailOfRow = (
  row: DetailRow,
  where: string,
  source: string,
  maxBytes: number,
  ambiguous: number,
): Record<string, unknown> => detailFactsOf({ ...row, found: true, where, source, ambiguous, maxBytes, note: '' });

export function detailOfEntry(entry: CaptureEntry, maxBytes: number, ambiguous = 1): Record<string, unknown> {
  return detailOfRow(rowOf({ ...entry }), DETAIL_WHERE_CAPTURE, 'capture', maxBytes, ambiguous);
}

export function detailOfCall(call: RecordCall, maxBytes: number): Record<string, unknown> {
  const shape = {
    ...call,
    request: call.body,
    headers: '',
    requestFullSize: call.body.length,
    responseFullSize: call.response.length,
    requestSizeExact: false,
    responseSizeExact: false,
  };
  return detailOfRow(rowOf(shape), DETAIL_WHERE_HOOK, 'hook', maxBytes, 0);
}

function blanksOf(pages: readonly Record<string, unknown>[] | undefined, keep: string): readonly string[] {
  if (pages === undefined) return [];
  return pages
    .filter((one) => typeof one['url'] === 'string' && (one['url'] === '' || one['url'] === 'about:blank'))
    .map((one) => (typeof one['page'] === 'string' ? one['page'] : ''))
    .filter((one) => one !== '' && one !== keep);
}

async function sweepBlanksOf(wire: Wire | undefined, session: string): Promise<void> {
  const listed = await actBrowser(wire, session, { op: { kind: 'tabs' } });
  const pages = tabsOf(listed);
  if (pages === undefined) return;
  for (const one of blanksOf(pages, '')) {
    await actBrowser(wire, session, { op: { kind: 'close-tab', tab: one } });
  }
}

export async function closeLeftoverTabOf(session: RecordSession, wire: Wire | undefined, url: string): Promise<void> {
  const tab = session.tab();
  if (tab === undefined) return;
  try {
    await closeRecordTab(session, wire, BROWSER_RECORD_SESSION, url, tab);
  } catch {
    // 收不掉也当这一场结束：下一拍要开新窗，不能继续指着旧页。
  } finally {
    session.forget();
  }
}

export async function closeRecordTab(
  record: RecordSession,
  wire: Wire | undefined,
  session: string,
  url: string,
  tab?: string,
): Promise<boolean> {
  const listed = await actBrowser(wire, session, { op: { kind: 'tabs' } });
  const pages = tabsOf(listed);
  if (pages !== undefined && pages.length === 0) return true;
  const named = tab !== undefined && tab !== '' ? tab : '';
  const known = named !== '' && pages !== undefined && pages.some((one) => one['page'] === named) ? named : '';
  const exact = pages?.find((one) => typeof one['url'] === 'string' && one['url'] === url);
  const found = exact === undefined ? '' : typeof exact['page'] === 'string' ? exact['page'] : '';
  const page = known !== '' ? known : found;
  if (page === '') {
    const released = await actBrowser(wire, session, { op: { kind: 'close' } });
    return released.ok;
  }
  const done = await actBrowser(wire, session, { op: { kind: 'close-tab', tab: page } });
  if (!done.ok) {
    const released = await actBrowser(wire, session, { op: { kind: 'close' } });
    return released.ok;
  }
  for (const one of blanksOf(pages, page)) {
    await actBrowser(wire, session, { op: { kind: 'close-tab', tab: one } });
  }
  await sweepBlanksOf(wire, session);
  await actBrowser(wire, session, { op: { kind: 'close' } });
  record.forget();
  return true;
}

export interface RecordRelease {
  readonly record: RecordSession;
  readonly live: LiveCaptures;
  readonly session: string;
  readonly url: string;
  readonly captureFile: string;
  readonly wire?: Wire;
  readonly tab?: string;
}

export async function releaseRecord(input: RecordRelease): Promise<{ readonly tab: boolean; readonly capture: boolean }> {
  const capture = stopLiveCapture(input.live, input.captureFile);
  try {
    const tab = await closeRecordTab(input.record, input.wire, input.session, input.url, input.tab);
    return { tab, capture };
  } finally {
    input.record.forget();
  }
}

export async function releaseQuietly(input: RecordRelease): Promise<{ readonly tab: boolean; readonly capture: boolean }> {
  try {
    return await releaseRecord(input);
  } catch {
    return { tab: false, capture: false };
  }
}
