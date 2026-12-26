import { evalScriptArgOf, noWrite, tailLines, type Seam } from '@dsh-workbench/shared/host';
import {
  backgroundLine,
  opencliRuntimeOf,
  sessionDialectOf,
  OPENCLI_CONNECT_ENV,
  OPENCLI_EXIT_SERVICE_UNAVAIL,
  OPENCLI_WINDOW_ENV,
  type SessionDialect,
} from '../cli/index.js';
import { opencliResultOf } from '../cli/opencli-wire.js';
import { PERMISSION_CODES, urlOf } from './page-value.js';

export const BROWSER_COMMAND_RETRY_MS = 1200;
const URL_TIMEOUT_MS = 8000;

export type BrowserCommandFailureCode =
  | 'aborted'
  | 'cli-timeout'
  | 'browser-not-ready'
  | 'permission-denied'
  | 'cli-exec-failed';

export interface BrowserCommandFailure {
  readonly ok: false;
  readonly code: BrowserCommandFailureCode;
  readonly message: string;
  readonly hint?: string;
  readonly detail?: string;
  readonly pageCode?: string;
  readonly helpUrl?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
}

export interface BrowserCommandValue {
  readonly ok: true;
  readonly value: unknown;
}

export type BrowserCommandOutcome = BrowserCommandValue | BrowserCommandFailure;

export interface BrowserSessionOptions {
  readonly seam: Seam;
  readonly command: string;
  readonly session: string;
  readonly platform?: NodeJS.Platform;
  readonly dialect?: SessionDialect;
  readonly signal?: AbortSignal;
}

export interface BrowserEvalOptions {
  readonly timeoutMs: number;
  readonly retryMs?: number;
  readonly retry?: boolean;
}

export interface BrowserFindQueryOptions {
  readonly limit: number;
  readonly textMax: number;
  readonly timeoutMs: number;
}

export interface BrowserOpenOptions {
  readonly timeoutMs: number;
}

export interface BrowserSession {
  evalScript(script: string, options: BrowserEvalOptions): Promise<BrowserCommandOutcome>;
  find(css: string, options: BrowserFindQueryOptions): Promise<BrowserCommandOutcome>;
  openPage(url: string, options: BrowserOpenOptions): Promise<BrowserCommandFailure | undefined>;
  currentUrl(): Promise<string>;
  settle(ms: number): Promise<void>;
}

type ShellOutcome =
  | { readonly kind: 'ok'; readonly stdout: string; readonly stderr: string }
  | { readonly kind: 'aborted'; readonly stdout: string; readonly stderr: string }
  | { readonly kind: 'timeout'; readonly detail: string; readonly stdout: string; readonly stderr: string }
  | {
      readonly kind: 'failed';
      readonly detail: string;
      readonly stdout: string;
      readonly stderr: string;
      readonly exitCode: number | null;
    };

interface FailureFields {
  readonly code: BrowserCommandFailureCode;
  readonly message: string;
  readonly hint?: string;
  readonly detail?: string;
  readonly pageCode?: string;
  readonly helpUrl?: string;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
}

function failureOf(fields: FailureFields): BrowserCommandFailure {
  return {
    ok: false,
    code: fields.code,
    message: fields.message,
    ...(fields.hint === undefined ? {} : { hint: fields.hint }),
    ...(fields.detail === undefined ? {} : { detail: fields.detail }),
    ...(fields.pageCode === undefined ? {} : { pageCode: fields.pageCode }),
    ...(fields.helpUrl === undefined ? {} : { helpUrl: fields.helpUrl }),
    ...(fields.stdout === undefined ? {} : { stdout: fields.stdout }),
    ...(fields.stderr === undefined ? {} : { stderr: fields.stderr }),
    ...(fields.exitCode === undefined ? {} : { exitCode: fields.exitCode }),
  };
}

