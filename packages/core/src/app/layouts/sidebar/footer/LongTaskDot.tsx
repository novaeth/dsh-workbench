import { createElement as h } from 'react';
import { Tip } from '@/shared/components/Tip';
import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives';
import { longTaskStateDotOf, longTaskStateLabelOf, useLongTaskStateOf, type LongTaskStateProps } from './long-task-state';
import styles from './LongTaskDot.module.css';

export type LongTaskDotProps = LongTaskStateProps;

export function LongTaskDot({ sessionId, t }: LongTaskDotProps): JSX.Element | null {
  const { waiting, live, done } = useLongTaskStateOf(sessionId);
  if (!waiting && !live && !done) return null;
  const label = longTaskStateLabelOf(t, waiting, live);
  return (
    <Tip label={label}>
      <span className={styles.dot} role="img" aria-label={label}>
        <StateDot state={longTaskStateDotOf(waiting, live)} />
      </span>
    </Tip>
  );
}
