import { createElement as h } from 'react';
import type { ShellLongTaskRow, Translate } from '@dsh-workbench/shared';
import { useLongTaskActions } from '@/shared/hooks/data/use-long-task-actions';
import { useShellLongTasks } from '@/shared/hooks/data/use-shell-long-tasks';
import { SchemaLongTaskView } from './SchemaLongTaskView';
import { longTaskViewProps } from './long-task-view-props';
import { longTaskInWorkspace } from './long-task-scope';

export interface LongTaskSectionProps {
  /** 单元标识。 */
  readonly unit: string;
  /** 只显示这个工作区；null 表示不限。 */
  readonly workspace: string | null;
  /** 词表。 */
  readonly t: Translate;
  /** 额外的行过滤。 */
  readonly filter?: ((row: ShellLongTaskRow) => boolean) | undefined;
}

/** 单元自己的长任务列表；行、详情与停止/回执都已接线。 */
export function LongTaskSection(props: LongTaskSectionProps) {
  const rows = useShellLongTasks().filter(
    (row) =>
      row.unit === props.unit &&
      longTaskInWorkspace(row, props.workspace) &&
      (props.filter === undefined || props.filter(row)),
  );
  const actions = useLongTaskActions(props.t);
  if (rows.length === 0) return null;
  return h(SchemaLongTaskView, longTaskViewProps(rows, props.t, actions));
}
