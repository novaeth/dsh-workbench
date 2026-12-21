import { useEffect, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import {
  marketAddTask,
  subscribeMarketAddTask,
  viewMarketAddTask,
  type MarketAddTask,
} from '../../rightbar/market-state/market-action-runtime';

export function useAddTask(): MarketAddTask | null {
  return useSyncExternalStore(subscribeMarketAddTask, marketAddTask);
}

export interface AddTaskEntry {
  readonly task: MarketAddTask | null;
  readonly label: string;
  readonly status?: AddTaskStatus | undefined;
  readonly disabled: boolean;
}

export type AddTaskStatus = 'installing' | 'settled' | 'failed' | 'cancelled';

export function addTaskStatusOf(task: MarketAddTask): AddTaskStatus {
  if (task.phase === 'installing') return 'installing';
  if (task.phase === 'failed') return 'failed';
  const application = task.outcome?.change.application;
  if (application === 'failed') return 'failed';
  if (application === 'cancelled') return 'cancelled';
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
