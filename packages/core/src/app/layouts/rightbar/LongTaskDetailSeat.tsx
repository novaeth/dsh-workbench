import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { CenteredState, SkeletonRows } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { lastShellLongTaskRow, retryShellLongTasks, useShellLongTasksState } from '@/shared/hooks/use-shell-long-tasks';
import { useLongTaskWiring } from '@/shared/hooks/use-long-task';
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
  const wiring = useLongTaskWiring({
    unit: detail.unit,
    workspace: shown?.workspace ?? null,
    enabled: row !== undefined,
  });
  if (shown === undefined) {
    if (!state.ready) return h('div', { className: styles.longTaskSeat }, h(SkeletonRows, { rows: 4 }));
    return h(
      'div',
      { className: styles.longTaskGone },
      h(CenteredState, { icon: null, title: t('longTask.detail.gone') }),
      h(Button, { type: 'button', size: 'sm', variant: 'outline', onClick: onBack }, t('longTask.detail.back')),
    );
  }
  return h(LongTaskDetail, {
    row: shown,
    removed: row === undefined,
    stale: state.failed && state.at !== null,
    t,
    wiring,
    onBack,
    onRetry: retryShellLongTasks,
  });
}
