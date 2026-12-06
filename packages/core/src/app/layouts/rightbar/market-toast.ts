import type { MarketRowAction } from './market-row-types';

export interface MarketToastState {
  readonly seen: ReadonlySet<string>;
}

export interface MarketToastClaim {
  readonly state: MarketToastState;
  readonly text: string | undefined;
}

export function emptyToastState(): MarketToastState {
  return { seen: new Set() };
}

export function claimToast(state: MarketToastState, key: string, text: string | undefined): MarketToastClaim {
  if (text === undefined || state.seen.has(key)) return { state, text: undefined };
  return { state: { seen: new Set([...state.seen, key]) }, text };
}

export function toastKeyOf(id: string, action: MarketRowAction, since: number | undefined): string {
  return `${id}:${action}:${since ?? 0}`;
}

export interface ToastItem {
  readonly id: number;
  readonly text: string;
}

export function enqueueToast(queue: readonly ToastItem[], item: ToastItem): readonly ToastItem[] {
  return [...queue, item];
}

export function dequeueToast(queue: readonly ToastItem[]): readonly ToastItem[] {
  return queue.slice(1);
}

export function currentToast(queue: readonly ToastItem[]): ToastItem | undefined {
  return queue[0];
}
