import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './AddModule.module.css';
import { AddModuleForm } from './AddModuleForm';
import { SafetyNote } from '../detail/SafetyNote';
import { AddModulePending, AddModulePreview } from './AddModuleStages';
import type { AddModuleState } from './use-add-module';

export function AddModuleWizardBody({ t, state }: { readonly t: Translate; readonly state: AddModuleState }) {
  return (
    <Fragment>
      {state.phase === 'idle' ? <AddModuleForm t={t} state={state} /> : null}
      {state.phase === 'inspecting' ? <AddModulePending t={t} kind="inspecting" /> : null}
      {state.phase === 'preview' ? <AddModulePreview t={t} state={state} /> : null}
    </Fragment>
  );
}

export function AddModuleWizardFooter({ t, state }: { readonly t: Translate; readonly state: AddModuleState }) {
  const empty = state.spec.trim() === '';
  return (
    <Fragment>
      {state.phase === 'idle' ? (
        <div className={styles.footer}>
          <SafetyNote t={t} />
          <Button
            type="button"
            variant="primary"
            size="md"
            className={styles.wide}
            disabled={empty}
            onClick={state.check}
          >
            {t(state.failure === null ? 'panels.market.add.run' : 'panels.market.add.retry')}
          </Button>
        </div>
      ) : null}

      {state.phase === 'preview' ? (
        <Fragment>
          <Button type="button" variant="outline" size="md" onClick={state.edit}>
            {t('panels.market.add.edit')}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={() => state.install()}>
            {t('panels.market.add.run')}
          </Button>
        </Fragment>
      ) : null}
    </Fragment>
  );
}
