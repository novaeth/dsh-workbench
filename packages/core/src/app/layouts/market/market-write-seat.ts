import { optionalOf } from '@dsh-workbench/shared';
import type { InstallFailure, Translate, WriteOutcome } from '@dsh-workbench/shared';
import type { MarketAddTaskFailure } from '../rightbar/market-detail/market-add-task-late';
import type { MarketFailure, MarketRowAction } from '../rightbar/market-rows/market-row-types';

export type WriteFailure = Extract<WriteOutcome<unknown>, { readonly ok: false }>;

export interface MarketWriteSeat {
  readonly message: string;
  readonly detail?: string | undefined;
  readonly failure?: InstallFailure | undefined;
  readonly pendingBuilds?: readonly string[] | undefined;
}

export type FailedSeat = { readonly transport: true } | ({ readonly transport: false } & MarketWriteSeat);

export function failedMessageOf(t: Translate, reason: string): string {
  return t('panels.market.failed', { reason });
}

export function reasonSeatOf(t: Translate, reason: string): MarketWriteSeat {
  return { message: failedMessageOf(t, reason) };
}

export function networkSeatOf(t: Translate): MarketWriteSeat {
  return reasonSeatOf(t, t('panels.market.add.failureNetwork'));
}

export function failedSeatOf(outcome: WriteFailure, t: Translate): FailedSeat {
  if (outcome.origin === 'transport') return { transport: true };
  return {
    transport: false,
    message: failedMessageOf(t, outcome.message),
    ...optionalOf('detail', outcome.detail),
    ...optionalOf('failure', outcome.failure),
    ...optionalOf('pendingBuilds', outcome.pendingBuilds),
  };
}

export function addTaskFailureOf(seat: MarketWriteSeat): MarketAddTaskFailure {
  return {
    message: seat.message,
    ...optionalOf('detail', seat.detail),
    ...optionalOf('installFailure', seat.failure),
    ...optionalOf('pendingBuilds', seat.pendingBuilds),
  };
}

export interface MarketFailureExtra {
  readonly id: string;
  readonly action?: MarketRowAction | undefined;
  readonly retry?: MarketRowAction | undefined;
  readonly requestId?: string | undefined;
}

export function marketFailureOf(seat: MarketWriteSeat, extra: MarketFailureExtra): MarketFailure {
  return {
    id: extra.id,
    message: seat.message,
    ...optionalOf('action', extra.action),
    ...optionalOf('retry', extra.retry),
    ...optionalOf('requestId', extra.requestId),
    ...optionalOf('detail', seat.detail),
    ...optionalOf('failure', seat.failure),
    ...optionalOf('pendingBuilds', seat.pendingBuilds),
  };
}

export interface SecondaryWritePlan {
  readonly taskId: string | null;
  readonly translate: () => Translate;
  readonly flag: (on: boolean) => void;
  readonly clear: (taskId: string) => void;
  readonly publish: () => void;
  readonly write: () => Promise<WriteOutcome<unknown>>;
  readonly failed: (taskId: string, outcome: WriteFailure) => void;
  readonly done: (taskId: string | null, value: unknown) => void;
  readonly unreachable: (taskId: string, seat: MarketWriteSeat) => void;
}

export function secondaryWriteOf(plan: SecondaryWritePlan): void {
  const { taskId } = plan;
  plan.flag(true);
  if (taskId !== null) plan.clear(taskId);
  plan.publish();
  void plan.write().then(
    (outcome) => {
      plan.flag(false);
      if (!outcome.ok) {
        if (taskId !== null) plan.failed(taskId, outcome);
      } else {
        plan.done(taskId, outcome.value);
      }
      plan.publish();
    },
    () => {
      plan.flag(false);
      if (taskId !== null) plan.unreachable(taskId, networkSeatOf(plan.translate()));
      plan.publish();
    },
  );
}