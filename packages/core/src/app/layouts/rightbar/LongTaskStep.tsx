import { createElement as h } from 'react';
import { CenteredState, longTaskStepRefOf, pathBase, type Translate } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskHandlers } from '@/shared/components/long-task/long-task-handlers';
import { useLongTaskWiring } from '@/shared/hooks/use-long-task';
import { useShellLongTasks } from '@/shared/hooks/use-shell-long-tasks';
import { SchemaLongTaskView } from '@/shared/components/long-task/SchemaLongTaskView';
import styles from './Rightbar.module.css';

export function LongTaskStep({
  kind,
  t,
  onBack,
}: {
  readonly kind: string;
  readonly t: Translate;
  readonly onBack: () => void;
}) {
  const parsed = longTaskStepRefOf(kind);
  const rows = useShellLongTasks();
  const row =
    parsed === null
      ? undefined
      : rows.find((one) => one.id === parsed.id && one.unit === parsed.unit);
  const wiring = useLongTaskWiring({ unit: parsed?.unit ?? '', workspace: row?.workspace ?? null });
  if (row === undefined) {
    return h(
      'div',
      { className: styles.longTaskGone },
      h(CenteredState, { icon: null, title: t('longTask.detail.gone') }),
      h(
        Button,
        { type: 'button', size: 'sm', variant: 'outline', onClick: onBack },
        t('longTask.detail.back'),
      ),
    );
  }
  return h(SchemaLongTaskView, {
    rows: [row],
    variant: 'detail',
    onBack,
    backLabel: t('longTask.detail.back'),
    context: `${pathBase(row.workspace) || row.workspace} · ${row.unit}`,
    ...longTaskHandlers(wiring, t),
  });
}
