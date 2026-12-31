export interface RuntimeSlot<T extends { dispose(): void }> {
  current(): T;
  install(next: T): void;
}

export function createRuntimeSlot<T extends { dispose(): void }>(initial: T): RuntimeSlot<T> {
  let current = initial;
  return {
    current: () => current,
    install: (next) => {
      if (current === next) return;
      current.dispose();
      current = next;
    },
  };
}
