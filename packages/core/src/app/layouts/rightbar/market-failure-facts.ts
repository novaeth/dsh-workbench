import type { ActivityEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { SELF_UPDATE_FAILURES, SELF_UPDATE_REASONS } from '@dsh-workbench/shared/contract/protocol/bundle-install';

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

const SELF_UPDATE_TOKENS: ReadonlySet<string> = new Set<string>([
  ...SELF_UPDATE_REASONS,
  ...SELF_UPDATE_FAILURES,
  'workbench restored',
  'workbench update failed',
]);

export function workbenchFailureDetailOf(
  entry: ActivityEntry,
  tail: string | undefined,
): string | undefined {
  const message = activityMessageOf(entry);
  const parts = [
    SELF_UPDATE_TOKENS.has(message) ? '' : message,
    entry.failureOutput ?? '',
    tail ?? '',
  ].filter((one) => one.trim() !== '');
  return parts.length === 0 ? undefined : [...new Set(parts)].join('\n');
}
