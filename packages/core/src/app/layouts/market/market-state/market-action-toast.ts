import type { MarketToastKind, ToastItem } from './market-toast';
import { createListeners } from '@/kernel/client/store-kit';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface MarketToastRuntime {
  toasts(): readonly ToastItem[];
  subscribe(listener: () => void): () => void;
  push(text: string, kind?: MarketToastKind | undefined): void;
  dequeue(): void;
  consume(id: number): void;
  dispose(): void;
}

export function createMarketToastRuntime(): MarketToastRuntime {
  let toastSeq = 0;
  let toastQueue: readonly ToastItem[] = [];
  const toastListeners = createListeners();
  const emitToasts = (): void => {
    toastListeners.notify();
  };
  const dequeue = (): void => {
    if (toastQueue.length === 0) return;
    toastQueue = toastQueue.slice(1);
    emitToasts();
  };
  return {
    toasts: () => toastQueue,
    subscribe: (listener) => toastListeners.subscribe(listener),
    push: (text, kind) => {
      toastSeq += 1;
      toastQueue = [...toastQueue, { id: toastSeq, text, ...(kind === undefined ? {} : { kind }) }];
      emitToasts();
    },
    dequeue,
    consume: (id) => {
      if (toastQueue[0]?.id !== id) return;
      dequeue();
    },
    dispose: () => {
      toastSeq = 0;
      toastQueue = [];
      toastListeners.clear();
    },
  };
}

const slot = createRuntimeSlot(createMarketToastRuntime());

export function installMarketToastRuntime(runtime: MarketToastRuntime): void {
  slot.install(runtime);
}

export function marketToasts(): readonly ToastItem[] {
  return slot.current().toasts();
}

export function subscribeMarketToasts(listener: () => void): () => void {
  return slot.current().subscribe(listener);
}

export function pushMarketToast(text: string, kind?: MarketToastKind | undefined): void {
  slot.current().push(text, kind);
}

export function dequeueMarketToast(): void {
  slot.current().dequeue();
}

export function consumeMarketToast(id: number): void {
  slot.current().consume(id);
}
