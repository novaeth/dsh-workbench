import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketAddTask, MarketAddTaskModule } from '../../rightbar/market-state/market-add-task';
import { marketWriteResultOf } from '../market-write-result';

const AddTaskContext = createContext<MarketAddTaskModule | null>(null);

export function AddTaskProvider({
  add,
  children,
}: {
  readonly add: MarketAddTaskModule;
  readonly children?: ReactNode;
}) {
  return createElement(AddTaskContext.Provider, { value: add }, children);
}

export function useAddTaskModule(): MarketAddTaskModule {
  const add = useContext(AddTaskContext);
  if (add === null) throw new Error('市场加任务模块未挂载');
  return add;
}

export function useAddTask(): MarketAddTask | null {
  const add = useAddTaskModule();
  return useSyncExternalStore(add.subscribe, add.current);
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
  readonly add: MarketAddTaskModule;
}): AddTaskEntry {
  const { add } = input;
  const task = useSyncExternalStore(add.subscribe, add.current);
  const requestId = task?.requestId ?? null;
  const { dialogOpen } = input;
  useEffect(() => {
    add.view(dialogOpen ? requestId : null);
    return () => add.view(null);
  }, [add, dialogOpen, requestId]);
  return {
    task,
    label: input.t(task === null ? 'panels.market.add.open' : 'panels.market.add.viewTask'),
    ...(task === null ? {} : { status: addTaskStatusOf(task) }),
    disabled: task !== null || input.busy,
  };
}
