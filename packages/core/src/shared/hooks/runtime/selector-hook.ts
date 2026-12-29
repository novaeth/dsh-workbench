import { useSyncExternalStore } from 'react';
import type { DshObservable, SnapshotSelectorHook } from '@dsh-workbench/shared';

export function selectorHookOf<T>(source: DshObservable<T>): SnapshotSelectorHook<T> {
  const subscribe = (onChange: () => void): (() => void) => source.subscribe(onChange);
  const read = <S>(select: (snapshot: T) => S): S => select(source.getSnapshot());
  return <S>(select: (snapshot: T) => S): S =>
    useSyncExternalStore(subscribe, () => read(select), () => read(select));
}
