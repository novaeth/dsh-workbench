import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import styles from './AddModule.module.css';
import { AddModuleModal } from './AddModuleShell';
import {
  AddModuleFailure,
  AddModuleLateResult,
  AddModulePendingLive,
  AddModuleResult,
  type AddModuleResultView,
} from './AddModuleStages';
import type { AddModuleInstallTarget, AddModulePreset, AddModuleState } from './use-add-module';
import {
  clearMarketAddTask,
  pushMarketToast,
  type MarketAddTask,
} from '../../rightbar/market-state/market-action-runtime';

function targetOf(task: MarketAddTask): AddModuleInstallTarget {
  return {
    spec: task.spec,
    ...(task.registry === undefined ? {} : { registry: task.registry }),
    ...(task.route === undefined ? {} : { route: task.route }),
    ...(task.pkg === undefined ? {} : { pkg: task.pkg }),
  };
}

function buildsOf(task: MarketAddTask): readonly string[] {
  const outcome = task.outcome;
  return [
    ...new Set([
      ...(outcome?.change.pendingBuilds ?? []),
      ...(outcome?.supply.pendingBuilds ?? []),
      ...(task.failure?.pendingBuilds ?? []),
    ]),
  ];
}

function viewOf(task: MarketAddTask): AddModuleResultView {
  return {
    outcome: task.outcome,
    failure: task.failure?.message ?? null,
    installFailure: task.failure?.installFailure ?? null,
    detail: task.failure?.detail ?? null,
    builds: buildsOf(task),
  };
}

function AddModuleTaskBody({
  t,
  task,
  preset,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly preset?: AddModulePreset | undefined;
}) {
  return (
    <Fragment>
      {preset === undefined ? null : <p className={styles.note}>{t('panels.market.add.taskBusy')}</p>}
      {task.phase === 'installing' ? (
        <AddModulePendingLive t={t} requestId={task.requestId} />
      ) : task.phase === 'settled' ? (
        task.outcome === null ? (
          <AddModuleLateResult
            t={t}
            spec={task.spec}
            version={task.late?.version}
            application={task.late?.application}
          />
        ) : (
          <AddModuleResult t={t} state={viewOf(task)} />
        )
      ) : (
        <AddModuleFailure t={t} state={viewOf(task)} />
      )}
    </Fragment>
  );
}

function AddModuleTaskFooter({
  t,
  task,
  state,
  onClose,
  onRetry,
  onApprove,
  onReopen,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly state: AddModuleState;
  readonly onClose: () => void;
  readonly onRetry: () => void;
  readonly onApprove: () => void;
  readonly onReopen: () => void;
}) {
  const outcome = task.outcome;
  const builds = buildsOf(task);
  const failed = task.phase === 'failed' || outcome === null || outcome.change.application === 'failed';
  const notModule = outcome?.supply.state === 'not-a-module';
  if (task.phase === 'installing') {
    return (
      <Fragment>
        <Button type="button" variant="outline" size="md" onClick={onClose}>
          {t('panels.market.add.background')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="md"
          disabled={state.cancelling}
          aria-busy={state.cancelling}
          onClick={() => state.cancelInstall(task.requestId)}
        >
          {state.cancelling ? <Spinner size={12} /> : null}
          {t(state.cancelling ? 'panels.market.add.cancelling' : 'panels.market.add.cancel')}
        </Button>
      </Fragment>
    );
  }
  return (
    <Fragment>
      {notModule ? (
        <Button
          type="button"
          variant="outline"
          size="md"
          className="wb-dangerAction"
          disabled={state.removing}
          aria-busy={state.removing}
          onClick={() => state.removeIt(outcome?.module.pkg)}
        >
          {state.removing ? <Spinner size={12} /> : null}
          {t(state.removing ? 'panels.market.uninstalling' : 'panels.market.add.remove')}
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="md" onClick={onClose}>
        {t('panels.market.add.close')}
      </Button>
      {builds.length > 0 ? (
        <Button type="button" variant="primary" size="md" onClick={onApprove}>
          {t('panels.market.approve.install')}
        </Button>
      ) : failed ? (
        <Fragment>
          <Button type="button" variant="outline" size="md" onClick={onReopen}>
            {t('panels.market.add.changeRegistry')}
          </Button>
          <Button type="button" variant="primary" size="md" onClick={onRetry}>
            {t('panels.market.add.retry')}
          </Button>
        </Fragment>
      ) : null}
    </Fragment>
  );
}

export function AddModuleTaskModal({
  t,
  task,
  preset,
  state,
  onClose,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly preset?: AddModulePreset | undefined;
  readonly state: AddModuleState;
  readonly onClose: () => void;
}) {
  const closeTask = (): void => {
    clearMarketAddTask();
    onClose();
  };
  const close =
    task.phase === 'installing'
      ? (): void => {
          const name = task.name;
          pushMarketToast(
            name === undefined
              ? t('panels.market.add.backgroundToastNoName')
              : t('panels.market.add.backgroundToast', { name }),
            'progress',
          );
          onClose();
        }
      : closeTask;
  const retryTask = (): void => {
    const target = targetOf(task);
    clearMarketAddTask();
    state.install([], target);
  };
  const approveTask = (): void => {
    const target = targetOf(task);
    const approved = buildsOf(task);
    clearMarketAddTask();
    state.install(approved, target);
  };
  const reopenWizard = (): void => {
    state.setSpec(task.spec);
    clearMarketAddTask();
    state.edit();
  };
  return (
    <AddModuleModal
      t={t}
      title={t('panels.market.add.viewTask')}
      onClose={close}
      footer={
        <AddModuleTaskFooter
          t={t}
          task={task}
          state={state}
          onClose={close}
          onRetry={retryTask}
          onApprove={approveTask}
          onReopen={reopenWizard}
        />
      }
    >
      <AddModuleTaskBody t={t} task={task} preset={preset} />
    </AddModuleModal>
  );
}
