import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { BROWSER_READ_SESSION } from './browser-read.js';
import {
  browserSessionOf,
  type BrowserCommandFailure,
  type BrowserCommandOutcome,
} from './browser-command.js';
import { asRecord, textOf } from './page-value.js';
import { blockerHintOf, blockerOfCode } from '../foundation/failure-facts.js';
import { opencliResultOf } from '../cli/opencli-wire.js';

export { urlOf } from './page-value.js';

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_SETTLE_MS = 2500;
const DEFAULT_LIMIT = 50;
const DEFAULT_TEXT_MAX = 200;

export interface BrowserFindEntry {
  readonly text: string;
  readonly tag: string;
  readonly nth: number;
}

export interface BrowserFindResult {
  readonly ok: boolean;
  readonly code: string;
  readonly at: number;
  readonly entries: readonly BrowserFindEntry[];
  readonly count: number;
  readonly message: string;
  readonly hint?: string;
  readonly detail?: string;
  readonly helpUrl?: string;
}

export interface BrowserFindOptions {
  readonly seam: Seam;
  readonly css: string;
  readonly url?: string;
  readonly command?: string;
  readonly session?: string;
  readonly limit?: number;
  readonly textMax?: number;
  readonly open?: boolean;
  readonly timeoutMs?: number;
  readonly settleMs?: number;
  readonly signal?: AbortSignal;
}

export function cellRowsOf(
  entries: readonly { readonly text?: string }[],
  minCells = 2,
): string[][] {
  const rows: string[][] = [];
  for (const entry of entries) {
    const text = typeof entry?.text === 'string' ? entry.text : '';
    const cells = text
      .split('\n')
      .map((one) => one.trim())
      .filter((one) => one !== '');
    if (cells.length >= minCells) rows.push(cells);
  }
  return rows;
}

export function cellRows(text: string): string[] {
  return text
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '');
}

export function entriesOf(value: unknown): BrowserFindEntry[] {
  const record = asRecord(value);
  const raw = record === undefined ? undefined : record['entries'];
  if (!Array.isArray(raw)) return [];
  const entries: BrowserFindEntry[] = [];
  for (const one of raw) {
    const item = asRecord(one);
    if (item === undefined) continue;
    const nth = typeof item['nth'] === 'number' ? item['nth'] : entries.length;
    entries.push({ text: textOf(item['text']), tag: textOf(item['tag']), nth });
  }
  return entries;
}

function errorRecordOf(stdout: string): Record<string, unknown> | undefined {
  const parsed = asRecord(opencliResultOf(stdout));
  if (parsed === undefined) return undefined;
  return asRecord(parsed['error']) ?? parsed;
}

export function reasonOf(stdout: string, stderr: string): string {
  const error = errorRecordOf(stdout);
  const message = error === undefined ? '' : textOf(error['message']);
  if (message !== '') return message;
  const source = stderr.trim() === '' ? stdout : stderr;
  const lines = source
    .split('\n')
    .map((one) => one.trim())
    .filter((one) => one !== '');
  return (lines[lines.length - 1] ?? '').slice(-200);
}

function hintOf(stdout: string): string | undefined {
  const error = errorRecordOf(stdout);
  const hint = error === undefined ? '' : textOf(error['hint']);
  return hint === '' ? undefined : hint;
}

function errorCodeOf(stdout: string): string {
  const error = errorRecordOf(stdout);
  return error === undefined ? '' : textOf(error['code']);
}

