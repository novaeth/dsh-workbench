import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';

const LEGACY_OUTPUT_ADVICE = '请展开下面的输出定位原因，再重试安装。';

export interface FailureFacts {
  readonly command?: string;
  readonly exitCode?: number | null;
  readonly detail?: string;
}

export function failureFactsOf(entry: ActivityEntry): FailureFacts {
  const facts: { command?: string; exitCode?: number | null; detail?: string } = {};
  if (entry.failureCommand !== undefined) facts.command = entry.failureCommand;
  if (entry.failureExitCode !== undefined) facts.exitCode = entry.failureExitCode;
  if (entry.failureOutput !== undefined) facts.detail = entry.failureOutput;
  return facts;
}

export function activityMessageOf(entry: ActivityEntry): string {
  const message = entry.failure ?? entry.reason ?? '';
  return entry.failureOutput === undefined ? message.replace(LEGACY_OUTPUT_ADVICE, '').trim() : message;
}
