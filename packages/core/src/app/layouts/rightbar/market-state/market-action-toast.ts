import type { MarketToastKind, ToastItem } from './market-toast';
import { createListeners } from '@/kernel/client/store-kit';

let toastSeq = 0;
let toastQueue: readonly ToastItem[] = [];
const toastListeners = createListeners();

function emitToasts(): void {
  toastListeners.notify();
}

export function marketToasts(): readonly ToastItem[] {
  return toastQueue;
}

export function subscribeMarketToasts(listener: () => void): () => void {
  return toastListeners.subscribe(listener);
}

export function pushMarketToast(text: string, kind?: MarketToastKind | undefined): void {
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
