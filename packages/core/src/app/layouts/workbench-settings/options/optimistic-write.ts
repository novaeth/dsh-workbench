export interface OptimisticState<T> {
  readonly value: T | null;
  readonly previous: T | null;
  readonly pending: boolean;
}

export type OptimisticEvent<T> =
  | { readonly kind: 'choose'; readonly value: T }
  | { readonly kind: 'settle'; readonly ok: boolean; readonly confirmed?: T | undefined };

export function optimisticStart<T>(): OptimisticState<T> {
  return { value: null, previous: null, pending: false };
}

export function optimisticAfter<T>(
  state: OptimisticState<T>,
  event: OptimisticEvent<T>,
): OptimisticState<T> {
  if (event.kind === 'choose') {
    return { value: event.value, previous: state.value, pending: true };
  }
  if (!event.ok) {
    return { value: state.previous, previous: null, pending: false };
  }
  return { value: event.confirmed ?? state.value, previous: state.previous, pending: false };
}

export function optimisticValueOf<T>(state: OptimisticState<T>, stored: T): T {
  return state.value ?? stored;
}
