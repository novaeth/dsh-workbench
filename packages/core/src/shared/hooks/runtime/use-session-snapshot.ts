import { useEffect, useSyncExternalStore } from 'react';
import type { StoreSession } from '@/kernel/client/store-kit';

export function useSessionSnapshot<S>(session: StoreSession<S>): S {
  useEffect(() => () => session.dispose(), [session]);
  return useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
}
