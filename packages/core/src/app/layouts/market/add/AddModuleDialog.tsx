import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { AddModuleModal } from './AddModuleShell';
import { AddModuleTaskModal } from './AddModuleTaskView';
import { AddModuleWizardBody, AddModuleWizardFooter } from './AddModuleWizard';
import { useAddModule, type AddModulePreset } from './use-add-module';
import { useAddTask } from './use-add-task';
import { pushMarketToast } from '../../rightbar/market-state/market-action-runtime';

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
    inspectFailedText: t('panels.market.checkFailed'),
    ...(preset === undefined ? {} : { preset }),
  });
  const task = useAddTask();
  const closeWizard = (): void => {
    if (state.phase === 'installing') {
      const name = preset?.name ?? state.preview?.name;
      pushMarketToast(
        name === undefined
          ? t('panels.market.add.backgroundToastNoName')
          : t('panels.market.add.backgroundToast', { name }),
        'progress',
      );
    }
    onClose();
  };
  if (
    task !== null &&
    (task.phase === 'installing' || task.requestId === state.requestId || preset === undefined)
  ) {
    return (
      <AddModuleTaskModal
        t={t}
        task={task}
        state={state}
        onClose={onClose}
      />
    );
  }
  return (
    <AddModuleModal
      t={t}
      title={t('panels.market.add.title')}
      onClose={closeWizard}
      footer={<AddModuleWizardFooter t={t} state={state} onClose={closeWizard} />}
    >
      <AddModuleWizardBody t={t} state={state} />
    </AddModuleModal>
  );
}
