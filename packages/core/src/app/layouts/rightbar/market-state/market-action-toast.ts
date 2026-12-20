import type { ToastItem } from './market-toast';
import { subscribeSet } from './market-subscription';

let toastSeq = 0;
let toastQueue: readonly ToastItem[] = [];
const toastListeners = new Set<() => void>();

function emitToasts(): void {
  for (const listener of [...toastListeners]) listener();
}

export function marketToasts(): readonly ToastItem[] {
  return toastQueue;
}

export function subscribeMarketToasts(listener: () => void): () => void {
  return subscribeSet(toastListeners, listener);
}

export function pushMarketToast(text: string, kind?: 'progress' | undefined): void {
  toastSeq += 1;
  toastQueue = [...toastQueue, { id: toastSeq, text, ...(kind === undefined ? {} : { kind }) }];
  emitToasts();
}

export function dequeueMarketToast(): void {
  if (toastQueue.length === 0) return;
  toastQueue = toastQueue.slice(1);
  emitToasts();
}

export function consumeMarketToast(id: number): void {
  if (toastQueue[0]?.id !== id) return;
  dequeueMarketToast();
}
