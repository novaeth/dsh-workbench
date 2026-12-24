import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, IconInfoOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './MarketDefaultConfirm.module.css';

export function MarketDefaultConfirm({
  t,
  onCancel,
  onConfirm,
}: {
  readonly t: Translate;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const footer = [
    <Button key="cancel" type="button" variant="outline" size="md" onClick={onCancel}>
      {t('panels.market.confirmNo')}
    </Button>,
    <Button key="confirm" type="button" variant="primary" size="md" onClick={onConfirm}>
      {t('panels.market.defaultConfirmYes')}
    </Button>,
  ];
  return (
    <Modal
      open
      onClose={onCancel}
      title={t('panels.market.defaultConfirmTitle')}
      closeLabel={t('panels.market.confirmNo')}
      footer={footer}
    >
      <div className={styles.body}>
        <p className={styles.main}>
          <IconInfoOutlineRegular size={16} className={styles.mainIcon} aria-hidden="true" />
          <span>{t('panels.market.defaultConfirmBody')}</span>
        </p>
        <p className={styles.guide}>{t('panels.market.defaultConfirmGuide')}</p>
      </div>
    </Modal>
  );
}
