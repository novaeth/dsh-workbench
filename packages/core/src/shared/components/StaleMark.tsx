import { createElement as h } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';

import styles from './StaleMark.module.css';

export function StaleMark({
  label,
  disabled,
  onRetry,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onRetry: () => void;
}) {
  return (
    <span className={styles.seat} role="status">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={styles.mark}
        disabled={disabled}
        onClick={onRetry}
      >
        {label}
      </Button>
    </span>
  );
}
