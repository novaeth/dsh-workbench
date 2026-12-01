import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { openLongTaskDetailOf } from '@/shared/hooks/long-task-detail';
import { longTaskActionProps, type LongTaskActions } from '@/shared/hooks/use-long-task-actions';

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
