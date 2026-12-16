export interface ToastItem {
  readonly id: number;
  readonly text: string;
}

export function currentToast(queue: readonly ToastItem[]): ToastItem | undefined {
  return queue[0];
}
