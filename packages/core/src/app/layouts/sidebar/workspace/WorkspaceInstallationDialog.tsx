import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './WorkspaceInstallationDialog.module.css';

export interface WorkspaceInstallationDialogProps {
  readonly t: Translate;
  readonly onAccept: () => void;
  readonly onChooseAgain: () => void;
  readonly onCancel: () => void;
}

export function WorkspaceInstallationDialog({
  t,
  onAccept,
  onChooseAgain,
  onCancel,
}: WorkspaceInstallationDialogProps) {
  return (
    <Modal
      open
      className={styles.dialog}
      onClose={onCancel}
      closeLabel={t('project.installationDirectory.close')}
      title={t('project.installationDirectory.title')}
      description={t('project.installationDirectory.body')}
      footer={
        <>
          <Button type="button" variant="outline" size="md" onClick={onAccept}>
            {t('project.installationDirectory.accept')}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={onChooseAgain}>
            {t('project.installationDirectory.chooseAgain')}
          </Button>
        </>
      }
    />
  );
}