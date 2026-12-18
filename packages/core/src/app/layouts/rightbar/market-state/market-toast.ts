export interface ToastItem {
  readonly id: number;
  readonly text: string;
  readonly kind?: 'progress' | undefined;
}

export function currentToast(queue: readonly ToastItem[]): ToastItem | undefined {
  return queue[0];
}