export function sameOrigin(left: string, right: string): boolean {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

function abortedNow(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function failureOf(
  at: number,
  code: string,
  message: string,
  extra: {
    readonly hint?: string | undefined;
    readonly detail?: string | undefined;
    readonly url?: string | undefined;
  } = {},
): BrowserFindResult {
  const detail = extra.detail ?? '';
  return {
    ok: false,
    code,
    at,
    entries: [],
    count: 0,
    message,
    ...(extra.hint === undefined ? {} : { hint: extra.hint }),
    ...(detail === '' ? {} : { detail }),
    ...(extra.url === undefined ? {} : { helpUrl: extra.url }),
  };
}

function openFailureOf(failure: BrowserCommandFailure, at: number): BrowserFindResult {
  return {
    ok: false,
    code: failure.code,
    at,
    entries: [],
    count: 0,
    message: failure.message,
    ...(failure.hint === undefined ? {} : { hint: failure.hint }),
    ...(failure.detail === undefined ? {} : { detail: failure.detail }),
    ...(failure.helpUrl === undefined ? {} : { helpUrl: failure.helpUrl }),
  };
}

function blockedFailureOf(
  failure: BrowserCommandFailure,
  at: number,
  url: string | undefined,
): BrowserFindResult | undefined {
  if (failure.code !== 'cli-exec-failed') return undefined;
  if (failure.exitCode === undefined || failure.exitCode === null || failure.exitCode === 0) return undefined;
  const code = errorCodeOf(failure.stdout ?? '');
  const blocker = blockerOfCode(code);
  if (blocker === undefined) return undefined;
  const message = textOf(errorRecordOf(failure.stdout ?? '')?.['message']) || `读不到（${code}）`;
  return failureOf(at, blocker, message, {
    hint: blockerHintOf(blocker),
    detail: failure.detail,
    url,
  });
}

function terminalFailureOf(
  failure: BrowserCommandFailure,
  at: number,
  url: string | undefined,
): BrowserFindResult | undefined {
  if (failure.code === 'aborted') return failureOf(at, 'aborted', failure.message);
  if (failure.code === 'permission-denied') {
    return failureOf(at, 'permission-denied', failure.message, {
      hint: failure.hint,
      detail: failure.detail,
      url,
    });
  }
  if (failure.code === 'browser-not-ready') {
    return failureOf(at, 'browser-not-ready', failure.message, {
      hint: failure.hint,
      detail: failure.detail,
      url,
    });
  }
  if (failure.code === 'cli-timeout') {
    return failureOf(at, 'cli-timeout', '这次没找到元素（等超时了）', {
      hint: failure.hint,
      detail: failure.detail,
      url,
    });
  }
  if (failure.code === 'cli-exec-failed') return blockedFailureOf(failure, at, url);
  return undefined;
}

function finalFailureOf(failure: BrowserCommandFailure, at: number, url: string | undefined): BrowserFindResult {
  const terminal = terminalFailureOf(failure, at, url);
  if (terminal !== undefined) return terminal;
  if (failure.code === 'cli-exec-failed' && failure.exitCode !== undefined && failure.exitCode !== null && failure.exitCode !== 0) {
    const reason = reasonOf(failure.stdout ?? '', failure.stderr ?? '');
    const hint = hintOf(failure.stdout ?? '') ?? failure.hint;
    return failureOf(at, 'cli-exec-failed', reason === '' ? '没找到元素（opencli 命令失败）' : `没找到元素：${reason}`, {
      ...(hint === undefined ? {} : { hint }),
      detail: reason,
      url,
    });
  }
  return failureOf(at, failure.code, failure.message, {
    hint: failure.hint,
    detail: failure.detail,
    url,
  });
}

export async function browserFind(options: BrowserFindOptions): Promise<BrowserFindResult> {
  const { seam, css, url, open = true, signal } = options;
  const command = options.command ?? 'opencli';
  const session = options.session ?? BROWSER_READ_SESSION;
  const limit = options.limit ?? DEFAULT_LIMIT;
  const textMax = options.textMax ?? DEFAULT_TEXT_MAX;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const at = now();
  if (abortedNow(signal)) return failureOf(at, 'aborted', '已停止');
  const browser = browserSessionOf({
    seam,
    command,
    session,
    ...(signal === undefined ? {} : { signal }),
  });
  const canMove = open && url !== undefined;

  const openAndSettle = async (target: string): Promise<BrowserFindResult | undefined> => {
    const opened = await browser.openPage(target, { timeoutMs });
    if (opened !== undefined) return openFailureOf(opened, at);
    await browser.settle(settleMs);
    if (abortedNow(signal)) return failureOf(at, 'aborted', '已停止');
    return undefined;
  };

  if (canMove) {
    const here = await browser.currentUrl();
    if (here !== '' && !sameOrigin(here, url)) {
      const failed = await openAndSettle(url);
      if (failed !== undefined) return failed;
    }
  }

  let outcome: BrowserCommandOutcome = await browser.find(css, { limit, textMax, timeoutMs });
  if (!outcome.ok) {
    const terminal = terminalFailureOf(outcome, at, url);
    if (terminal !== undefined) return terminal;
    if (canMove && outcome.exitCode !== 0) {
      const failed = await openAndSettle(url);
      if (failed !== undefined) return failed;
      outcome = await browser.find(css, { limit, textMax, timeoutMs });
      if (!outcome.ok) {
        const secondTerminal = terminalFailureOf(outcome, at, url);
        if (secondTerminal !== undefined) return secondTerminal;
      }
    }
  }

  if (outcome.ok) {
    const entries = entriesOf(outcome.value);
    return {
      ok: true,
      code: 'ok',
      at,
      entries,
      count: entries.length,
      message: entries.length === 0 ? '页面上没有匹配的元素' : `找到 ${String(entries.length)} 个元素`,
    };
  }
  return finalFailureOf(outcome, at, url);
}
