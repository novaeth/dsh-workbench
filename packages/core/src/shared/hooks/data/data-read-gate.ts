import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface DataReadGateRuntime {
  open(): boolean;
  openGate(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export function createDataReadGateRuntime(): DataReadGateRuntime {
  let open = false;
  let changed = new EventTarget();
  return {
    open: () => open,
    openGate: () => {
      if (open) return;
      open = true;
      changed.dispatchEvent(new Event('open'));
    },
    subscribe: (listener) => {
      const signal = changed;
      signal.addEventListener('open', listener);
      return () => signal.removeEventListener('open', listener);
    },
    dispose: () => {
      open = false;
      changed = new EventTarget();
    },
  };
}

const slot = createRuntimeSlot(createDataReadGateRuntime());

export function installDataReadGateRuntime(runtime: DataReadGateRuntime): void {
  slot.install(runtime);
}

export function dataReadGateOpen(): boolean {
  return slot.current().open();
}

export function openDataReadGate(): void {
  slot.current().openGate();
}

export function subscribeDataReadGate(listener: () => void): () => void {
  return slot.current().subscribe(listener);
}
