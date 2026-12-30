import { evalScriptArgOf } from '@dsh-workbench/shared/host-internal/platform';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import { type Seam } from '@dsh-workbench/shared/host-internal/seam';
import {
  BROWSER_READ_SESSION,
  BROWSER_RECORD_SESSION,
  BROWSER_SCREEN_SESSION,
} from '@dsh-workbench/shared/host-internal/data';
import type { SessionDialect } from '../cli/index.js';
import {
  BROWSER_COMMAND_RETRY_MS,
  browserSessionOf,
  type BrowserCommandFailure,
} from './browser-command.js';
import { asRecord, textOf } from './page-value.js';
import { blockerHintOf, blockerOfCode } from '../foundation/failure-facts.js';

export { evalScriptArgOf };
export { BROWSER_READ_SESSION, BROWSER_RECORD_SESSION, BROWSER_SCREEN_SESSION };

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_SETTLE_MS = 900;

export interface BrowserReadResult {
  readonly ok: boolean;
  readonly code: string;
  readonly at: number;
  readonly value?: unknown;
  readonly pageCode?: string;
  readonly message: string;
  readonly hint?: string;
  readonly detail?: string;
  readonly helpUrl?: string;
}

export interface BrowserReadOptions {
  readonly seam: Seam;
  readonly script: string;
  readonly url?: string;
  readonly loginUrl?: string;
  readonly command?: string;
  readonly session?: string;
  readonly open?: boolean;
  readonly timeoutMs?: number;
  readonly retryMs?: number;
  readonly retry?: boolean;
  readonly settleMs?: number;
  readonly signal?: AbortSignal;
  readonly platform?: NodeJS.Platform;
  readonly dialect?: SessionDialect;
}

function codeOf(page: unknown): string {
  const record = asRecord(page);
  return record === undefined ? '' : textOf(record['code']);
}

function messageOf(page: unknown): string {
  const record = asRecord(page);
  return record === undefined ? '' : textOf(record['message']);
}

function hintOf(page: unknown): string | undefined {
  const record = asRecord(page);
  const hint = record === undefined ? '' : textOf(record['hint']);
  return hint === '' ? undefined : hint;
}

function pageFailed(page: unknown): boolean {
  const record = asRecord(page);
  return record !== undefined && record['ok'] === false;
}

function abortedResultOf(at: number): BrowserReadResult {
  return { ok: false, code: 'aborted', pageCode: 'aborted', at, message: '已停止' };
}

function abortedNow(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function resultOfFailure(failure: BrowserCommandFailure, at: number): BrowserReadResult {
  return {
    ok: false,
    code: failure.code,
    at,
    ...(failure.pageCode === undefined ? {} : { pageCode: failure.pageCode }),
    message: failure.message,
    ...(failure.hint === undefined ? {} : { hint: failure.hint }),
    ...(failure.detail === undefined ? {} : { detail: failure.detail }),
    ...(failure.helpUrl === undefined ? {} : { helpUrl: failure.helpUrl }),
  };
}

export async function browserRead(options: BrowserReadOptions): Promise<BrowserReadResult> {
  const { seam, script, url, loginUrl, open = true, signal } = options;
  const command = options.command ?? 'opencli';
  const session = options.session ?? BROWSER_READ_SESSION;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryMs = options.retryMs ?? BROWSER_COMMAND_RETRY_MS;
  const retry = options.retry ?? true;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const platform = options.platform;
  const dialect = options.dialect;
  const at = now();
  if (abortedNow(signal)) return abortedResultOf(at);
  const browser = browserSessionOf({
    seam,
    command,
    session,
    ...(platform === undefined ? {} : { platform }),
    ...(dialect === undefined ? {} : { dialect }),
    ...(signal === undefined ? {} : { signal }),
  });
  const runEval = async (): Promise<{ ok: true; value: unknown } | { ok: false; result: BrowserReadResult }> => {
    const outcome = await browser.evalScript(script, { timeoutMs, retryMs, retry });
    if (outcome.ok) return { ok: true, value: outcome.value };
    return { ok: false, result: resultOfFailure(outcome, at) };
  };

  const first = await runEval();
  if (!first.ok) return first.result;
  let page = first.value;

  if (codeOf(page) === 'not-on-site') {
    if (!open || url === undefined) {
      return {
        ok: false,
        code: 'cli-exec-failed',
        at,
        message: '没停在那套系统上',
        hint: '先在那个浏览器里把它打开，再读一次',
        detail: JSON.stringify(page),
        ...(url === undefined ? {} : { helpUrl: url }),
      };
    }
    const opened = await browser.openPage(url, { timeoutMs });
    if (opened !== undefined) return resultOfFailure(opened, at);
    await browser.settle(settleMs);
    if (abortedNow(signal)) return abortedResultOf(at);
    const second = await runEval();
    if (!second.ok) return second.result;
    page = second.value;
    if (codeOf(page) === 'not-on-site') {
      return {
        ok: false,
        code: 'cli-exec-failed',
        at,
        message: '打开了页面、又读了一遍，仍然不在那套系统上',
        hint: '确认这个地址就是那套系统（或者它跳到了别的域）',
        detail: JSON.stringify(page),
        helpUrl: url,
      };
    }
  }

  if (!pageFailed(page)) return { ok: true, code: 'ok', at, value: page, message: '读到了' };

  const pageCode = codeOf(page) || 'read-failed';
  const message = messageOf(page) || `读不到（${pageCode}）`;
  const blocker = blockerOfCode(pageCode);
  if (blocker === 'auth-required') {
    return {
      ok: false,
      code: blocker,
      at,
      pageCode,
      message,
      hint: blockerHintOf(blocker),
      detail: JSON.stringify(page),
      ...(loginUrl === undefined && url === undefined ? {} : { helpUrl: loginUrl ?? url }),
    };
  }
  if (blocker === 'permission-denied') {
    return {
      ok: false,
      code: blocker,
      at,
      pageCode,
      message,
      hint: blockerHintOf(blocker),
      detail: JSON.stringify(page),
    };
  }
  return {
    ok: false,
    code: pageCode,
    at,
    pageCode,
    message,
    detail: JSON.stringify(page),
    ...(hintOf(page) === undefined ? {} : { hint: hintOf(page) }),
  };
}
