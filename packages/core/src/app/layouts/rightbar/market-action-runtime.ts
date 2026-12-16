import type {
  ActivityEntry,
  MarketActionPayload,
  MarketJournalSnapshot,
} from '@dsh-workbench/shared/contract/protocol/market-activity';
import { MARKET_FACT, MARKET_JOURNAL_FACT } from '@dsh-workbench/shared/contract/facts';
import type {
  BundleChange,
  BundleInstalledPlugin,
  BundleModulePayload,
  BundleSupplyPayload,
} from '@/kernel/contract/bundle-install';
import type { InstallRoute } from '@/kernel/contract/market-index';
import { factChannel } from '@/shared/hooks/fact-transport';
import { subscribeFactRevision } from '@/shared/hooks/use-facts';
import { fetchMarketAction, fetchMarketJournal } from '@/shared/hooks/market-queries';
import {
  lateFailureOf,
  lateOf,
  type MarketAddTaskFailure,
  type MarketAddTaskLate,
} from './market-add-task-late';
import type { MarketRowAction } from './market-rows';
import type { ToastItem } from './market-toast';
import { marketTransientFacts, setMarketPending } from './market-transient-state';
import type { Pending } from './market-view-text';
import { subscribeSet } from './market-subscription';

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
}

export interface MarketAddTaskOutcome {
  readonly change: BundleChange;
  readonly module: BundleModulePayload;
  readonly supply: BundleSupplyPayload;
  readonly plugin?: BundleInstalledPlugin | undefined;
}

export type MarketAddTaskPhase = 'installing' | 'settled' | 'failed';

export interface MarketAddTask {
  readonly requestId: string;
  readonly spec: string;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly phase: MarketAddTaskPhase;
  readonly since: number;
  readonly outcome: MarketAddTaskOutcome | null;
  readonly failure: MarketAddTaskFailure | null;
  readonly late: MarketAddTaskLate | null;
}

export interface MarketAddTaskInput {
  readonly requestId: string;
  readonly spec: string;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
  readonly doneText: string;
  readonly failedText: string;
  readonly viewDoneText?: string | undefined;
}

export interface MarketAddTaskSeed {
  readonly requestId: string;
  readonly spec: string;
  readonly since: number;
  readonly registry?: string | undefined;
  readonly route?: InstallRoute | undefined;
  readonly pkg?: string | undefined;
}

export interface MarketActionSeed {
  readonly requestId: string;
  readonly target: string;
  readonly action: MarketRowAction;
  readonly since: number;
  readonly label?: string | undefined;
  readonly pkg?: string | undefined;
}

