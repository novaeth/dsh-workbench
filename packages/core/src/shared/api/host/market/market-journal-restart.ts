import { targetKindOf } from '@dsh-workbench/shared/host-internal/supply';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import type { ActivityEntry, RestartRequired } from '@dsh-workbench/shared/contract/protocol/market-activity';
import { isWorkbenchTarget } from '@dsh-workbench/shared/contract/protocol/market-activity';

export interface RestartRequiredInput {
  readonly target: string;
  readonly kind: 'module' | 'plugin' | 'shared';
  readonly requestId: string;
  readonly reason: 'applied' | 'interrupted' | 'unknown';
  readonly version?: string;
  readonly beforeVersion?: string;
  readonly since?: number;
}

export function restartKindOf(target: string): 'module' | 'plugin' | 'shared' {
  const kind = targetKindOf(target);
  return kind === 'plugin' || kind === 'shared' ? kind : 'module';
}

export interface RestartBookDeps {
  bump(): void;
}

export interface RestartBook {
  list(): readonly RestartRequired[];
  replace(restart: readonly RestartRequired[]): void;
  update(change: (restart: readonly RestartRequired[]) => RestartRequired[]): void;
  restartRequired(input: RestartRequiredInput): void;
  interrupt(activity: readonly ActivityEntry[]): void;
  clearTarget(target: string): void;
}

export function createRestartBook(deps: RestartBookDeps): RestartBook {
  let restart: RestartRequired[] = [];

  return {
    list: () => restart,
    replace(saved) {
      restart = [...saved];
    },
    update(change) {
      restart = change(restart);
    },
    restartRequired(input) {
      if (restart.some((record) => record.target === input.target)) return;
      restart = [
        ...restart,
        {
          target: input.target,
          kind: input.kind,
          state: 'pending',
          requestId: input.requestId,
          reason: input.reason,
          since: input.since ?? now(),
          ...(input.version === undefined ? {} : { version: input.version }),
          ...(input.beforeVersion === undefined ? {} : { beforeVersion: input.beforeVersion }),
        },
      ];
      deps.bump();
    },
    interrupt(activity) {
      const adding: RestartRequired[] = [];
      for (const entry of activity) {
        if (entry.status !== 'awaiting-landing' || entry.kind === 'removing' || isWorkbenchTarget(entry.target)) continue;
        if (restart.some((record) => record.target === entry.target)) continue;
        if (adding.some((record) => record.target === entry.target)) continue;
        adding.push({
          target: entry.target,
          kind: restartKindOf(entry.target),
          state: 'confirming',
          since: entry.startedAt,
          requestId: entry.requestId,
          reason: 'interrupted',
          ...(entry.version === undefined ? {} : { version: entry.version }),
          ...(entry.beforeVersion === undefined ? {} : { beforeVersion: entry.beforeVersion }),
        });
      }
      restart = [...restart, ...adding].map((record) =>
        record.state === 'pending' ? { ...record, state: 'confirming' } : record,
      );
    },
    clearTarget(target) {
      restart = restart.filter((record) => record.target !== target);
    },
  };
}
