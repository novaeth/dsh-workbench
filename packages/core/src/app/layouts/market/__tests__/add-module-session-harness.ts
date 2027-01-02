import { createManualTimers } from '@dsh-workbench/shared/testing';
export { deferredOf as deferred } from '@dsh-workbench/shared/testing';
import type { ApiResponse, Translate, WriteOutcome } from '@dsh-workbench/shared';
import type {
  BundleInspectionPayload,
  BundleRegistriesPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import type { MarketAddTaskInput, MarketAddTaskOutcome } from '../market-detail/market-add-task-types';
import type { MarketAddTask } from '../market-detail/market-add-task-types';
import type { MarketAddTaskFailure } from '../market-detail/market-add-task-late';
import type {
  AddModuleClock,
  AddModuleLedger,
  AddModuleSessionDeps,
  AddModuleTexts,
} from '../add/add-module-session-types';
import type { RegistryPrefs } from '../add/add-module-registry-prefs';

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
export interface FakeClock {
  readonly clock: AddModuleClock;
  now(): number;
  advance(ms: number): void;
  pending(): number;
}

export function fakeClock(): FakeClock {
  const timers = createManualTimers();
  return {
    clock: { now: timers.now, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout },
    now: timers.now,
    advance: timers.advance,
    pending: timers.pending,
  };
}

export interface AddModuleHarnessOverrides extends Omit<Partial<AddModuleSessionDeps>, 'ledger'> {
  readonly ledger?: Partial<AddModuleLedger> | undefined;
}

export function addModuleHarness(overrides: AddModuleHarnessOverrides = {}) {
  const clock = fakeClock();
  const prefs: { choice: RegistryPrefs['choice']; custom: string } = {
    choice: { kind: 'default', value: '' },
    custom: '',
  };
  const texts: AddModuleTexts = {
    failed: 'write failed',
    inspectTimeout: 'inspection timeout',
    inspectFailed: 'inspection failed',
  };
  const calls = {
    inspections: [] as Array<{ readonly spec: string; readonly registry: string | undefined }>,
    registries: 0,
  };
  const writes: Array<Record<string, unknown>> = [];
  const begun: MarketAddTaskInput[] = [];
  const settled: Array<{ readonly requestId: string; readonly outcome: MarketAddTaskOutcome }> = [];
  const failed: Array<{ readonly requestId: string; readonly failure: MarketAddTaskFailure }> = [];
  const actionFailures: Array<{ readonly requestId: string; readonly failure: MarketAddTaskFailure | null }> = [];
  const unresponsive: string[] = [];
  const recovered: Array<{ readonly requestId: string; readonly supply: unknown }> = [];
  const installed: Array<'installed' | 'removed' | undefined> = [];
  const dropped: string[] = [];
  const taskListeners = new Set<() => void>();
  let task: MarketAddTask | null = null;
  const setTask = (next: MarketAddTask | null): void => {
    task = next;
    for (const listener of [...taskListeners]) listener();
  };
  let requestSeq = 0;
  const defaultTranslate = ((key: string, params?: Readonly<Record<string, string>>) =>
    params === undefined
      ? key
      : `${key}:${Object.entries(params)
          .map(([name, value]) => `${name}=${value}`)
          .join(',')}`) as Translate;
  const deps: AddModuleSessionDeps = {
    ...(overrides.preset === undefined ? {} : { preset: overrides.preset }),
    readInspection: (spec, registry) => {
      calls.inspections.push({ spec, registry });
      const read = overrides.readInspection;
      if (read !== undefined) return read(spec, registry);
      return Promise.resolve<ApiResponse<BundleInspectionPayload>>({
        ok: false,
        error: { code: 'test', message: 'no inspection' },
      });
    },
    readRegistries: () => {
      calls.registries += 1;
      const read = overrides.readRegistries;
      if (read !== undefined) return read();
      return Promise.resolve<ApiResponse<BundleRegistriesPayload>>({
        ok: true,
        available: true,
        registries: { registry: null, fallbackRegistries: [], resolved: null },
      });
    },
    write: (body) => {
      writes.push(body);
      const write = overrides.write;
      if (write !== undefined) return write(body);
      return Promise.resolve<WriteOutcome<unknown>>({ ok: true, value: undefined });
    },
    registryPrefs:
      overrides.registryPrefs ?? {
        read: () => ({ choice: prefs.choice, custom: prefs.custom }),
        writeChoice: (choice) => {
          prefs.choice = choice;
        },
        writeCustom: (value) => {
          prefs.custom = value;
        },
      },
    ledger: {
      begin: (input) => {
        begun.push(input);
        const started = overrides.ledger?.begin?.(input) ?? true;
        if (started) {
          setTask({
            requestId: input.requestId,
            spec: input.spec,
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.registry === undefined ? {} : { registry: input.registry }),
            ...(input.route === undefined ? {} : { route: input.route }),
            ...(input.pkg === undefined ? {} : { pkg: input.pkg }),
            phase: 'installing',
            since: 0,
            outcome: null,
            failure: null,
            actionFailure: null,
            late: null,
          });
        }
        return started;
      },
      settle: (requestId, outcome) => {
        settled.push({ requestId, outcome });
        overrides.ledger?.settle?.(requestId, outcome);
        if (task === null || task.requestId !== requestId || task.phase !== 'installing') return;
        setTask({ ...task, phase: 'settled', outcome, failure: null, late: null });
      },
      fail: (requestId, failure) => {
        failed.push({ requestId, failure });
        overrides.ledger?.fail?.(requestId, failure);
        if (task === null || task.requestId !== requestId || task.phase !== 'installing') return;
        setTask({ ...task, phase: 'failed', outcome: null, failure, late: null });
      },
      actionFailure: (requestId, failure) => {
        actionFailures.push({ requestId, failure });
        overrides.ledger?.actionFailure?.(requestId, failure);
        if (task === null || task.requestId !== requestId) return;
        setTask({ ...task, actionFailure: failure });
      },
      unresponsive: (requestId) => {
        unresponsive.push(requestId);
        overrides.ledger?.unresponsive?.(requestId);
      },
      recoverSupply: (requestId, supply) => {
        recovered.push({ requestId, supply });
        overrides.ledger?.recoverSupply?.(requestId, supply);
        if (task === null || task.requestId !== requestId || task.phase !== 'settled' || task.outcome === null) return;
        setTask({ ...task, outcome: { ...task.outcome, supply } });
      },
      current: () => overrides.ledger?.current?.() ?? task,
      subscribe: (listener) => {
        if (overrides.ledger?.subscribe !== undefined) return overrides.ledger.subscribe(listener);
        taskListeners.add(listener);
        return () => {
          taskListeners.delete(listener);
        };
      },
    },
    onInstalled: (kind) => {
      installed.push(kind);
      overrides.onInstalled?.(kind);
    },
    dropCapabilityConclusion: (unit) => {
      dropped.push(unit);
      overrides.dropCapabilityConclusion?.(unit);
    },
    translate: overrides.translate ?? (() => defaultTranslate),
    texts: overrides.texts ?? (() => texts),
    newRequestId:
      overrides.newRequestId ??
      (() => {
        requestSeq += 1;
        return `req-${String(requestSeq)}`;
      }),
    clock: overrides.clock ?? clock.clock,
  };
  return {
    deps,
    clock,
    texts,
    prefs,
    calls,
    writes,
    begun,
    settled,
    failed,
    actionFailures,
    unresponsive,
    recovered,
    installed,
    dropped,
    task: () => task,
    seedTask: (next: MarketAddTask): void => setTask(next),
  };
}
