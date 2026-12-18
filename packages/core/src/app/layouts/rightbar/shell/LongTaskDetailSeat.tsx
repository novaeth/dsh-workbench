import { createElement as h, useEffect, useRef } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { CenteredState, SkeletonRows } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { useLongTaskActions } from '@/shared/hooks/data/use-long-task-actions';
import { lastShellLongTaskRow, retryShellLongTasks, useShellLongTasksState } from '@/shared/hooks/data/use-shell-long-tasks';
import { LongTaskDetail } from '@/shared/components/long-task/LongTaskDetail';
import type { LongTaskDetailRef } from './store';
import styles from './Rightbar.module.css';

export interface LongTaskDetailSeatProps {
  readonly detail: LongTaskDetailRef;
  readonly t: Translate;
  readonly onBack: () => void;
}

export function LongTaskDetailSeat({ detail, t, onBack }: LongTaskDetailSeatProps) {
  const state = useShellLongTasksState();
  const row = state.rows.find((one) => one.unit === detail.unit && one.id === detail.id);
  const shown = row ?? lastShellLongTaskRow(detail.unit, detail.id);
  const actions = useLongTaskActions(t);
  const seen = actions.seen;
  const marked = useRef(new Set<string>());
  const unit = row?.unit;
  const id = row?.id;
  useEffect(() => {
    if (row === undefined || unit === undefined || id === undefined) return;
    const key = unit + '\u0000' + id;
    if (marked.current.has(key)) return;
    marked.current.add(key);
    seen(row);
  }, [unit, id, row, seen]);
  if (shown === undefined) {
    if (!state.ready) return h('div', { className: styles.longTaskSeat }, h(SkeletonRows, { rows: 4 }));
    return h(
      'div',
      { className: styles.longTaskGone },
      h(CenteredState, {
        icon: null,
        title: t('longTask.detail.gone'),
        hint: t('longTask.detail.goneHint'),
        action: h(
          Button,
          { type: 'button', size: 'sm', variant: 'outline', onClick: onBack },
          t('longTask.detail.back'),
        ),
      }),
    );
  }
  return h(LongTaskDetail, {
    row: shown,
    removed: row === undefined,
    stale: state.failed && state.at !== null,
    t,
    actions,
    onBack,
    onRetry: retryShellLongTasks,
  });
}
