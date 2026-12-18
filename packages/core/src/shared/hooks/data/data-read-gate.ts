let open = false;

let changed = new EventTarget();

export function dataReadGateOpen(): boolean {
  return open;
}

export function openDataReadGate(): void {
  if (open) return;
  open = true;
  changed.dispatchEvent(new Event('open'));
}

export function subscribeDataReadGate(listener: () => void): () => void {
  const signal = changed;
  signal.addEventListener('open', listener);
  return () => signal.removeEventListener('open', listener);
}

export function resetDataReadGate(): void {
  open = false;
  changed = new EventTarget();
}
