import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { openLongTaskDetailOf } from '@/shared/hooks/data/long-task-navigation';
import { longTaskActionProps, type LongTaskActions } from '@/shared/hooks/data/use-long-task-actions';

export function longTaskViewProps(
  rows: readonly ShellLongTaskRow[],
  t: Translate,
  actions: LongTaskActions,
) {
  return {
    rows,
    t,
    dense: true,
    ...longTaskActionProps(actions),
    onOpenDetail: (row: ShellLongTaskRow) => openLongTaskDetailOf(row.unit, row.id),
  };
}
