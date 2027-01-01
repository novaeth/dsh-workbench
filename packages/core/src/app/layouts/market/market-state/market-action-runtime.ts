import type { MarketActionPayload, MarketJournalSnapshot } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import { systemTimers, type ClockTimerFns } from '@dsh-workbench/shared';
import type { Translate } from '@dsh-workbench/shared';
import { factChannel } from '@/shared/hooks/data/fact-transport';
import { subscribeFactRevision } from '@/shared/hooks/data/use-facts';
import { fetchMarketAction, fetchMarketJournal } from '@/shared/hooks/data/market-queries';
import type { MarketRowAction } from '../market-rows/market-rows';
import { marketTransientFacts, setMarketPending } from './market-transient-state';
import type { Pending } from '../market-rows/market-pending-rows';
import { actionToastOf, addTaskTextsOf } from './market-action-text';
import { adoptableAddOf, adoptableActionsOf } from './market-action-adoption';
import { rowIdOfEntry } from './market-target';
import { pushMarketToast } from './market-action-toast';
import { createMarketAddTask, type MarketAddTaskModule } from './market-add-task';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { createLifetime } from '@/kernel/client/store-kit';

export { actionToastOf, addTaskTextsOf };
export { adoptableAddOf, adoptableActionsOf };
export { pushMarketToast };
export { consumeMarketToast, dequeueMarketToast, marketToasts, subscribeMarketToasts } from './market-action-toast';

export interface MarketActionBegin {
  readonly requestId: string;
  readonly target: string;
  readonly action: MarketRowAction;
  readonly groupId?: string | undefined;
}

export interface MarketActionRuntimeDeps {
  readonly query: (requestId: string) => Promise<MarketActionPayload>;
  readonly toast: (text: string) => void;
  readonly refresh: () => void;
  readonly after: (ms: number, run: () => void) => unknown;
  readonly cancel: (id: unknown) => void;
  readonly now: () => number;
  readonly add?: MarketAddTaskModule | undefined;
}

export interface MarketActionRuntime {
  begin(actions: readonly MarketActionBegin[], text?: string | undefined): void;
  release(requestIds: readonly string[]): void;
  reconcile(): Promise<void>;
  notifyFactChanged(): void;
  dispose(): void;
}

type Outcome = 'success' | 'failure' | 'unknown';

type QueryOutcome =
  | { readonly kind: 'in-flight' }
  | { readonly kind: 'settled'; readonly succeeded: boolean }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'unreadable' };

interface ActionRecord {
  readonly requestId: string;
  readonly target: string;
  readonly action: MarketRowAction;
  readonly since: number;
}

interface ActionGroup {
  readonly id: string;
  readonly records: ActionRecord[];
  readonly done: Map<string, Outcome>;
  text: string | undefined;
}

const RETRY_MS: readonly number[] = [500, 1_000, 2_000, 4_000, 8_000, 15_000];

const FACT_DEBOUNCE_MS = 400;

function outcomeOf(payload: MarketActionPayload): QueryOutcome {
  if (payload.state === 'in-flight') return { kind: 'in-flight' };
  if (payload.state === 'unknown') return { kind: 'unknown' };
  return { kind: 'settled', succeeded: payload.entry?.status === 'succeeded' };
}

function pendingIdsOf(pending: Pending): readonly string[] {
  if (pending.requestIds !== undefined && pending.requestIds.length > 0) return pending.requestIds;
  return pending.requestId === undefined ? [] : [pending.requestId];
}

