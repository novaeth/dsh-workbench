import type { ActivityEntry, ReadEntry } from '@dsh-workbench/shared/contract/protocol/market-activity';

export function awaitingVerificationOf(
  reads: readonly ReadEntry[],
  entry: ActivityEntry,
  targets: readonly (string | undefined)[],
): boolean {
  if (entry.status !== 'succeeded') return false;
  const wanted = targets.filter((one): one is string => one !== undefined);
  return reads.some(
    (read) =>
      read.purpose === 'verification' &&
      read.status === 'running' &&
      (read.scope.mode === 'all' || read.scope.targets.some((one) => wanted.includes(one))),
  );
}
