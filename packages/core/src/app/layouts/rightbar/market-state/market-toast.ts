export type MarketToastKind = 'progress' | 'warning';

export interface ToastItem {
  readonly id: number;
  readonly text: string;
  readonly kind?: MarketToastKind | undefined;
}

export function currentToast(queue: readonly ToastItem[]): ToastItem | undefined {
  return queue[0];
}