export function createMarketActionRuntime(deps: MarketActionRuntimeDeps): MarketActionRuntime {
  const groups = new Map<string, ActionGroup>();
  let retryAttempts = 0;
  let retryTimer: unknown = null;
  let factTimer: unknown = null;
  let running = false;
  const lifetime = createLifetime();

  function installingAdd(): string | null {
    return deps.add?.installingRequestId() ?? null;
  }

  function workItems(): Array<{ readonly group: ActionGroup; readonly record: ActionRecord }> {
    const out: Array<{ readonly group: ActionGroup; readonly record: ActionRecord }> = [];
    for (const group of groups.values()) {
      for (const record of group.records) {
        if (!group.done.has(record.requestId)) out.push({ group, record });
      }
    }
    return out;
  }

  function hasOpen(): boolean {
    return workItems().length > 0;
  }

  function clearRetry(): void {
    if (retryTimer === null) return;
    deps.cancel(retryTimer);
    retryTimer = null;
  }

  function hasWork(): boolean {
    return workItems().length > 0 || installingAdd() !== null;
  }

  function armRetry(): void {
    if (lifetime.disposed || retryTimer !== null || !hasWork() || retryAttempts >= RETRY_MS.length) return;
    const step = Math.min(retryAttempts, RETRY_MS.length - 1);
    retryAttempts += 1;
    retryTimer = deps.after(RETRY_MS[step] ?? 15_000, () => {
      retryTimer = null;
      void reconcile();
    });
  }

  function clearPendingOf(group: ActionGroup): void {
    const pending = marketTransientFacts().pending;
    if (pending === null) return;
    const ids = pendingIdsOf(pending);
    if (ids.length === 0) return;
    const ours = new Set(group.records.map((record) => record.requestId));
    if (ids.every((id) => ours.has(id))) setMarketPending(null);
  }

  function finish(group: ActionGroup): void {
    groups.delete(group.id);
    const outcomes = group.records.map((record) => group.done.get(record.requestId));
    const succeeded = outcomes.every((one) => one === 'success');
    const vanished = outcomes.some((one) => one === 'unknown');
    if (succeeded) {
      if (group.text !== undefined) deps.toast(group.text);
    } else if (vanished) {
      deps.refresh();
    }
    clearPendingOf(group);
  }

  async function reconcile(): Promise<void> {
    if (lifetime.disposed || running) return;
    const work = workItems();
    const addRequestId = installingAdd();
    if (work.length === 0 && addRequestId === null) {
      clearRetry();
      return;
    }
    running = true;
    let unreadable = false;
    try {
      const addAnswer =
        addRequestId === null
          ? Promise.resolve(null)
          : deps.query(addRequestId).then(
              (payload) => ({ ok: true as const, payload }),
              () => ({ ok: false as const }),
            );
      const [results, addResult] = await Promise.all([
        Promise.all(
          work.map(async (item) => {
            try {
              return { item, outcome: outcomeOf(await deps.query(item.record.requestId)) };
            } catch (error) {
              console.warn('[dsh-workbench] 市场动作对账没查成，按退避重试', error);
              return { item, outcome: { kind: 'unreadable' } as const };
            }
          }),
        ),
        addAnswer,
      ]);
      if (lifetime.disposed) return;
      for (const { item, outcome } of results) {
        if (outcome.kind === 'unreadable') unreadable = true;
        if (outcome.kind === 'unknown') item.group.done.set(item.record.requestId, 'unknown');
        else if (outcome.kind === 'settled') item.group.done.set(item.record.requestId, outcome.succeeded ? 'success' : 'failure');
      }
      for (const group of [...groups.values()]) {
        if (group.records.some((record) => !group.done.has(record.requestId))) continue;
        finish(group);
      }
      if (addResult !== null && addRequestId !== null) {
        const answerUnreadable = deps.add?.acceptAnswer(addRequestId, addResult) ?? false;
        if (answerUnreadable) unreadable = true;
      }
    } finally {
      running = false;
      if (lifetime.disposed) {
        clearRetry();
      } else if (!hasWork()) {
        retryAttempts = 0;
        clearRetry();
      } else if (unreadable) {
        armRetry();
      } else {
        retryAttempts = 0;
      }
    }
  }

  lifetime.onDispose(() => {
    groups.clear();
    deps.add?.dispose();
    clearRetry();
    if (factTimer !== null) {
      deps.cancel(factTimer);
      factTimer = null;
    }
  });

  return {
    begin(actions, text) {
      if (lifetime.disposed || actions.length === 0) return;
      const first = actions[0];
      if (first === undefined) return;
      const id = first.groupId ?? first.requestId;
      const since = deps.now();
      const existing = groups.get(id);
      const group: ActionGroup = existing ?? { id, records: [], done: new Map(), text };
      if (existing === undefined) groups.set(id, group);
      else if (text !== undefined) group.text = text;
      for (const action of actions) {
        group.records.push({ requestId: action.requestId, target: action.target, action: action.action, since });
      }
      retryAttempts = 0;
      clearRetry();
      armRetry();
    },
    release(requestIds) {
      if (lifetime.disposed || requestIds.length === 0) return;
      const dropping = new Set(requestIds);
      for (const [id, group] of [...groups]) {
        if (!group.records.some((record) => dropping.has(record.requestId))) continue;
        const kept = group.records.filter((record) => !dropping.has(record.requestId));
        if (kept.length === 0) {
          groups.delete(id);
          continue;
        }
        group.records.length = 0;
        group.records.push(...kept);
      }
      if (!hasOpen()) {
        retryAttempts = 0;
        clearRetry();
      }
    },
    reconcile,
    notifyFactChanged() {
      if (lifetime.disposed || factTimer !== null) return;
      retryAttempts = 0;
      factTimer = deps.after(FACT_DEBOUNCE_MS, () => {
        factTimer = null;
        void reconcile();
      });
    },
    dispose() {
      lifetime.dispose();
    },
  };
}

