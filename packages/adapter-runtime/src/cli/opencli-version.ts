import { checkVersionRange } from '@dsh-workbench/shared/host-internal';

export type OpencliVersionVerdictKind = 'pin' | 'in-range' | 'out-of-range' | 'unknown';

export function opencliVersionOf(text: string): string | undefined {
  return /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text)?.[1];
}

export function opencliVersionVerdictOf(input: {
  readonly version?: string | undefined;
  readonly pin: string;
  readonly range: string;
}): OpencliVersionVerdictKind {
  if (input.version === undefined) return 'unknown';
  if (input.version === input.pin) return 'pin';
  return checkVersionRange(input.range, input.version) === 'unsatisfied' ? 'out-of-range' : 'in-range';
}
