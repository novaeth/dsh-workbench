import { useSyncExternalStore } from 'react';
import { longTaskIsLive, longTaskPollMs, type FactTransportMode } from '@dsh-workbench/shared';

import {
  LONG_TASKS_ROUTE,
  type ShellLongTaskRow,
  type ShellLongTasksPayload,
} from '@dsh-workbench/shared/contract/protocol/long-tasks';
import { requestResource } from './use-api-resource';
import { factTransportMode, subscribeFactTransportMode } from './fact-transport';
import { subscribeFactRevision } from './use-facts';
import { armTimer, cancelTimer, createListeners, createTimerSlot } from '@/kernel/client/store-kit';

const SSE_HEARTBEAT_MS = 30_000;

export interface ShellLongTasksState {
  readonly rows: readonly ShellLongTaskRow[];
  readonly ready: boolean;
  readonly failed: boolean;
  readonly at: number | null;
}

const REMEMBERED_MAX = 32;

const REMEMBERED = new Map<string, { readonly row: ShellLongTaskRow; readonly at: number }>();

function rememberedKey(unit: string, id: string): string {
  return `${unit}\u0000${id}`;
}

function remember(rows: readonly ShellLongTaskRow[]): void {
  const at = Date.now();
  for (const row of rows) REMEMBERED.set(rememberedKey(row.unit, row.id), { row, at });
  if (REMEMBERED.size <= REMEMBERED_MAX) return;
  const oldest = [...REMEMBERED.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [key] of oldest.slice(0, REMEMBERED.size - REMEMBERED_MAX)) REMEMBERED.delete(key);
}

export function lastShellLongTaskRow(unit: string, id: string): ShellLongTaskRow | undefined {
  return REMEMBERED.get(rememberedKey(unit, id))?.row;
}

let state: ShellLongTasksState = { rows: [], ready: false, failed: false, at: null };
let stopFacts: (() => void) | null = null;
let stopMode: (() => void) | null = null;
let stopVisibility: (() => void) | null = null;
const timer = createTimerSlot();
let mode: FactTransportMode | null = null;
let seq = 0;

const listeners = createListeners();
let watchers = 0;

function publish(next: ShellLongTasksState): void {
  state = next;
  remember(next.rows);
  listeners.notify();
}

function setReadFailure(): void {
  publish({ ...state, ready: true, failed: true });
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
    : longTaskPollMs(state.rows.some((row) => longTaskIsLive(row.status)));
}

function clearTimer(): void {
  cancelTimer(timer, (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
}

function schedule(): void {
  clearTimer();
  if (watchers === 0 || hidden()) return;
  armTimer(timer, (fire, ms) => setTimeout(fire, ms), every(), tick);
}

function tick(): void {
  if (watchers === 0 || hidden()) return;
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

function start(): void {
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

function stop(): void {
  clearTimer();
  stopFacts?.();
  stopMode?.();
  stopVisibility?.();
  stopFacts = null;
  stopMode = null;
  stopVisibility = null;
  mode = null;
}

function subscribe(listener: () => void): () => void {
  watchers += 1;
  const stopListening = listeners.subscribe(listener);
  if (watchers === 1) start();
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    stopListening();
    watchers -= 1;
    if (watchers === 0) stop();
  };
}

function snapshot(): readonly ShellLongTaskRow[] {
  return state.rows;
}

function stateSnapshot(): ShellLongTasksState {
  return state;
}

export function useShellLongTasks(): readonly ShellLongTaskRow[] {
  return useSyncExternalStore(subscribe, snapshot);
}

export function useShellLongTasksState(): ShellLongTasksState {
  return useSyncExternalStore(subscribe, stateSnapshot);
}

export function retryShellLongTasks(): void {
  if (watchers === 0) return;
  read();
  schedule();
}
