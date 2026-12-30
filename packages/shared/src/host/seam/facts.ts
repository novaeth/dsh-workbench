import { now } from '../runtime/time.js';
import { quotedArgvLine } from '../platform/ops/shell-render.js';
import type { ShellResult } from '../shell/shell.js';
import type { SeamTarget } from './exec.js';
import type {
  SeamDenial,
  SeamFact,
  SeamModeReason,
  SeamPolicy,
  SeamSource,
  WriteIntent,
} from './intent.js';

export interface RunFactInput {
  readonly request: { readonly source?: SeamSource | undefined; readonly unit?: string | undefined };
  readonly intent: WriteIntent;
  readonly policy: SeamPolicy;
  readonly reason?: SeamModeReason | undefined;
  readonly line: string;
  readonly result: ShellResult;
  readonly denial?: SeamDenial | undefined;
}

export function runFactOf(input: RunFactInput): SeamFact {
  return {
    at: now(),
    verb: 'run',
    command: input.line,
    intent: input.intent.kind,
    ...(input.request.source === undefined ? {} : { source: input.request.source }),
    ...(input.request.unit === undefined ? {} : { unit: input.request.unit }),
    mode: input.policy.mode,
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    workspaceRoot: input.policy.workspaceRoot,
    exitCode: input.result.exitCode,
    timedOut: input.result.timedOut,
    stalled: input.result.stalled,
    ...(input.denial === undefined ? {} : { denial: input.denial }),
  };
}

export function hostFactOf(verb: 'spawn' | 'open', target: SeamTarget, at: number): SeamFact {
  return {
    at,
    verb,
    command: 'argv' in target ? quotedArgvLine(target.argv) : target.line,
    intent: 'host',
    mode: 'host',
    workspaceRoot: '',
    exitCode: null,
    timedOut: false,
    stalled: false,
  };
}
