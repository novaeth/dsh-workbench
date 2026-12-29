import { createElement as h, type ReactNode } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { runtimeTermsOf } from '@/shared/hooks/data/runtime-terms';
import styles from './AddModule.module.css';

export function AddModuleModal({
  t,
  title,
  onClose,
  footer,
  children,
  showDescription = true,
}: {
  readonly t: Translate;
  readonly title: string;
  readonly onClose: () => void;
  readonly footer: ReactNode;
  readonly children: ReactNode;
  readonly showDescription?: boolean | undefined;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      {...(showDescription
        ? { description: t('panels.market.add.description', runtimeTermsOf(t)) }
        : {})}
      closeLabel={t('panels.market.add.close')}
      className={styles.dialog}
      contentClassName={styles.content}
      footer={footer}
    >
      <div className={styles.stack}>{children}</div>
    </Modal>
  );
}