import type { ShellResult } from '../shell/shell.js';
import type { ProcessChild, SpawnExit } from './exec.js';

export function abortedResult(): ShellResult {
  return {
    exitCode: null,
    timedOut: false,
    aborted: true,
    stdout: '',
    stderr: '',
    truncated: false,
    stalled: false,
  };
}

export function killTreeOf(child: ProcessChild, signal: string): void {
  if (child.killTree !== undefined) {
    child.killTree(signal);
    return;
  }
  child.kill(signal);
}

export function errorHookOf(
  failureOf: () => Error | undefined,
  errorListeners: Set<(error: Error) => void>,
): (listener: (error: Error) => void) => () => void {
  return (listener) => {
    const failure = failureOf();
    if (failure !== undefined) {
      listener(failure);
      return () => {};
    }
    errorListeners.add(listener);
    return () => errorListeners.delete(listener);
  };
}

export function killHookOf(child: ProcessChild): (signal?: string) => void {
  return (signal) => killTreeOf(child, signal ?? 'SIGTERM');
}

export interface ChildLifecycleHooks {
  readonly warn: (error: Error) => void;
}

export interface ChildLifecycle {
  exit(): Promise<SpawnExit>;
  onExit(listener: (event: SpawnExit) => void): () => void;
  onError(hook: (error: Error) => void): () => void;
  kill(signal?: string): void;
  errorOf(): Error | undefined;
}

export function childLifecycleOf(child: ProcessChild, hooks: ChildLifecycleHooks): ChildLifecycle {
  const errorListeners = new Set<(error: Error) => void>();
  const exitListeners = new Set<(event: SpawnExit) => void>();
  let failure: Error | undefined;
  let settled: SpawnExit | undefined;
  const settleExit = (event: SpawnExit): void => {
    if (settled !== undefined) return;
    settled = event;
    for (const listener of exitListeners) listener(event);
  };
  child.onExit((event) => settleExit(event));
  child.onError((error) => {
    failure = error;
    settleExit({ code: null, signal: null });
    if (errorListeners.size === 0) {
      hooks.warn(error);
      return;
    }
    for (const listener of errorListeners) listener(error);
  });
  return {
    exit: () =>
      settled === undefined
        ? new Promise<SpawnExit>((resolve) => {
            exitListeners.add(resolve);
          })
        : Promise.resolve(settled),
    onExit(listener) {
      if (settled !== undefined) {
        listener(settled);
        return () => {};
      }
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
    onError: errorHookOf(() => failure, errorListeners),
    kill: killHookOf(child),
    errorOf: () => failure,
  };
}
