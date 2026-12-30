import { messageOf } from '@dsh-workbench/shared/host-internal/base';
import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { OPENCLI_EXIT_SERVICE_UNAVAIL } from '../cli/index.js';
import { isPermissionPageCode } from './page-value.js';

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

export type ShellOutcome =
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

export interface BrowserCommandAttemptText {
  readonly message: string;
  readonly hint: string;
}

export interface BrowserCommandAttemptTexts {
  readonly start: BrowserCommandAttemptText;
  readonly timeout: BrowserCommandAttemptText;
  readonly failed: BrowserCommandAttemptText;
  readonly badOutput: BrowserCommandAttemptText;
  readonly permissionDenied?: BrowserCommandAttemptText | undefined;
  readonly helpUrl?: string | undefined;
}

export interface BrowserCommandAttemptInput {
  readonly run: () => Promise<ShellOutcome>;
  readonly parse?: ((stdout: string) => unknown) | undefined;
  readonly texts: BrowserCommandAttemptTexts;
}

type FailureFields = Omit<BrowserCommandFailure, 'ok'>;

function failureOf(fields: FailureFields): BrowserCommandFailure {
  const defined = Object.entries({ ok: false, ...fields }).filter(([, value]) => value !== undefined);
  return Object.fromEntries(defined) as unknown as BrowserCommandFailure;
}

export function abortedCommandFailure(): BrowserCommandFailure {
  return failureOf({ code: 'aborted', pageCode: 'aborted', message: '已停止' });
}

function errorText(error: unknown): string {
  return messageOf(error);
}

function forbiddenOf(stderr: string): boolean {
  return isPermissionPageCode(stderr);
}

function helpUrlOf(texts: BrowserCommandAttemptTexts): { readonly helpUrl?: string } {
  return texts.helpUrl === undefined ? {} : { helpUrl: texts.helpUrl };
}

function failedOutcomeOf(
  attempt: Extract<ShellOutcome, { readonly kind: 'failed' }>,
  texts: BrowserCommandAttemptTexts,
): BrowserCommandFailure {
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
  const denied = texts.permissionDenied;
  if (denied !== undefined && forbiddenOf(attempt.stderr)) {
    return failureOf({
      code: 'permission-denied',
      message: denied.message,
      hint: denied.hint,
      ...helpUrlOf(texts),
      detail: attempt.detail,
      stdout: attempt.stdout,
      stderr: attempt.stderr,
      exitCode: attempt.exitCode,
    });
  }
  return failureOf({
    code: 'cli-exec-failed',
    message: texts.failed.message,
    hint: texts.failed.hint,
    ...helpUrlOf(texts),
    detail: attempt.detail,
    stdout: attempt.stdout,
    stderr: attempt.stderr,
    exitCode: attempt.exitCode,
  });
}

export async function commandAttemptOf(input: BrowserCommandAttemptInput): Promise<BrowserCommandOutcome> {
  const { run, parse, texts } = input;
  let attempt: ShellOutcome;
  try {
    attempt = await run();
  } catch (error) {
    return failureOf({
      code: 'cli-exec-failed',
      message: texts.start.message,
      hint: texts.start.hint,
      ...helpUrlOf(texts),
      detail: errorText(error),
      exitCode: null,
    });
  }
  if (attempt.kind === 'aborted') return abortedCommandFailure();
  if (attempt.kind === 'timeout') {
    return failureOf({
      code: 'cli-timeout',
      message: texts.timeout.message,
      hint: texts.timeout.hint,
      ...helpUrlOf(texts),
      detail: attempt.detail,
      stdout: attempt.stdout,
      stderr: attempt.stderr,
    });
  }
  if (attempt.kind === 'failed') return failedOutcomeOf(attempt, texts);
  if (parse === undefined) return { ok: true, value: undefined };
  const value = parse(attempt.stdout);
  if (value === undefined) {
    return failureOf({
      code: 'cli-exec-failed',
      message: texts.badOutput.message,
      hint: texts.badOutput.hint,
      detail: tailLines(attempt.stdout, 4),
      stdout: attempt.stdout,
      stderr: attempt.stderr,
      exitCode: 0,
    });
  }
  return { ok: true, value };
}
