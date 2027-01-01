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
  type MarketAddTaskLedger,
  type MarketAddTaskOutcome,
  type MarketAddTaskSeed,
  type MarketAddTaskTexts,
} from '../market-detail/market-add-task-types';
import type { MarketToastKind } from './market-toast';
import { marketWriteResultOf } from '../market-write-result';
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

  function holdAddPending(): void {
    if (addTask === null) return;
    const pending = marketTransientFacts().pending;
    if (pending !== null) return;
    setMarketPending({
      id: `spec:${addTask.spec}`,
      action: 'install',
      since: addTask.since,
      requestId: addTask.requestId,
      label: addTask.name ?? addTask.spec,
    });
  }

  function dropAddPending(): void {
    const pending = marketTransientFacts().pending;
    if (pending === null || addTask === null) return;
    if (pending.requestId === addTask.requestId) setMarketPending(null);
  }

  function clearAddInternal(): void {
    if (addTask === null) return;
    dropAddPending();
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
    dropAddPending();
    notifyAdd();
    deps.refresh();
    const texts = addTexts;
    if (texts === null) return;
    const write = outcome === null ? null : marketWriteResultOf(outcome.change, outcome.supply.state);
    const cancelled = write?.kind === 'cancelled';
    const failed = phase === 'failed' || write?.kind === 'failed';
    const partial = phase === 'settled' && write?.kind === 'partial';
    if (addViewing) {
      if (phase === 'settled' && !cancelled && !failed) {
        deps.toast(partial ? texts.viewPartial : texts.viewDone, partial ? 'warning' : undefined);
      }
      return;
    }
    if (cancelled) return;
    deps.toast(
      failed ? texts.failed : partial ? texts.partial : texts.done,
      failed || partial ? 'warning' : undefined,
    );
  }

  lifetime.onDispose(() => {
    addTexts = null;
    addViewing = false;
    setAddTask(null);
  });
  return {
    begin(input) {
      if (lifetime.disposed || (addTask !== null && addTask.phase === 'installing')) return false;
      addTexts = {
        done: input.doneText,
        failed: input.failedText,
        viewDone: input.viewDoneText ?? input.doneText,
        partial: input.partialText ?? input.doneText,
        viewPartial: input.viewPartialText ?? input.viewDoneText ?? input.partialText ?? input.doneText,
      };
      addViewing = false;
      setAddTask(newAddTask(input, deps.now()));
      holdAddPending();
      return true;
    },
    adopt(input) {
      if (lifetime.disposed || addTask !== null) return false;
      addTexts = input.texts ?? null;
      addViewing = false;
      setAddTask(newAddTask(input, input.since));
      holdAddPending();
      return true;
    },
    settle(requestId, outcome) {
      if (addTask === null || addTask.requestId !== requestId || addTask.phase !== 'installing') return;
      finishAdd('settled', outcome, null, null);
    },
    fail(requestId, failure) {
      if (addTask === null || addTask.requestId !== requestId || addTask.phase !== 'installing') return;
      finishAdd('failed', null, failure, null);
    },
    actionFailure(requestId, failure) {
      if (addTask === null || addTask.requestId !== requestId) return;
      if (addTask.actionFailure === failure) return;
      addTask = { ...addTask, actionFailure: failure };
      notifyAdd();
    },
    recoverSupply(requestId, supply) {
      if (
        addTask === null ||
        addTask.requestId !== requestId ||
        addTask.phase !== 'settled' ||
        addTask.outcome === null
      ) {
        return;
      }
      const outcome = addTask.outcome;
      addTask = { ...addTask, outcome: { ...outcome, supply } };
      notifyAdd();
      deps.refresh();
    },
    markUnresponsive(requestId) {
      if (lifetime.disposed || addTask === null || addTask.requestId !== requestId) return;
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
      if (addTask === null || addTask.requestId !== requestId || addTask.phase !== 'installing') return false;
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