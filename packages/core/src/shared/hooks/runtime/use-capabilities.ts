import { useEffect, useRef, useSyncExternalStore } from 'react';
import { CAPABILITY_FACT } from '@dsh-workbench/shared/contract/facts';

import { useFactRevision } from '../data/use-facts';
import {
  currentCapabilityStore,
  type CapabilityMap,
  type CapabilityProbeState,
} from './capability-store';

export type { CapabilityMap, CapabilityProbeState } from './capability-store';

export { CAPABILITY_FACT };

export function shouldForce(refreshToken: number, previousToken: number): boolean {
  return refreshToken !== previousToken;
}

export interface CapabilitySilentProbe {
  readonly nonce: number;
  readonly silent: boolean;
}

export function useCapabilities(
  refreshToken: number,
  reloadToken = 0,
  silentProbe?: CapabilitySilentProbe,
): CapabilityMap | null {
  const store = currentCapabilityStore();
  const value = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const previous = useRef(refreshToken);
  const seenProbe = useRef(silentProbe?.nonce ?? 0);
  const factRev = useFactRevision(CAPABILITY_FACT);
  const probeNonce = silentProbe?.nonce ?? 0;
  const probeSilent = silentProbe?.silent === true;

  useEffect(() => {
    const force = shouldForce(refreshToken, previous.current);
    previous.current = refreshToken;
    const silent = probeSilent && probeNonce !== seenProbe.current;
    seenProbe.current = probeNonce;
    void store.readCapabilities({ mode: force ? 'force' : 'cache', silent });
  }, [refreshToken, factRev, reloadToken, store, probeNonce, probeSilent]);

  return value;
}

export function useCapabilityProbe(): CapabilityProbeState {
  const store = currentCapabilityStore();
  return useSyncExternalStore(store.subscribeProbe, store.getProbeSnapshot);
}
