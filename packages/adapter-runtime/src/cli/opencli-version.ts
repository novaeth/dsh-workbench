import { checkVersionRange } from '@dsh-workbench/shared/host-internal/runtime';

export type OpencliVersionVerdictKind = 'pin' | 'in-range' | 'out-of-range' | 'unknown';

export interface OpencliVersionInput {
  readonly version?: string | undefined;
  readonly pin: string;
  readonly range: string;
}

export function opencliVersionOf(text: string): string | undefined {
  return /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text)?.[1];
}

export function opencliVersionVerdictOf(input: OpencliVersionInput): OpencliVersionVerdictKind {
  if (input.version === undefined) return 'unknown';
  if (input.version === input.pin) return 'pin';
  return checkVersionRange(input.range, input.version) === 'unsatisfied' ? 'out-of-range' : 'in-range';
}

export function opencliUsableVerdictOf(input: OpencliVersionInput): OpencliVersionVerdictKind {
  const verdict = opencliVersionVerdictOf(input);
  if (verdict !== 'pin' || input.version === undefined) return verdict;
  return checkVersionRange(input.range, input.version) === 'unsatisfied' ? 'out-of-range' : verdict;
}

export function opencliUsableOf(input: OpencliVersionInput): boolean {
  return opencliUsableVerdictOf(input) === 'pin';
}
