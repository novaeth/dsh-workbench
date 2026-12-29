import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { AddModuleModal } from './AddModuleShell';
import {
  AddModuleFailure,
  AddModuleLateResult,
  AddModulePendingLive,
  AddModuleResult,
  type AddModuleResultView,
} from './AddModuleStages';
import type { AddModuleInstallTarget, AddModuleState } from './use-add-module';
import { addModuleFlowViewOf, type AddModuleFlowView } from './add-module-flow';
import { AddModuleResultActions } from './AddModuleResultActions';
import { AddModuleWarning } from './AddModuleWarning';
import { pushMarketToast } from '../../rightbar/market-state/market-action-runtime';
import { clearMarketAddTask, type MarketAddTask } from '../../rightbar/market-state/market-add-task';

function targetOf(task: MarketAddTask): AddModuleInstallTarget {
  return {
    spec: task.spec,
    ...(task.registry === undefined ? {} : { registry: task.registry }),
    ...(task.route === undefined ? {} : { route: task.route }),
    ...(task.pkg === undefined ? {} : { pkg: task.pkg }),
  };
}

function flowOf(task: MarketAddTask): AddModuleFlowView {
  return addModuleFlowViewOf({
    taskPhase: task.phase,
    outcome: task.outcome,
    failureText: task.failure?.message ?? null,
    failureBuilds: task.failure?.pendingBuilds,
  });
}

function viewOf(task: MarketAddTask): AddModuleResultView {
  return {
    outcome: task.outcome,
    failure: task.failure?.message ?? null,
    installFailure: task.failure?.installFailure ?? null,
    detail: task.failure?.detail ?? null,
    builds: flowOf(task).builds,
  };
}

function AddModuleTaskBody({
  t,
  task,
  failure,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly failure?: string | null | undefined;
}) {
  const failureText = failure ?? '';
  return (
    <Fragment>
      {task.phase === 'installing' ? (
        <Fragment>
          <AddModulePendingLive t={t} requestId={task.requestId} />
          {failureText === '' ? null : <AddModuleWarning>{failureText}</AddModuleWarning>}
        </Fragment>
      ) : task.phase === 'settled' ? (
        task.outcome === null ? (
          <AddModuleLateResult
            t={t}
            spec={task.spec}
            version={task.late?.version}
            application={task.late?.application}
          />
        ) : (
          <AddModuleResult t={t} state={{ ...viewOf(task), failure: failure ?? viewOf(task).failure }} />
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
    <AddModuleResultActions
      t={t}
      view={flowOf(task)}
      removing={state.removing}
      callbacks={{
        onRemove: () => state.removeIt(outcome?.module.pkg),
        onClose,
        onApprove,
        onChangeRegistry: onReopen,
        onRetry,
      }}
    />
  );
}

export function AddModuleTaskModal({
  t,
  task,
  state,
  onClose,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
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
    const approved = flowOf(task).builds;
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
      <AddModuleTaskBody t={t} task={task} failure={state.failure} />
    </AddModuleModal>
  );
}
