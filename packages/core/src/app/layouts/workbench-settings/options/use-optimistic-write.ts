import { useState } from 'react';
import { optimisticAfter, optimisticStart, optimisticValueOf } from './optimistic-write';
import type { OptimisticState } from './optimistic-write';

export interface OptimisticSendResult<T> {
  readonly ok: boolean;
  readonly confirmed?: T | undefined;
}

export interface OptimisticWriteOptions<T> {
  readonly stored: T;
  readonly send: (value: T) => Promise<OptimisticSendResult<T>>;
  readonly onConfirmed?: ((value: T | undefined) => void) | undefined;
}

export interface OptimisticWriteHandle<T> {
  readonly value: T;
  choose(value: T): void;
}

export function useOptimisticWrite<T>(options: OptimisticWriteOptions<T>): OptimisticWriteHandle<T> {
  const { stored, send, onConfirmed } = options;
  const [state, setState] = useState<OptimisticState<T>>(() => optimisticStart<T>());
  const choose = (value: T): void => {
    setState((current) => optimisticAfter(current, { kind: 'choose', value }));
    void send(value).then((outcome) => {
      setState((current) =>
        optimisticAfter(current, { kind: 'settle', ok: outcome.ok, confirmed: outcome.confirmed }),
      );
      if (outcome.ok) onConfirmed?.(outcome.confirmed);
    });
  };
  return { value: optimisticValueOf(state, stored), choose };
}