export interface MarketActionRuntime {
  begin(actions: readonly MarketActionBegin[], text?: string | undefined): void;
  release(requestIds: readonly string[]): void;
  reconcile(): Promise<void>;
  notifyFactChanged(): void;
  dispose(): void;
  beginAdd(input: MarketAddTaskInput): boolean;
  adoptAdd(input: MarketAddTaskSeed): boolean;
  settleAdd(requestId: string, outcome: MarketAddTaskOutcome): void;
  failAdd(requestId: string, failure: MarketAddTaskFailure): void;
  markAddUnresponsive(requestId: string): void;
  clearAdd(): void;
  viewAdd(requestId: string | null): void;
  addTask(): MarketAddTask | null;
  subscribeAdd(listener: () => void): () => void;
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
  let disposed = false;
  let addTask: MarketAddTask | null = null;
  let addTexts: { readonly done: string; readonly failed: string; readonly viewDone: string } | null = null;
  let addViewing = false;
  const addListeners = new Set<() => void>();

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
    return workItems().length > 0 || (addTask !== null && addTask.phase === 'installing');
  }

  function armRetry(): void {
    if (disposed || retryTimer !== null || !hasWork() || retryAttempts >= RETRY_MS.length) return;
    const step = Math.min(retryAttempts, RETRY_MS.length - 1);
    retryAttempts += 1;
    retryTimer = deps.after(RETRY_MS[step] ?? 15_000, () => {
      retryTimer = null;
      void reconcile();
    });
  }

  function notifyAdd(): void {
    for (const listener of [...addListeners]) listener();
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
      label: addTask.spec,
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
    if (addViewing) {
      if (phase === 'settled') deps.toast(texts.viewDone);
      return;
    }
    deps.toast(phase === 'settled' ? texts.done : texts.failed);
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
    if (disposed || running) return;
    const work = workItems();
    const addRequestId = addTask !== null && addTask.phase === 'installing' ? addTask.requestId : null;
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
      if (disposed) return;
      for (const { item, outcome } of results) {
        if (outcome.kind === 'unreadable') unreadable = true;
        if (outcome.kind === 'unknown') item.group.done.set(item.record.requestId, 'unknown');
        else if (outcome.kind === 'settled') item.group.done.set(item.record.requestId, outcome.succeeded ? 'success' : 'failure');
      }
      for (const group of [...groups.values()]) {
        if (group.records.some((record) => !group.done.has(record.requestId))) continue;
        finish(group);
      }
      if (addResult !== null) {
        if (!addResult.ok) {
          unreadable = true;
        } else {
          const outcome = outcomeOf(addResult.payload);
          if (outcome.kind === 'unknown') {
            clearAddInternal();
            deps.refresh();
          } else if (outcome.kind === 'settled') {
            if (outcome.succeeded) finishAdd('settled', null, null, lateOf(addResult.payload));
            else finishAdd('failed', null, lateFailureOf(addResult.payload), null);
          }
        }
      }
    } finally {
      running = false;
      if (disposed) {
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

  return {
    begin(actions, text) {
      if (disposed || actions.length === 0) return;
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
      if (disposed || requestIds.length === 0) return;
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
    beginAdd(input) {
      if (disposed || addTask !== null) return false;
      addTexts = {
        done: input.doneText,
        failed: input.failedText,
        viewDone: input.viewDoneText ?? input.doneText,
      };
      addViewing = false;
      const extra: { registry?: string; route?: InstallRoute; pkg?: string } = {};
      if (input.registry !== undefined) extra.registry = input.registry;
      if (input.route !== undefined) extra.route = input.route;
      if (input.pkg !== undefined) extra.pkg = input.pkg;
      setAddTask({
        requestId: input.requestId,
        spec: input.spec,
        ...extra,
        phase: 'installing',
        since: deps.now(),
        outcome: null,
        failure: null,
        late: null,
      });
      holdAddPending();
      return true;
    },
    adoptAdd(input) {
      if (disposed || addTask !== null) return false;
      addTexts = null;
      addViewing = false;
      const extra: { registry?: string; route?: InstallRoute; pkg?: string } = {};
      if (input.registry !== undefined) extra.registry = input.registry;
      if (input.route !== undefined) extra.route = input.route;
      if (input.pkg !== undefined) extra.pkg = input.pkg;
      setAddTask({
        requestId: input.requestId,
        spec: input.spec,
        ...extra,
        phase: 'installing',
        since: input.since,
        outcome: null,
        failure: null,
        late: null,
      });
      holdAddPending();
      return true;
    },
    settleAdd(requestId, outcome) {
      if (addTask === null || addTask.requestId !== requestId || addTask.phase !== 'installing') return;
      finishAdd('settled', outcome, null, null);
    },
    failAdd(requestId, failure) {
      if (addTask === null || addTask.requestId !== requestId || addTask.phase !== 'installing') return;
      finishAdd('failed', null, failure, null);
    },
    markAddUnresponsive(requestId) {
      if (disposed || addTask === null || addTask.requestId !== requestId) return;
      void reconcile();
    },
    clearAdd() {
      clearAddInternal();
    },
    viewAdd(requestId) {
      addViewing = requestId !== null && addTask !== null && addTask.requestId === requestId;
    },
    addTask() {
      return addTask;
    },
    subscribeAdd(listener) {
      addListeners.add(listener);
      return () => {
        addListeners.delete(listener);
      };
    },
    reconcile,
    notifyFactChanged() {
      if (disposed || factTimer !== null) return;
      retryAttempts = 0;
      factTimer = deps.after(FACT_DEBOUNCE_MS, () => {
        factTimer = null;
        void reconcile();
      });
    },
    dispose() {
      disposed = true;
      groups.clear();
      addTexts = null;
      addViewing = false;
      setAddTask(null);
      clearRetry();
      if (factTimer !== null) {
        deps.cancel(factTimer);
        factTimer = null;
      }
    },
  };
}

export function adoptableAddOf(snapshot: MarketJournalSnapshot): MarketAddTaskSeed | null {
  const active = snapshot.activity
    .filter(
      (entry) =>
        (entry.status === 'queued' || entry.status === 'working' || entry.status === 'awaiting-landing') &&
        (entry.kind === 'installing' || entry.kind === 'installing-deps') &&
        entry.target.startsWith('spec:'),
    )
    .sort((left, right) => right.startedAt - left.startedAt);
  const entry = active[0];
  if (entry === undefined) return null;
  const spec = entry.target.slice('spec:'.length).trim();
  if (spec === '') return null;
  return { requestId: entry.requestId, spec, since: entry.startedAt };
}

function actionOfEntry(entry: ActivityEntry): MarketRowAction | undefined {
  if (entry.kind === 'installing' || entry.kind === 'installing-deps') return 'install';
  if (entry.kind === 'updating') {
    if (entry.target === 'workbench:self') return 'update-workbench';
    return entry.target.startsWith('plugin:') ? 'update-plugin' : 'update';
  }
  if (entry.kind === 'updating-deps') {
    return entry.target.startsWith('shared:') ? 'update-dependency' : 'update';
  }
  if (entry.kind === 'removing') {
    return entry.target.startsWith('plugin:') ? 'uninstall-plugin' : 'uninstall';
  }
  if (entry.kind === 'migrating') return 'migrate-workbench';
  if (entry.kind === 'dismissing') return 'dismiss-followup';
  return undefined;
}

function rowIdOfTarget(target: string): string {
  return target.startsWith('unit:') ? target.slice('unit:'.length) : target;
}

export function adoptableActionsOf(
  snapshot: MarketJournalSnapshot,
  skip: ReadonlySet<string> = new Set(),
): readonly MarketActionSeed[] {
  return snapshot.activity
    .filter((entry) => {
      if (skip.has(entry.requestId)) return false;
      if (
        (entry.kind === 'installing' || entry.kind === 'installing-deps') &&
        entry.target.startsWith('spec:')
      ) {
        return false;
      }
      return entry.status === 'queued' || entry.status === 'working' || entry.status === 'awaiting-landing';
    })
    .sort((left, right) => left.startedAt - right.startedAt)
    .flatMap((entry): MarketActionSeed[] => {
      const action = actionOfEntry(entry);
      if (action === undefined) return [];
      return [
        {
          requestId: entry.requestId,
          target: entry.target,
          action,
          since: entry.startedAt,
          ...(entry.label === undefined ? {} : { label: entry.label }),
          ...(entry.target.startsWith('plugin:')
            ? { pkg: entry.target.slice('plugin:'.length) }
            : {}),
        },
      ];
    });
}

let active: MarketActionRuntime | null = null;

export function marketActionRuntime(): MarketActionRuntime | null {
  return active;
}

export function releaseMarketActionRecords(requestIds: readonly string[]): void {
  active?.release(requestIds);
}

export function marketAddTask(): MarketAddTask | null {
  return active?.addTask() ?? null;
}

export function subscribeMarketAddTask(listener: () => void): () => void {
  return active?.subscribeAdd(listener) ?? ((): void => undefined);
}

export function beginMarketAddTask(input: MarketAddTaskInput): boolean {
  return active?.beginAdd(input) ?? false;
}

export function settleMarketAddTask(requestId: string, outcome: MarketAddTaskOutcome): void {
  active?.settleAdd(requestId, outcome);
}

export function failMarketAddTask(requestId: string, failure: MarketAddTaskFailure): void {
  active?.failAdd(requestId, failure);
}

export function markMarketAddTaskUnresponsive(requestId: string): void {
  active?.markAddUnresponsive(requestId);
}

export function clearMarketAddTask(): void {
  active?.clearAdd();
}

export function viewMarketAddTask(requestId: string | null): void {
  active?.viewAdd(requestId);
}

export function startMarketActionRuntime(): () => void {
  const runtime = createMarketActionRuntime({
    query: async (requestId) => {
      const response = await fetchMarketAction(requestId);
      if (!response.ok) throw new Error(response.error.message);
      return response;
    },
    toast: pushMarketToast,
    refresh: () => {
      factChannel.refresh(MARKET_FACT);
      factChannel.refresh(MARKET_JOURNAL_FACT);
    },
    after: (ms, run) => globalThis.setTimeout(run, ms),
    cancel: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
    now: () => Date.now(),
  });
  active = runtime;
  const adoption = new AbortController();
  void fetchMarketJournal(adoption.signal)
    .then((response) => {
      if (!response.ok) return;
      const snapshot = response as unknown as MarketJournalSnapshot;
      const seed = adoptableAddOf(snapshot);
      const adopted = seed !== null && runtime.adoptAdd(seed);
      const actions = adoptableActionsOf(
        snapshot,
        adopted && seed !== null ? new Set([seed.requestId]) : new Set(),
      );
      if (marketTransientFacts().pending === null) {
        for (const action of actions) {
          runtime.begin(
            [{ requestId: action.requestId, target: action.target, action: action.action }],
            undefined,
          );
        }
        const latest = actions[actions.length - 1];
        if (latest !== undefined) {
          setMarketPending({
            id: rowIdOfTarget(latest.target),
            action: latest.action,
            since: latest.since,
            requestId: latest.requestId,
            ...(latest.label === undefined ? {} : { label: latest.label }),
            ...(latest.pkg === undefined ? {} : { pkg: latest.pkg }),
          });
        }
      }
      if (adopted || actions.length > 0) void runtime.reconcile();
    })
    .catch(() => undefined);
  const offFacts = [
    subscribeFactRevision(MARKET_FACT, () => runtime.notifyFactChanged()),
    subscribeFactRevision(MARKET_JOURNAL_FACT, () => runtime.notifyFactChanged()),
  ];
  void runtime.reconcile();
  return () => {
    adoption.abort();
    for (const off of offFacts) off();
    runtime.dispose();
    if (active === runtime) active = null;
  };
}

let toastSeq = 0;
let toastQueue: readonly ToastItem[] = [];
const toastListeners = new Set<() => void>();

function emitToasts(): void {
  for (const listener of [...toastListeners]) listener();
}

export function marketToasts(): readonly ToastItem[] {
  return toastQueue;
}

export function subscribeMarketToasts(listener: () => void): () => void {
  return subscribeSet(toastListeners, listener);
}

export function pushMarketToast(text: string): void {
  toastSeq += 1;
  toastQueue = [...toastQueue, { id: toastSeq, text }];
  emitToasts();
}

export function dequeueMarketToast(): void {
  if (toastQueue.length === 0) return;
  toastQueue = toastQueue.slice(1);
  emitToasts();
}
