import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './AddModule.module.css';
import { AddModuleForm } from './AddModuleForm';
import { SafetyNote } from '../detail/SafetyNote';
import {
  AddModulePending,
  AddModulePendingLive,
  AddModulePreview,
  AddModuleFailure,
  AddModuleResult,
} from './AddModuleStages';
import type { AddModuleState } from './use-add-module';

export function AddModuleWizardBody({ t, state }: { readonly t: Translate; readonly state: AddModuleState }) {
  return (
    <Fragment>
      {state.phase === 'idle' ? <AddModuleForm t={t} state={state} /> : null}
      {state.phase === 'inspecting' ? <AddModulePending t={t} kind="inspecting" /> : null}
      {state.phase === 'preview' ? <AddModulePreview t={t} state={state} /> : null}
      {state.phase === 'installing' ? <AddModulePendingLive t={t} requestId={state.requestId} /> : null}
      {state.phase === 'result' ? (
        state.outcome === null ? <AddModuleFailure t={t} state={state} /> : <AddModuleResult t={t} state={state} />
      ) : null}
    </Fragment>
  );
}

export function AddModuleWizardFooter({
  t,
  state,
  onClose,
}: {
  readonly t: Translate;
  readonly state: AddModuleState;
  readonly onClose: () => void;
}) {
  const installing = state.phase === 'installing';
  const checking = state.phase === 'inspecting';
  const empty = state.spec.trim() === '';
  const failed = state.outcome === null || state.outcome.change.application === 'failed';
  const builds = state.builds;
  const notModule = state.outcome?.supply.state === 'not-a-module';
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
            disabled={empty || checking}
            aria-busy={checking}
            onClick={state.check}
          >
            {checking ? <Spinner size={12} /> : null}
            {t(
              checking
                ? 'panels.market.add.checking'
                : state.failure === null
                  ? 'panels.market.add.run'
                  : 'panels.market.add.retry',
            )}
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

      {installing ? (
        <Button
          type="button"
          variant="outline"
          size="md"
          disabled={state.cancelling}
          aria-busy={state.cancelling}
          onClick={() => state.cancelInstall()}
        >
          {state.cancelling ? <Spinner size={12} /> : null}
          {t(state.cancelling ? 'panels.market.add.cancelling' : 'panels.market.add.cancel')}
        </Button>
      ) : null}

      {state.phase === 'result' ? (
        <Fragment>
          {failed && builds.length === 0 ? (
            <Button type="button" variant="outline" size="md" onClick={state.edit}>
              {t('panels.market.add.changeRegistry')}
            </Button>
          ) : null}
          {notModule ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              className="wb-dangerAction"
              disabled={state.removing}
              aria-busy={state.removing}
              onClick={() => state.removeIt()}
            >
              {state.removing ? <Spinner size={12} /> : null}
              {t(state.removing ? 'panels.market.uninstalling' : 'panels.market.add.remove')}
            </Button>
          ) : null}
          <Button type="button" variant="outline" size="md" onClick={onClose}>
            {t('panels.market.add.close')}
          </Button>
          {builds.length === 0 ? null : (
            <Button type="button" variant="primary" size="md" onClick={() => state.install(builds)}>
              {t('panels.market.approve.install')}
            </Button>
          )}
          {failed && builds.length === 0 ? (
            <Button type="button" variant="primary" size="md" onClick={() => state.install()}>
              {t('panels.market.add.retry')}
            </Button>
          ) : null}
        </Fragment>
      ) : null}
    </Fragment>
  );
}