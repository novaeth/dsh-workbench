import { evalScriptArgOf, noWrite, tailLines, type Seam } from '@dsh-workbench/shared/host';
import {
  backgroundLine,
  opencliRuntimeOf,
  sessionDialectOf,
  OPENCLI_CONNECT_ENV,
  OPENCLI_WINDOW_ENV,
  type SessionDialect,
} from '../cli/index.js';
import { opencliResultOf } from '../cli/opencli-wire.js';
import {
  abortedCommandFailure,
  commandAttemptOf,
  type BrowserCommandAttemptTexts,
  type BrowserCommandFailure,
  type BrowserCommandOutcome,
  type ShellOutcome,
} from './browser-command-attempt.js';
import { urlOf } from './page-value.js';

export type {
  BrowserCommandFailure,
  BrowserCommandFailureCode,
  BrowserCommandOutcome,
  BrowserCommandValue,
} from './browser-command-attempt.js';

export const BROWSER_COMMAND_RETRY_MS = 1200;
const URL_TIMEOUT_MS = 8000;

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

const READ_ATTEMPT_TEXTS: BrowserCommandAttemptTexts = {
  start: { message: '无法读取：后台服务未启动', hint: '确认后台服务能运行，再重试' },
  timeout: { message: '这次没读到（等超时了）', hint: '稍后重试' },
  failed: { message: '读不了（命令失败）', hint: '把下面这段原始输出看一眼再重试' },
  permissionDenied: { message: '没有权限在这台机器上读', hint: '换一个有权限的账号，或让用户开权限' },
  badOutput: { message: '读到的格式不对', hint: '让 agent 检查一下这条读' },
};

const OPEN_FAILURE_TEXT = { message: '打不开那个页面', hint: '在浏览器里手动打开一次，然后重试' };

const OPEN_ATTEMPT_TEXTS: BrowserCommandAttemptTexts = {
  start: { message: '打不开那个页面', hint: '确认后台服务能运行，再重试' },
  timeout: OPEN_FAILURE_TEXT,
  failed: OPEN_FAILURE_TEXT,
  badOutput: OPEN_FAILURE_TEXT,
};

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

  async function retryable(
    work: () => Promise<BrowserCommandOutcome>,
    retryMs: number,
    retry: boolean,
  ): Promise<BrowserCommandOutcome> {
    const first = await work();
    if (first.ok || first.code === 'aborted' || first.code !== 'cli-exec-failed' || !retry) return first;
    await sleep(retryMs, signal);
    if (signal?.aborted === true) return abortedCommandFailure();
    return work();
  }

  async function evalOnce(script: string, timeoutMs: number): Promise<BrowserCommandOutcome> {
    return commandAttemptOf({
      run: () =>
        run(
          ['browser', session, 'eval', evalScriptArgOf(script, platform), '--window', 'background'],
          timeoutMs,
        ),
      parse: opencliResultOf,
      texts: READ_ATTEMPT_TEXTS,
    });
  }

  async function findOnce(css: string, query: BrowserFindQueryOptions): Promise<BrowserCommandOutcome> {
    return commandAttemptOf({
      run: () =>
        run(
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
        ),
      parse: opencliResultOf,
      texts: READ_ATTEMPT_TEXTS,
    });
  }

  async function openPage(url: string, openOptions: BrowserOpenOptions): Promise<BrowserCommandFailure | undefined> {
    const outcome = await commandAttemptOf({
      run: () => run(['browser', session, 'open', url, '--window', 'background'], openOptions.timeoutMs),
      texts: { ...OPEN_ATTEMPT_TEXTS, helpUrl: url },
    });
    return outcome.ok ? undefined : outcome;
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
