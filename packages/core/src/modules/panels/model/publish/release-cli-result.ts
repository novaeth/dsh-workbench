import { recordOf } from '@dsh-workbench/shared/host-internal/base';
import { text as asText } from '@dsh-workbench/shared/host-internal/base';
import { jsonOf } from '../diy-browser/diy-browser';

export interface ReleaseCliShellResult {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly signal?: string | null | undefined;
}

export interface ReleaseCliNeeds {
  readonly step: string;
  readonly text: string;
  readonly command: string;
}

export interface ReleaseCliResume {
  readonly phase: string;
}

interface ReleaseCliBase {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ReleaseCliResult =
  | (ReleaseCliBase & { readonly kind: 'done'; readonly payload?: Record<string, unknown> })
  | (ReleaseCliBase & {
      readonly kind: 'needs-user';
      readonly payload: Record<string, unknown>;
      readonly needs: ReleaseCliNeeds;
    })
  | (ReleaseCliBase & {
      readonly kind: 'resumable';
      readonly payload: Record<string, unknown>;
      readonly resume: ReleaseCliResume;
    })
  | (ReleaseCliBase & { readonly kind: 'failed'; readonly payload?: Record<string, unknown> });

function needsOf(payload: Record<string, unknown>): ReleaseCliNeeds {
  const needs = recordOf(payload['needsUser']);
  return {
    step: asText(needs['step']),
    text: asText(needs['text']),
    command: asText(needs['command']),
  };
}

function resumeOf(payload: Record<string, unknown>): ReleaseCliResume {
  return { phase: asText(recordOf(payload['resume'])['phase']) };
}

export function releaseCliResultOf(result: ReleaseCliShellResult): ReleaseCliResult {
  const base = { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr };
  const payload = jsonOf(result.stdout);
  if (result.exitCode === 3 && payload !== undefined) {
    return { ...base, kind: 'needs-user', payload, needs: needsOf(payload) };
  }
  if (result.exitCode === 4 && payload !== undefined) {
    return { ...base, kind: 'resumable', payload, resume: resumeOf(payload) };
  }
  if (result.exitCode === 0) {
    return { ...base, kind: 'done', ...(payload === undefined ? {} : { payload }) };
  }
  return { ...base, kind: 'failed', ...(payload === undefined ? {} : { payload }) };
}

export function releaseCliTailOf(result: ReleaseCliShellResult, lines: number): string {
  return `${result.stderr}\n${result.stdout}`.trim().split('\n').slice(-lines).join(' | ');
}
