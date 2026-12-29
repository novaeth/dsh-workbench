import { useEffect, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import {
  marketAddTask,
  subscribeMarketAddTask,
  viewMarketAddTask,
  type MarketAddTask,
} from '../../rightbar/market-state/market-add-task';
import { marketWriteResultOf } from '../market-write-result';

export function useAddTask(): MarketAddTask | null {
  return useSyncExternalStore(subscribeMarketAddTask, marketAddTask);
}

export interface AddTaskEntry {
  readonly task: MarketAddTask | null;
  readonly label: string;
  readonly status?: AddTaskStatus | undefined;
  readonly disabled: boolean;
}

export type AddTaskStatus = 'installing' | 'settled' | 'partial' | 'failed' | 'cancelled' | 'overridden';

export function addTaskStatusOf(task: MarketAddTask): AddTaskStatus {
  if (task.phase === 'installing') return 'installing';
  if (task.phase === 'failed') return 'failed';
  const outcome = task.outcome ?? null;
  if (outcome !== null) {
    const kind = marketWriteResultOf(outcome.change, outcome.supply.state).kind;
    if (kind === 'failed') return 'failed';
    if (kind === 'cancelled') return 'cancelled';
    if (kind === 'overridden') return 'overridden';
    if (kind === 'partial') return 'partial';
  }
  return 'settled';
}

export function useAddTaskEntry(input: {
  readonly t: Translate;
  readonly busy: boolean;
  readonly dialogOpen: boolean;
}): AddTaskEntry {
  const task = useAddTask();
  const requestId = task?.requestId ?? null;
  const { dialogOpen } = input;
  useEffect(() => {
    viewMarketAddTask(dialogOpen ? requestId : null);
    return () => viewMarketAddTask(null);
  }, [dialogOpen, requestId]);
  return {
    task,
    label: input.t(task === null ? 'panels.market.add.open' : 'panels.market.add.viewTask'),
    ...(task === null ? {} : { status: addTaskStatusOf(task) }),
    disabled: task !== null || input.busy,
  };
}
