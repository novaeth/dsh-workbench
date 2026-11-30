import { longTaskRowBase, type LongTaskBase, type LongTaskRegistry } from '@dsh-workbench/shared/host';
import type { ShellLongTaskRow } from '@/kernel/contract/long-tasks';

function snapshotsOf(registry: LongTaskRegistry<LongTaskBase>): readonly LongTaskBase[] {
  if (typeof registry.recent === 'function') return registry.recent();
  if (typeof registry.live === 'function') return registry.live();
  return [];
}

function liveRank(row: ShellLongTaskRow): number {
  return row.status === 'running' || row.status === 'needs-human' || row.status === 'needs-login'
    ? 1
    : 0;
}

function stampOf(row: ShellLongTaskRow): string {
  return row.at ?? row.startedAt ?? '';
}

function newer(row: ShellLongTaskRow, existing: ShellLongTaskRow): boolean {
  const live = liveRank(row);
  const liveExisting = liveRank(existing);
  return live === liveExisting ? stampOf(row) > stampOf(existing) : live > liveExisting;
}

export function shellLongTaskRows(
  runs: ReadonlyMap<string, LongTaskRegistry<LongTaskBase>>,
): ShellLongTaskRow[] {
  const byTask = new Map<string, ShellLongTaskRow>();
  for (const [unit, registry] of runs) {
    for (const snapshot of snapshotsOf(registry)) {
      const row: ShellLongTaskRow = {
        unit,
        id: snapshot.id,
        workspace: snapshot.workspace,
        ...longTaskRowBase(snapshot),
        ...(registry.resumable === true ? { resumable: true } : {}),
        ...(registry.answerable === true ? { answerable: true } : {}),
      };
      const key = [unit, row.workspace, row.target].join('\u0000');
      const existing = byTask.get(key);
      if (existing === undefined || newer(row, existing)) byTask.set(key, row);
    }
  }
  return [...byTask.values()];
}
