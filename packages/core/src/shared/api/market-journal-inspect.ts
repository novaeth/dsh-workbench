import type {
  ActivityEntry,
  ReadEntry,
  RestartRequired,
} from '@dsh-workbench/shared/contract/protocol/market-activity';

export function latestTargetEntryOf(activity: readonly ActivityEntry[], target: string): ActivityEntry | undefined {
  return [...activity]
    .reverse()
    .find((one) => one.target === target && (one.status === 'awaiting-landing' || one.status === 'interrupted'));
}

export function confirmationTargetsOf(
  activity: readonly ActivityEntry[],
  restart: readonly RestartRequired[],
): readonly string[] {
  const targets = new Set<string>();
  for (const record of restart) {
    if (record.state === 'confirming') targets.add(record.target);
  }
  for (const entry of activity) {
    if (entry.status === 'interrupted') targets.add(entry.target);
  }
  return [...targets];
}

export function runningLandingTargetsOf(reads: readonly ReadEntry[]): ReadonlySet<string> {
  return new Set(
    reads
      .filter((read) => read.purpose === 'landing' && read.status === 'running')
      .flatMap((read) => (read.scope.mode === 'targets' ? read.scope.targets : [])),
  );
}
