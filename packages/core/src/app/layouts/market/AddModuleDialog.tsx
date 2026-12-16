import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { AddModuleModal } from './AddModuleShell';
import { AddModuleTaskModal } from './AddModuleTaskView';
import { AddModuleWizardBody, AddModuleWizardFooter } from './AddModuleWizard';
import { useAddModule, type AddModulePreset } from './use-add-module';
import { useAddTask } from './use-add-task';

export interface AddModuleDialogProps {
  readonly t: Translate;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onInstalled: (kind?: 'installed' | 'removed') => void;
  readonly preset?: AddModulePreset | undefined;
}

export function AddModuleDialog({ t, open, onClose, onInstalled, preset }: AddModuleDialogProps) {
  if (!open) return null;
  return <AddModuleContent t={t} onClose={onClose} onInstalled={onInstalled} preset={preset} />;
}

function AddModuleContent({
  t,
  onClose,
  onInstalled,
  preset,
}: Omit<AddModuleDialogProps, 'open'>) {
  const state = useAddModule({
    t,
    onInstalled,
    failedText: t('panels.failed'),
    inspectTimeoutText: t('panels.market.add.inspectTimeout'),
    ...(preset === undefined ? {} : { preset }),
  });
  const task = useAddTask();
  if (task !== null) {
    return (
      <AddModuleTaskModal
        t={t}
        task={task}
        preset={preset}
        state={state}
        onClose={onClose}
      />
    );
  }
  const installing = state.phase === 'installing';
  return (
    <AddModuleModal
      t={t}
      title={t('panels.market.add.title')}
      onClose={() => {
        if (!installing) onClose();
      }}
      footer={<AddModuleWizardFooter t={t} state={state} onClose={onClose} />}
    >
      <AddModuleWizardBody t={t} state={state} />
    </AddModuleModal>
  );
}