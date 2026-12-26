import { Fragment, createElement as h } from 'react';
import type { Translate, WorkspaceView } from '@dsh-workbench/shared';
import styles from './WorkspaceDeleteDialog.module.css';
import { Note } from '@dsh-workbench/shared';
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { displayNameOf } from '../workspace-state/workspace-name';
import { useWorkspaceWrite } from '../workspace-state/use-workspace-write';

export interface WorkspaceDeleteDialogProps {
  readonly workspace: WorkspaceView;
  readonly t: Translate;
  readonly onClose: () => void;
  readonly onConfirm: () => Promise<boolean>;
}

export function WorkspaceDeleteDialog({ workspace, t, onClose, onConfirm }: WorkspaceDeleteDialogProps) {
  const { busy, failed, submit } = useWorkspaceWrite(onConfirm, onClose);
  const { dir, name } = displayNameOf(workspace, t('project.group.defaultWorkspace'));
  const displayTitle = name === '' ? dir : name;

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t('project.delete.title')}
      description={t('project.delete.description', { name: displayTitle })}
      closeLabel={t('project.delete.cancel')}
      className={styles.dialog}
      footer={
        <>
          <Button type="button" variant="outline" size="md" disabled={busy} onClick={onClose}>
            {t('project.delete.cancel')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            className="wb-dangerAction"
            disabled={busy}
            aria-busy={busy}
            onClick={submit}
          >
            {t(busy ? 'project.delete.pending' : 'project.delete.confirm')}
          </Button>
        </>
      }
    >
      {failed ? <Note tone="problem">{t('project.delete.failed')}</Note> : null}
    </Modal>
  );
}
