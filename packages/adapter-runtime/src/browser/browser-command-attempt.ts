import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { opencliFailureOf } from '../cli/opencli-failure.js';

export type BrowserCommandFailureCode =
  | 'aborted'
  | 'cli-timeout'
  | 'browser-not-ready'
  | 'auth-required'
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

function helpUrlOf(texts: BrowserCommandAttemptTexts): { readonly helpUrl?: string } {
  return texts.helpUrl === undefined ? {} : { helpUrl: texts.helpUrl };
}

export function retryableFailureOf(failure: BrowserCommandFailure): boolean {
  return failure.code === 'cli-exec-failed';
}

function failedOutcomeOf(
  attempt: Extract<ShellOutcome, { readonly kind: 'failed' }>,
  texts: BrowserCommandAttemptTexts,
): BrowserCommandFailure {
  const failure = opencliFailureOf({
    exitCode: attempt.exitCode,
    stdout: attempt.stdout,
    stderr: attempt.stderr,
    detail: attempt.detail,
  });
  const fields = {
    detail: failure.detail,
    stdout: attempt.stdout,
    stderr: attempt.stderr,
    exitCode: attempt.exitCode,
  };
  if (failure.kind === 'aborted') return abortedCommandFailure();
  if (failure.kind === 'browser-not-ready') {
    return failureOf({ code: 'browser-not-ready', message: failure.message, hint: failure.hint, ...fields });
  }
  if (failure.kind === 'blocked') {
    const denied = texts.permissionDenied;
    if (failure.source === 'stderr' && denied === undefined) {
      return failureOf({
        code: 'cli-exec-failed',
        message: texts.failed.message,
        hint: texts.failed.hint,
        ...helpUrlOf(texts),
        ...fields,
      });
    }
    const copy = failure.blocker === 'permission-denied' && denied !== undefined ? denied : { message: failure.message, hint: failure.hint };
    const url = failure.helpUrl ?? texts.helpUrl;
    return failureOf({
      code: failure.blocker,
      message: copy.message,
      ...(copy.hint === undefined ? {} : { hint: copy.hint }),
      ...(url === undefined ? {} : { helpUrl: url }),
      ...fields,
    });
  }
  return failureOf({
    code: 'cli-exec-failed',
    message: texts.failed.message,
    hint: texts.failed.hint,
    ...helpUrlOf(texts),
    ...fields,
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
