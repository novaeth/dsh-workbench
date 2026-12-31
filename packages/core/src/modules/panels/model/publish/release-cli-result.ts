import {
  releaseOutcomeOf,
  type ReleaseNeedsUser,
  type ReleaseOutcome,
  type ReleaseResumeState,
} from '@dsh-workbench/shared/contract/protocol/release-outcome';
import { jsonOf } from '../diy-browser/browser-result';

export interface ReleaseCliShellResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly signal?: string | null | undefined;
}

export type ReleaseCliNeeds = ReleaseNeedsUser;

export type ReleaseCliResume = ReleaseResumeState;

interface ReleaseCliBase {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ReleaseCliResult = ReleaseCliBase & ReleaseOutcome;

export function releaseCliResultOf(result: ReleaseCliShellResult): ReleaseCliResult {
  const base = { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  return { ...base, ...releaseOutcomeOf(result.exitCode, jsonOf(result.stdout)) };
}

export function releaseCliTailOf(result: ReleaseCliShellResult, lines: number): string {
  return `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-lines).join(' | ');
}