export interface MarketActionRuntimeSlot {
  current(): MarketActionRuntime | null;
  activate(runtime: MarketActionRuntime | null): void;
  release(requestIds: readonly string[]): void;
  dispose(): void;
}

export function createMarketActionRuntimeSlot(): MarketActionRuntimeSlot {
  let active: MarketActionRuntime | null = null;
  return {
    current: () => active,
    activate: (runtime) => {
      active = runtime;
    },
    release: (requestIds) => {
      active?.release(requestIds);
    },
    dispose: () => {
      active?.dispose();
      active = null;
    },
  };
}

const slot = createRuntimeSlot(createMarketActionRuntimeSlot());

export function installMarketActionRuntimeSlot(next: MarketActionRuntimeSlot): void {
  slot.install(next);
}

export function marketActionRuntime(): MarketActionRuntime | null {
  return slot.current().current();
}

export function releaseMarketActionRecords(requestIds: readonly string[]): void {
  slot.current().release(requestIds);
}

export interface MarketActionBoot {
  readonly add: MarketAddTaskModule;
  start(): () => void;
}

export function createMarketActionBoot(t?: Translate, clock: ClockTimerFns = systemTimers): MarketActionBoot {
  const activeSlot = slot.current();
  const refresh = (): void => {
    factChannel().refresh(MARKET_FACT);
    factChannel().refresh(MARKET_JOURNAL_FACT);
  };
  let runtime: MarketActionRuntime | null = null;
  const add = createMarketAddTask({
    reconcile: () => {
      void runtime?.reconcile();
    },
    toast: pushMarketToast,
    refresh,
    now: () => clock.now(),
  });
  const created = createMarketActionRuntime({
    query: async (requestId) => {
      const response = await fetchMarketAction(requestId);
      if (!response.ok) throw new Error(response.error.message);
      return response;
    },
    toast: pushMarketToast,
    refresh,
    after: (ms, run) => clock.setTimeout(run, ms),
    cancel: (id) => clock.clearTimeout(id),
    now: () => clock.now(),
    add,
  });
  runtime = created;
  return {
    add,
    start() {
      activeSlot.activate(created);
      const adoption = new AbortController();
      void fetchMarketJournal(adoption.signal)
        .then((response) => {
          if (!response.ok) return;
          const snapshot = response as unknown as MarketJournalSnapshot;
          const seed = adoptableAddOf(snapshot);
          const addTexts = seed === null || t === undefined ? undefined : addTaskTextsOf(seed, t);
          const adopted =
            seed !== null &&
            add.adopt({ ...seed, ...(addTexts === undefined ? {} : { texts: addTexts }) });
          const actions = adoptableActionsOf(
            snapshot,
            adopted && seed !== null ? new Set([seed.requestId]) : new Set(),
          );
          if (marketTransientFacts().pending === null) {
            for (const action of actions) {
              created.begin(
                [{ requestId: action.requestId, target: action.target, action: action.action }],
                t === undefined ? undefined : actionToastOf(action, t),
              );
            }
            const latest = actions[actions.length - 1];
            if (latest !== undefined) {
              setMarketPending({
                id: rowIdOfEntry(latest),
                action: latest.action,
                since: latest.since,
                requestId: latest.requestId,
                ...(latest.label === undefined ? {} : { label: latest.label }),
                ...(latest.pkg === undefined ? {} : { pkg: latest.pkg }),
              });
            }
          }
          if (adopted || actions.length > 0) void created.reconcile();
        })
        .catch(() => {
          created.notifyFactChanged();
        });
      const offFacts = [
        subscribeFactRevision(MARKET_FACT, () => created.notifyFactChanged()),
        subscribeFactRevision(MARKET_JOURNAL_FACT, () => created.notifyFactChanged()),
      ];
      void created.reconcile();
      return () => {
        adoption.abort();
        for (const off of offFacts) off();
        created.dispose();
        if (activeSlot.current() === created) activeSlot.activate(null);
      };
    },
  };
}
