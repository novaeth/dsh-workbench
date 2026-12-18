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
  readonly status?: 'installing' | 'settled' | 'failed' | undefined;
  readonly disabled: boolean;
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
    ...(task === null ? {} : { status: task.phase }),
    disabled: task !== null || input.busy,
  };
}
