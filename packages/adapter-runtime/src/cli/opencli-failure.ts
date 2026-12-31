import { tailLines } from '@dsh-workbench/shared/host-internal/platform';
import { isPermissionPageCode } from '@dsh-workbench/shared/host-internal/data';
import { helpUrlOf, parseCliErrorEnvelope } from '@dsh-workbench/shared/host-internal/runtime';
import { blockerHintOf, blockerOfCode, type FailureBlocker } from '../foundation/failure-facts.js';
import { OPENCLI_EXIT_SERVICE_UNAVAIL } from './opencli-window.js';
import { opencliErrorOf } from './opencli-wire.js';

export type OpencliFailureKind =
  | 'aborted'
  | 'timeout'
  | 'browser-not-ready'
  | 'blocked'
  | 'command-failed'
  | 'unclassified';

export type OpencliFailure =
  | { readonly kind: 'aborted'; readonly detail: string }
  | { readonly kind: 'timeout'; readonly detail: string }
  | { readonly kind: 'browser-not-ready'; readonly message: string; readonly hint: string; readonly detail: string }
  | {
      readonly kind: 'blocked';
      readonly blocker: FailureBlocker;
      readonly source: 'envelope' | 'stderr';
      readonly code: string;
      readonly message: string;
      readonly hint?: string;
      readonly helpUrl?: string;
      readonly detail: string;
    }
  | {
      readonly kind: 'command-failed';
      readonly code: string;
      readonly message: string;
      readonly hint?: string;
      readonly detail: string;
    }
  | {
      readonly kind: 'unclassified';
      readonly exitCode: number | null;
      readonly hint: string;
      readonly detail: string;
    };

export interface OpencliFailureInput {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly detail?: string | undefined;
  readonly timedOut?: boolean | undefined;
  readonly aborted?: boolean | undefined;
}

const BROWSER_NOT_READY = {
  message: '浏览器还没连上',
  hint: '确认浏览器已打开、扩展已启用，然后重试',
} as const;

const UNCLASSIFIED_HINT =
  '通常是插件里没有这条命令（版本旧就会缺），也可能是命令自己失败了：先确认命令存在，再更新插件重试。';

const STDERR_PERMISSION_MESSAGE = '没有权限执行这条命令';

function envelopeOf(stdout: string, stderr: string) {
  return (
    opencliErrorOf(stderr) ??
    opencliErrorOf(stdout) ??
    parseCliErrorEnvelope(stderr) ??
    parseCliErrorEnvelope(stdout)
  );
}

type Envelope = NonNullable<ReturnType<typeof envelopeOf>>;

function detailOf(input: OpencliFailureInput, envelope: Envelope | undefined): string {
  const fallback = input.detail ?? tailLines(input.stderr || input.stdout, 6);
  if (envelope !== undefined && 'detail' in envelope && typeof envelope.detail === 'string' && envelope.detail !== '') {
    return envelope.detail;
  }
  return fallback;
}

export function opencliFailureOf(input: OpencliFailureInput): OpencliFailure {
  const { exitCode, stdout, stderr } = input;
  if (input.aborted === true) return { kind: 'aborted', detail: '' };
  if (input.timedOut === true) return { kind: 'timeout', detail: input.detail ?? '' };
  const envelope = envelopeOf(stdout, stderr);
  const detail = detailOf(input, envelope);
  if (exitCode === OPENCLI_EXIT_SERVICE_UNAVAIL) {
    return { kind: 'browser-not-ready', ...BROWSER_NOT_READY, detail };
  }
  if (envelope !== undefined) {
    const url = helpUrlOf(envelope);
    const blocked = blockerOfCode(envelope.code);
    if (blocked !== undefined) {
      return {
        kind: 'blocked',
        blocker: blocked,
        source: 'envelope',
        code: envelope.code,
        message: envelope.message,
        ...(envelope.help === undefined ? {} : { hint: envelope.help }),
        ...(url === undefined ? {} : { helpUrl: url }),
        detail,
      };
    }
    return {
      kind: 'command-failed',
      code: envelope.code,
      message: envelope.message,
      ...(envelope.help === undefined ? {} : { hint: envelope.help }),
      detail,
    };
  }
  if (isPermissionPageCode(stderr)) {
    return {
      kind: 'blocked',
      blocker: 'permission-denied',
      source: 'stderr',
      code: 'permission-denied',
      message: STDERR_PERMISSION_MESSAGE,
      hint: blockerHintOf('permission-denied'),
      detail,
    };
  }
  return { kind: 'unclassified', exitCode, hint: UNCLASSIFIED_HINT, detail };
}
