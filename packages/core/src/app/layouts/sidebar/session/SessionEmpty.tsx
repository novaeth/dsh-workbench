import { createElement as h } from 'react';
import { IconQueueOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './SessionEmpty.module.css';

export function SessionEmpty({ label }: { readonly label: string }): JSX.Element {
  return (
    <div className={styles.empty}>
      <IconQueueOutlineRegular size={24} />
      <div>{label}</div>
    </div>
  );
}
