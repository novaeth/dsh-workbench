import type { MarketActionPayload } from '@dsh-workbench/shared/contract/protocol/market-activity';
import {
  lateFailureOf,
  lateOf,
  type MarketAddTaskFailure,
  type MarketAddTaskLate,
} from '../market-detail/market-add-task-late';
import {
  newAddTask,
  type MarketAddTask,
  type MarketAddTaskInput,
  type MarketAddTaskLedger,
  type MarketAddTaskOutcome,
  type MarketAddTaskSeed,
  type MarketAddTaskTexts,
} from '../market-detail/market-add-task-types';
import type { MarketToastKind } from './market-toast';
import { addModuleOutcomeOf, addModuleToastOf, type AddModuleOutcomeState } from '../add/add-module-outcome';
import { marketTransientFacts, setMarketPending } from './market-transient-state';
import { createLifetime, createListeners } from '@/kernel/client/store-kit';

export { addTaskTextsOf } from './market-action-text';

export type {
  MarketAddTask,
  MarketAddTaskInput,
  MarketAddTaskOutcome,
  MarketAddTaskPhase,
  MarketAddTaskSeed,
  MarketAddTaskTexts,
} from '../market-detail/market-add-task-types';

export interface MarketAddTaskDeps {
  readonly reconcile: () => void;
  readonly toast: (text: string, kind?: MarketToastKind | undefined) => void;
  readonly refresh: () => void;
  readonly now: () => number;
}

export interface MarketAddTaskAnswer {
  readonly ok: boolean;
  readonly payload?: MarketActionPayload | undefined;
}

export interface MarketAddTaskModule extends MarketAddTaskLedger {
  adopt(input: MarketAddTaskSeed): boolean;
  markUnresponsive(requestId: string): void;
  clear(): void;
  view(requestId: string | null): void;
  current(): MarketAddTask | null;
  subscribe(listener: () => void): () => void;
  installingRequestId(): string | null;
  acceptAnswer(requestId: string, answer: MarketAddTaskAnswer): boolean;
  dispose(): void;
}

function settledOf(payload: MarketActionPayload): boolean {
  return payload.entry?.status === 'succeeded';
}

function holdAddPending(task: MarketAddTask | null): void {
  if (task === null) return;
  const pending = marketTransientFacts().pending;
  if (pending !== null) return;
  setMarketPending({
    id: `spec:${task.spec}`,
    action: 'install',
    since: task.since,
    requestId: task.requestId,
    label: task.name ?? task.spec,
  });
}

function dropAddPending(task: MarketAddTask | null): void {
  const pending = marketTransientFacts().pending;
  if (pending === null || task === null) return;
  if (pending.requestId === task.requestId) setMarketPending(null);
}

function textsFrom(input: MarketAddTaskInput): MarketAddTaskTexts {
  return {
    done: input.doneText,
    failed: input.failedText,
    viewDone: input.viewDoneText ?? input.doneText,
    partial: input.partialText ?? input.doneText,
    viewPartial: input.viewPartialText ?? input.viewDoneText ?? input.partialText ?? input.doneText,
  };
}

function matchesTask(task: MarketAddTask | null, requestId: string): task is MarketAddTask {
  return task !== null && task.requestId === requestId;
}

function matchesInstalling(task: MarketAddTask | null, requestId: string): task is MarketAddTask {
  return matchesTask(task, requestId) && task.phase === 'installing';
}

function announceFinished(
  deps: MarketAddTaskDeps,
  texts: MarketAddTaskTexts,
  viewing: boolean,
  state: AddModuleOutcomeState,
): void {
  const toast = addModuleToastOf(state, viewing);
  if (toast === undefined) return;
  const warning = toast === 'failed' || toast === 'partial' || toast === 'viewPartial';
  deps.toast(texts[toast], warning ? 'warning' : undefined);
}

export function createMarketAddTask(deps: MarketAddTaskDeps): MarketAddTaskModule {
  let addTask: MarketAddTask | null = null;
  let addTexts: MarketAddTaskTexts | null = null;
  let addViewing = false;
  const lifetime = createLifetime();
  const addListeners = createListeners();

  function notifyAdd(): void {
    addListeners.notify();
  }

  function setAddTask(next: MarketAddTask | null): void {
    addTask = next;
    notifyAdd();
  }

  function clearAddInternal(): void {
    if (addTask === null) return;
    dropAddPending(addTask);
    addTexts = null;
    addViewing = false;
    setAddTask(null);
  }

  function finishAdd(
    phase: 'settled' | 'failed',
    outcome: MarketAddTaskOutcome | null,
    failure: MarketAddTaskFailure | null,
    late: MarketAddTaskLate | null,
  ): void {
    if (addTask === null) return;
    addTask = { ...addTask, phase, outcome, failure, late };
    dropAddPending(addTask);
    notifyAdd();
    deps.refresh();
    if (addTexts !== null) {
      announceFinished(deps, addTexts, addViewing, addModuleOutcomeOf({ phase, outcome }));
    }
  }

  lifetime.onDispose(() => {
    addTexts = null;
    addViewing = false;
    setAddTask(null);
  });
  return {
    begin(input) {
      if (lifetime.disposed || (addTask !== null && addTask.phase === 'installing')) return false;
      addTexts = textsFrom(input);
      addViewing = false;
      setAddTask(newAddTask(input, deps.now()));
      holdAddPending(addTask);
      return true;
    },
    adopt(input) {
      if (lifetime.disposed || addTask !== null) return false;
      addTexts = input.texts ?? null;
      addViewing = false;
      setAddTask(newAddTask(input, input.since));
      holdAddPending(addTask);
      return true;
    },
    settle(requestId, outcome) {
      if (!matchesInstalling(addTask, requestId)) return;
      finishAdd('settled', outcome, null, null);
    },
    fail(requestId, failure) {
      if (!matchesInstalling(addTask, requestId)) return;
      finishAdd('failed', null, failure, null);
    },
    actionFailure(requestId, failure) {
      if (!matchesTask(addTask, requestId)) return;
      if (addTask.actionFailure === failure) return;
      addTask = { ...addTask, actionFailure: failure };
      notifyAdd();
    },
    recoverSupply(requestId, supply) {
      if (!matchesTask(addTask, requestId) || addTask.phase !== 'settled' || addTask.outcome === null) {
        return;
      }
      const outcome = addTask.outcome;
      addTask = { ...addTask, outcome: { ...outcome, supply } };
      notifyAdd();
      deps.refresh();
    },
    markUnresponsive(requestId) {
      if (lifetime.disposed || !matchesTask(addTask, requestId)) return;
      deps.reconcile();
    },
    clear() {
      clearAddInternal();
    },
    view(requestId) {
      addViewing = requestId !== null && addTask !== null && addTask.requestId === requestId;
    },
    current() {
      return addTask;
    },
    subscribe: addListeners.subscribe,
    installingRequestId() {
      return addTask !== null && addTask.phase === 'installing' ? addTask.requestId : null;
    },
    acceptAnswer(requestId, answer) {
      if (!matchesInstalling(addTask, requestId)) return false;
      if (!answer.ok || answer.payload === undefined) return true;
      const payload = answer.payload;
      if (payload.state === 'in-flight') return false;
      if (payload.state === 'unknown') {
        clearAddInternal();
        deps.refresh();
        return false;
      }
      if (settledOf(payload)) finishAdd('settled', null, null, lateOf(payload));
      else finishAdd('failed', null, lateFailureOf(payload), null);
      return false;
    },
    dispose() {
      lifetime.dispose();
    },
  };
}