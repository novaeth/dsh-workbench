import { createStore } from './store-kit';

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

export interface RuntimeValueStore<T> {
  value(): T;
  subscribe(listener: () => void): () => void;
  set(next: T): void;
  dispose(): void;
}

export function createRuntimeValueStore<T>(
  initial: T,
  same?: (left: T, right: T) => boolean,
): RuntimeValueStore<T> {
  const store = createStore<T>(initial, same);
  return {
    value: () => store.snapshot(),
    subscribe: (listener) => store.subscribe(listener),
    set: (next) => store.set(next),
    dispose: () => store.set(initial),
  };
}

export function runtimeSlotMethods<T extends { dispose(): void }>(slot: RuntimeSlot<T>): Omit<T, 'dispose'> {
  return new Proxy({} as Omit<T, 'dispose'>, {
    get: (_target, property) => {
      const key = String(property);
      return (...args: unknown[]): unknown => {
        const runtime = slot.current();
        const method = (runtime as unknown as Record<string, (...input: unknown[]) => unknown>)[key];
        return Reflect.apply(method, runtime, args);
      };
    },
  });
}

export interface BoundRuntimeSlot<T extends { dispose(): void }> {
  current(): T;
  install(next: T): void;
  methods: Omit<T, 'dispose'>;
}

export function bindRuntimeSlot<T extends { dispose(): void }>(initial: T): BoundRuntimeSlot<T> {
  const slot = createRuntimeSlot(initial);
  return { current: slot.current, install: slot.install, methods: runtimeSlotMethods(slot) };
}

export interface RuntimeValueSlot<T> {
  create(): RuntimeValueStore<T>;
  install(next: RuntimeValueStore<T>): void;
  value(): T;
  subscribe(listener: () => void): () => void;
  set(next: T): void;
}

export function createRuntimeValueSlot<T>(initial: T): RuntimeValueSlot<T> {
  const slot = createRuntimeSlot(createRuntimeValueStore(initial));
  const api = runtimeSlotMethods(slot);
  return {
    create: () => createRuntimeValueStore(initial),
    install: slot.install,
    value: api.value,
    subscribe: api.subscribe,
    set: api.set,
  };
}
