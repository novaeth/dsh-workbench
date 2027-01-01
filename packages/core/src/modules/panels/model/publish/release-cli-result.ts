import {
  releaseOutcomeOf,
  type ReleaseNeedsUser,
  type ReleaseOutcome,
  type ReleaseResumeState,
} from '@dsh-workbench/shared/contract/protocol/release-outcome';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';
import { jsonOf } from '../diy-browser/browser-result';
import type { RunEnd } from '../diy/diy-build';

export interface ReleaseCliShellResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly signal?: string | null | undefined;
}

export type ReleaseCliNeeds = ReleaseNeedsUser;

export type ReleaseCliResume = ReleaseResumeState;

type ReleaseCliBase = RunEnd;

export type ReleaseCliResult = ReleaseCliBase & ReleaseOutcome;

export function releaseCliResultOf(result: ReleaseCliShellResult): ReleaseCliResult {
  const base = { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  return { ...base, ...releaseOutcomeOf(result.exitCode, jsonOf(result.stdout)) };
}

export function releaseCliTailOf(result: ReleaseCliShellResult, lines: number): string {
  return outputTailOf(`${result.stderr}\n${result.stdout}`, { lines, joiner: ' | ', trim: 'text' });
}
