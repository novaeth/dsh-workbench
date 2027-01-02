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
import { pushMarketToast } from '../market-state/market-action-runtime';
import type { MarketAddTask } from '../market-state/market-add-task';

function targetOf(task: MarketAddTask): AddModuleInstallTarget {
  return {
    spec: task.spec,
    ...(task.registry === undefined ? {} : { registry: task.registry }),
    ...(task.route === undefined ? {} : { route: task.route }),
    ...(task.pkg === undefined ? {} : { pkg: task.pkg }),
  };
}

function pendingBuildsOf(task: MarketAddTask): readonly string[] {
  return [...(task.failure?.pendingBuilds ?? []), ...(task.actionFailure?.pendingBuilds ?? [])];
}

function flowOf(task: MarketAddTask): AddModuleFlowView {
  return addModuleFlowViewOf({
    taskPhase: task.phase,
    outcome: task.outcome,
    failureText: task.failure?.message ?? null,
    failureBuilds: pendingBuildsOf(task),
  });
}

function viewOf(task: MarketAddTask, failure: string | null): AddModuleResultView {
  return {
    outcome: task.outcome,
    failure,
    installFailure: task.failure?.installFailure ?? null,
    detail: task.failure?.detail ?? null,
    builds: flowOf(task).builds,
  };
}

function AddModuleTaskBody({
  t,
  task,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
}) {
  if (task.phase === 'installing') {
    return (
      <Fragment>
        <AddModulePendingLive t={t} requestId={task.requestId} />
        {task.actionFailure === null ? null : <AddModuleWarning>{task.actionFailure.message}</AddModuleWarning>}
      </Fragment>
    );
  }
  if (task.phase === 'settled') {
    if (task.outcome === null) {
      return (
        <AddModuleLateResult
          t={t}
          spec={task.spec}
          version={task.late?.version}
          application={task.late?.application}
        />
      );
    }
    return <AddModuleResult t={t} state={viewOf(task, task.actionFailure?.message ?? null)} />;
  }
  return <AddModuleFailure t={t} state={viewOf(task, task.failure?.message ?? null)} />;
}

function AddModuleTaskFooter({
  t,
  task,
  state,
  onClose,
  onRetry,
  onApprove,
  onReopen,
  onRetryDeps,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly state: AddModuleState;
  readonly onClose: () => void;
  readonly onRetry: () => void;
  readonly onApprove: () => void;
  readonly onReopen: () => void;
  readonly onRetryDeps: () => void;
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
      retryingDeps={state.retryingDeps}
      callbacks={{
        onRemove: () => state.removeIt(outcome?.module.pkg),
        onClose,
        onApprove,
        onChangeRegistry: onReopen,
        onRetry,
        onRetryDeps,
      }}
    />
  );
}

function closeActionOf(
  task: MarketAddTask,
  t: Translate,
  onClear: () => void,
  onClose: () => void,
): () => void {
  if (task.phase !== 'installing') {
    return () => {
      onClear();
      onClose();
    };
  }
  return () => {
    const name = task.name;
    pushMarketToast(
      name === undefined
        ? t('panels.market.add.backgroundToastNoName')
        : t('panels.market.add.backgroundToast', { name }),
      'progress',
    );
    onClose();
  };
}

function retryActionOf(task: MarketAddTask, state: AddModuleState, onClear: () => void): () => void {
  return () => {
    const target = targetOf(task);
    onClear();
    state.install([], target);
  };
}

function approveActionOf(task: MarketAddTask, state: AddModuleState, onClear: () => void): () => void {
  return () => {
    const target = targetOf(task);
    const approved = flowOf(task).builds;
    onClear();
    state.install(approved, target);
  };
}

function retryDepsActionOf(task: MarketAddTask, state: AddModuleState): () => void {
  return () => {
    const unit = task.outcome?.module.unit;
    state.retryDeps({
      ...(unit === undefined ? {} : { unit }),
      requestId: task.requestId,
    });
  };
}

function reopenActionOf(task: MarketAddTask, state: AddModuleState, onClear: () => void): () => void {
  return () => {
    state.setSpec(task.spec);
    onClear();
    state.edit();
  };
}

export function AddModuleTaskModal({
  t,
  task,
  state,
  onClear,
  onClose,
}: {
  readonly t: Translate;
  readonly task: MarketAddTask;
  readonly state: AddModuleState;
  readonly onClear: () => void;
  readonly onClose: () => void;
}) {
  const close = closeActionOf(task, t, onClear, onClose);
  return (
    <AddModuleModal
      t={t}
      title={t('panels.market.add.viewTask')}
      showDescription={false}
      onClose={close}
      footer={
        <AddModuleTaskFooter
          t={t}
          task={task}
          state={state}
          onClose={close}
          onRetry={retryActionOf(task, state, onClear)}
          onApprove={approveActionOf(task, state, onClear)}
          onReopen={reopenActionOf(task, state, onClear)}
          onRetryDeps={retryDepsActionOf(task, state)}
        />
      }
    >
      <AddModuleTaskBody t={t} task={task} />
    </AddModuleModal>
  );
}
