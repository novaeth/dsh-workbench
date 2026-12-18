import { createElement as h } from 'react';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { useRuntimeSidebarEdition } from '../edition';
import {
  longTaskStateDotOf,
  longTaskStateLabelOf,
  useLongTaskStateOf,
  type LongTaskStateProps,
} from './long-task-state';
import styles from './LongTaskDot.module.css';

export type LongTaskHoverProps = LongTaskStateProps;

export const LongTaskHover = ({ sessionId, t }: LongTaskStateProps): JSX.Element | null => {
  const edition = useRuntimeSidebarEdition();
  const { waiting, live, done } = useLongTaskStateOf(sessionId);
  if (edition !== 'official' || (!waiting && !live && !done)) return null;
  return (
    <div className={styles.hover}>
      <StateDot state={longTaskStateDotOf(waiting, live)} />
      <span>{longTaskStateLabelOf(t, waiting, live)}</span>
    </div>
  );
};
