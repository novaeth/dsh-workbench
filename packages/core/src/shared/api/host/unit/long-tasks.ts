import { longTaskRowOf } from '@dsh-workbench/shared/contract/long-task/row';
import { longTaskRowsCollapsed } from '@dsh-workbench/shared/contract/long-task/tree';
import type { LongTaskTreeRuns } from '@dsh-workbench/shared/host-internal/unit';
import type { ShellLongTaskRow } from '@dsh-workbench/shared/contract/protocol/long-tasks';

export function shellLongTaskRows(
  runs: ReadonlyMap<string, LongTaskTreeRuns>,
): ShellLongTaskRow[] {
  const rows: ShellLongTaskRow[] = [];
  for (const [unit, facade] of runs) {
    for (const snapshot of facade.recent()) {
      rows.push(longTaskRowOf(unit, snapshot, facade.stoppableOf(snapshot.id)));
    }
  }
  return longTaskRowsCollapsed(rows);
}
