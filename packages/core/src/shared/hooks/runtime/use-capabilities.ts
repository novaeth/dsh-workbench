import { useEffect, useRef, useSyncExternalStore } from 'react';
import { CAPABILITY_FACT } from '@dsh-workbench/shared/contract/facts';

import { useFactRevision } from '../data/use-facts';
import {
  capabilityStore,
  type CapabilityMap,
  type CapabilityProbeState,
} from './capability-store';

export type { CapabilityMap, CapabilityProbeState } from './capability-store';

export { CAPABILITY_FACT };

export function shouldForce(refreshToken: number, previousToken: number): boolean {
  return refreshToken !== previousToken;
}

export function useCapabilities(refreshToken: number, reloadToken = 0): CapabilityMap | null {
  const value = useSyncExternalStore(capabilityStore.subscribe, capabilityStore.getSnapshot);
  const previous = useRef(refreshToken);
  const factRev = useFactRevision(CAPABILITY_FACT);

  useEffect(() => {
    const force = shouldForce(refreshToken, previous.current);
    previous.current = refreshToken;
    const silent = capabilityStore.consumeNextProbeSilent();
    void capabilityStore.readCapabilities({ mode: force ? 'force' : 'cache', silent });
  }, [refreshToken, factRev, reloadToken]);

  return value;
}

export function useCapabilityProbe(): CapabilityProbeState {
  return useSyncExternalStore(capabilityStore.subscribeProbe, capabilityStore.getProbeSnapshot);
}