function abortedFailure(): BrowserCommandFailure {
  return failureOf({ code: 'aborted', pageCode: 'aborted', message: '已停止' });
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      resolve();
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function forbiddenOf(stderr: string): boolean {
  const normalized = stderr.trim().toUpperCase().replace(/-/g, '_');
  return [...PERMISSION_CODES].some((one) => normalized.includes(one));
}

export function browserSessionOf(options: BrowserSessionOptions): BrowserSession {
  const { seam, command, session, platform, signal } = options;
  const dialect = options.dialect ?? sessionDialectOf(opencliRuntimeOf().report.cli);

  async function run(argv: readonly string[], timeoutMs: number): Promise<ShellOutcome> {
    if (signal?.aborted === true) return { kind: 'aborted', stdout: '', stderr: '' };
    const result = await seam.run({
      command: backgroundLine(command, argv, {
        ...(platform === undefined ? {} : { platform }),
        dialect,
      }),
      intent: noWrite(),
      retry: 'safe',
      timeoutMs,
      env: { ...OPENCLI_WINDOW_ENV, ...OPENCLI_CONNECT_ENV },
      ...(signal === undefined ? {} : { signal }),
    });
    if (result.aborted) return { kind: 'aborted', stdout: result.stdout, stderr: result.stderr };
    if (result.timedOut) {
      return {
        kind: 'timeout',
        detail: `没在 ${Math.round(timeoutMs / 1000)} 秒内返回`,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }
    if (result.exitCode !== 0) {
      return {
        kind: 'failed',
        detail: tailLines(result.stderr || result.stdout, 4),
        stdout: result.stdout,
        stderr: result.stderr,
        exitCode: result.exitCode,
      };
    }
    return { kind: 'ok', stdout: result.stdout, stderr: result.stderr };
  }

  function failedFailure(attempt: Extract<ShellOutcome, { kind: 'failed' }>): BrowserCommandFailure {
    if (attempt.exitCode === OPENCLI_EXIT_SERVICE_UNAVAIL) {
      return failureOf({
        code: 'browser-not-ready',
        message: '浏览器还没连上',
        hint: '确认浏览器已打开、扩展已启用，然后重试',
        detail: attempt.detail,
        stdout: attempt.stdout,
        stderr: attempt.stderr,
        exitCode: attempt.exitCode,
      });
    }
    const forbidden = forbiddenOf(attempt.stderr);
    return failureOf({
      code: forbidden ? 'permission-denied' : 'cli-exec-failed',
      message: forbidden ? '没有权限在这台机器上读' : '读不了（命令失败）',
      hint: forbidden ? '换一个有权限的账号，或让用户开权限' : '把下面这段原始输出看一眼再重试',
      detail: attempt.detail,
      stdout: attempt.stdout,
      stderr: attempt.stderr,
      exitCode: attempt.exitCode,
    });
  }

  async function retryable(
    work: () => Promise<BrowserCommandOutcome>,
    retryMs: number,
    retry: boolean,
  ): Promise<BrowserCommandOutcome> {
    const first = await work();
    if (first.ok || first.code === 'aborted' || first.code !== 'cli-exec-failed' || !retry) return first;
    await sleep(retryMs, signal);
    if (signal?.aborted === true) return abortedFailure();
    return work();
  }

  async function evalOnce(script: string, timeoutMs: number): Promise<BrowserCommandOutcome> {
    let attempt: ShellOutcome;
    try {
      attempt = await run(
        ['browser', session, 'eval', evalScriptArgOf(script, platform), '--window', 'background'],
        timeoutMs,
      );
    } catch (error) {
      return failureOf({
        code: 'cli-exec-failed',
        message: '无法读取：后台服务未启动',
        hint: '确认后台服务能运行，再重试',
        detail: errorText(error),
        exitCode: null,
      });
    }
    if (attempt.kind === 'aborted') return abortedFailure();
    if (attempt.kind === 'timeout') {
      return failureOf({
        code: 'cli-timeout',
        message: '这次没读到（等超时了）',
        hint: '稍后重试',
        detail: attempt.detail,
        stdout: attempt.stdout,
        stderr: attempt.stderr,
      });
    }
    if (attempt.kind === 'failed') return failedFailure(attempt);
    const value = opencliResultOf(attempt.stdout);
    if (value === undefined) {
      return failureOf({
        code: 'cli-exec-failed',
        message: '读到的格式不对',
        hint: '让 agent 检查一下这条读',
        detail: tailLines(attempt.stdout, 4),
        stdout: attempt.stdout,
        stderr: attempt.stderr,
        exitCode: 0,
      });
    }
    return { ok: true, value };
  }

  async function findOnce(css: string, query: BrowserFindQueryOptions): Promise<BrowserCommandOutcome> {
    let attempt: ShellOutcome;
    try {
      attempt = await run(
        [
          'browser',
          session,
          'find',
          '--css',
          css,
          '--limit',
          String(query.limit),
          '--text-max',
          String(query.textMax),
          '--window',
          'background',
        ],
        query.timeoutMs,
      );
    } catch (error) {
      return failureOf({
        code: 'cli-exec-failed',
        message: '无法读取：后台服务未启动',
        hint: '确认后台服务能运行，再重试',
        detail: errorText(error),
        exitCode: null,
      });
    }
    if (attempt.kind === 'aborted') return abortedFailure();
    if (attempt.kind === 'timeout') {
      return failureOf({
        code: 'cli-timeout',
        message: '这次没读到（等超时了）',
        hint: '稍后重试',
        detail: attempt.detail,
        stdout: attempt.stdout,
        stderr: attempt.stderr,
      });
    }
    if (attempt.kind === 'failed') return failedFailure(attempt);
    const value = opencliResultOf(attempt.stdout);
    if (value === undefined) {
      return failureOf({
        code: 'cli-exec-failed',
        message: '读到的格式不对',
        hint: '让 agent 检查一下这条读',
        detail: tailLines(attempt.stdout, 4),
        stdout: attempt.stdout,
        stderr: attempt.stderr,
        exitCode: 0,
      });
    }
    return { ok: true, value };
  }

  async function openPage(url: string, openOptions: BrowserOpenOptions): Promise<BrowserCommandFailure | undefined> {
    let attempt: ShellOutcome;
    try {
      attempt = await run(['browser', session, 'open', url, '--window', 'background'], openOptions.timeoutMs);
    } catch (error) {
      return failureOf({
        code: 'cli-exec-failed',
        message: '打不开那个页面',
        hint: '确认后台服务能运行，再重试',
        detail: errorText(error),
        helpUrl: url,
        exitCode: null,
      });
    }
    if (attempt.kind === 'ok') return undefined;
    if (attempt.kind === 'aborted') return abortedFailure();
    if (attempt.kind === 'timeout') {
      return failureOf({
        code: 'cli-timeout',
        message: '打不开那个页面',
        hint: '在浏览器里手动打开一次，然后重试',
        detail: attempt.detail,
        helpUrl: url,
        stdout: attempt.stdout,
        stderr: attempt.stderr,
      });
    }
    if (attempt.exitCode === OPENCLI_EXIT_SERVICE_UNAVAIL) {
      return failureOf({
        code: 'browser-not-ready',
        message: '浏览器还没连上',
        hint: '确认浏览器已打开、扩展已启用，然后重试',
        detail: attempt.detail,
        stdout: attempt.stdout,
        stderr: attempt.stderr,
        exitCode: attempt.exitCode,
      });
    }
    return failureOf({
      code: 'cli-exec-failed',
      message: '打不开那个页面',
      hint: '在浏览器里手动打开一次，然后重试',
      detail: attempt.detail,
      helpUrl: url,
      stdout: attempt.stdout,
      stderr: attempt.stderr,
      exitCode: attempt.exitCode,
    });
  }

  async function currentUrl(): Promise<string> {
    try {
      const attempt = await run(['browser', session, 'get', 'url', '--window', 'background'], URL_TIMEOUT_MS);
      if (attempt.kind !== 'ok') return '';
      return urlOf(attempt.stdout);
    } catch {
      return '';
    }
  }

  return {
    evalScript(script, evalOptions) {
      return retryable(
        () => evalOnce(script, evalOptions.timeoutMs),
        evalOptions.retryMs ?? BROWSER_COMMAND_RETRY_MS,
        evalOptions.retry ?? true,
      );
    },
    find(css, query) {
      return retryable(() => findOnce(css, query), BROWSER_COMMAND_RETRY_MS, true);
    },
    openPage,
    currentUrl,
    async settle(ms) {
      await sleep(ms, signal);
    },
  };
}