import { longTaskIsLive, longTaskPollMs, type FactTransportMode } from '@dsh-workbench/shared';

import {
  LONG_TASKS_ROUTE,
  type ShellLongTaskRow,
  type ShellLongTasksPayload,
} from '@dsh-workbench/shared/contract/protocol/long-tasks';
import { requestResource } from './use-api-resource';
import { factTransportMode, subscribeFactTransportMode } from './fact-transport';
import { subscribeFactRevision } from './use-facts';
import { armTimer, cancelTimer, createSharedStore, createTimerSlot, type SharedStore } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';
import { useSharedValue } from '../runtime/use-shared-store';

const SSE_HEARTBEAT_MS = 30_000;

export interface ShellLongTasksState {
  readonly rows: readonly ShellLongTaskRow[];
  readonly ready: boolean;
  readonly failed: boolean;
  readonly at: number | null;
}

export interface ShellLongTasksRuntime {
  readonly store: SharedStore<ShellLongTasksState>;
  retry(): void;
  lastRow(unit: string, id: string): ShellLongTaskRow | undefined;
  dispose(): void;
}

const REMEMBERED_MAX = 32;

const INITIAL: ShellLongTasksState = { rows: [], ready: false, failed: false, at: null };

function rememberedKey(unit: string, id: string): string {
  return `${unit}\u0000${id}`;
}

export function createShellLongTasksRuntime(): ShellLongTasksRuntime {
  const remembered = new Map<string, { readonly row: ShellLongTaskRow; readonly at: number }>();
  let stopFacts: (() => void) | null = null;
  let stopMode: (() => void) | null = null;
  let stopVisibility: (() => void) | null = null;
  const timer = createTimerSlot();
  let mode: FactTransportMode | null = null;
  let seq = 0;
  let active = false;

  const tasksStore = createSharedStore<ShellLongTasksState>({
    initial: INITIAL,
    start: () => {
      active = true;
      begin();
    },
    stop: () => {
      active = false;
      halt();
    },
  });

  function remember(rows: readonly ShellLongTaskRow[]): void {
    const at = Date.now();
    for (const row of rows) remembered.set(rememberedKey(row.unit, row.id), { row, at });
    if (remembered.size <= REMEMBERED_MAX) return;
    const oldest = [...remembered.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [key] of oldest.slice(0, remembered.size - REMEMBERED_MAX)) remembered.delete(key);
  }

  function publish(next: ShellLongTasksState): void {
    remember(next.rows);
    tasksStore.set(next);
  }

  function setReadFailure(): void {
    publish({ ...tasksStore.get(), ready: true, failed: true });
  }

  function read(): void {
    const mine = (seq += 1);
    const flight = requestResource<ShellLongTasksPayload>(LONG_TASKS_ROUTE, {}, LONG_TASKS_ROUTE);
    void flight.task
      .then((response) => {
        if (mine !== seq) return;
        if (response.ok) {
          publish({ rows: response.runs, ready: true, failed: false, at: Date.now() });
          return;
        }
        setReadFailure();
      })
      .catch(() => {
        if (mine !== seq) return;
        setReadFailure();
      })
      .finally(flight.release);
  }

  function hidden(): boolean {
    return typeof document !== 'undefined' && document.hidden;
  }

  function every(): number {
    return mode === 'sse'
      ? SSE_HEARTBEAT_MS
      : longTaskPollMs(tasksStore.get().rows.some((row) => longTaskIsLive(row.status)));
  }

  function clearTimer(): void {
    cancelTimer(timer, (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  function schedule(): void {
    clearTimer();
    if (!active || hidden()) return;
    armTimer(timer, (fire, ms) => setTimeout(fire, ms), every(), tick);
  }

  function tick(): void {
    if (!active || hidden()) return;
    read();
    schedule();
  }

  function watchVisibility(): void {
    if (typeof document === 'undefined') return;
    const onChange = (): void => {
      if (document.hidden) {
        clearTimer();
        return;
      }
      read();
      schedule();
    };
    document.addEventListener('visibilitychange', onChange);
    stopVisibility = () => document.removeEventListener('visibilitychange', onChange);
  }

  function begin(): void {
    mode = factTransportMode();
    stopMode = subscribeFactTransportMode((next) => {
      mode = next;
      schedule();
    });
    stopFacts = subscribeFactRevision(LONG_TASKS_ROUTE, read);
    watchVisibility();
    read();
    schedule();
  }

  function halt(): void {
    clearTimer();
    stopFacts?.();
    stopMode?.();
    stopVisibility?.();
    stopFacts = null;
    stopMode = null;
    stopVisibility = null;
    mode = null;
  }

  return {
    store: tasksStore,
    retry: () => {
      if (!active) return;
      read();
      schedule();
    },
    lastRow: (unit, id) => remembered.get(rememberedKey(unit, id))?.row,
    dispose: () => {
      active = false;
      halt();
      tasksStore.reset();
      remembered.clear();
    },
  };
}

const slot = createRuntimeSlot(createShellLongTasksRuntime());

export function installShellLongTasksRuntime(runtime: ShellLongTasksRuntime): void {
  slot.install(runtime);
}

export function lastShellLongTaskRow(unit: string, id: string): ShellLongTaskRow | undefined {
  return slot.current().lastRow(unit, id);
}

export function useShellLongTasks(): readonly ShellLongTaskRow[] {
  return useSharedValue(slot.current().store).rows;
}

export function useShellLongTasksState(): ShellLongTasksState {
  return useSharedValue(slot.current().store);
}

export function retryShellLongTasks(): void {
  slot.current().retry();
}
